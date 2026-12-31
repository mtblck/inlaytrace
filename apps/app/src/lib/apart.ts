/**
 * Break apart: one path whose subpaths draw several separate areas becomes a
 * path per area, each an outline with the holes inside it. A shape can arrive
 * like that from an SVG another tool (or an older Inlay export, whose
 * optimizer merged same-color neighbors) wrote as one compound path, or be
 * left so by Unite, Subtract or the eraser. Without this, picking one area
 * picks the rest, however far away.
 *
 * Plain geometry, no paper.js, so opening an SVG can split its paths without
 * loading it. Doc paths are nonzero-filled with each hole wound against its
 * outline (the tracer writes them so, and an import is rewritten so), and
 * contours of one path don't cross: a contour inside an even number of the
 * others is an outline, one inside an odd number a hole, belonging to the
 * smallest outline around it. Open subpaths (strokes) are each their own piece.
 */
import { newId, type Doc, type DocPath } from './doc'
import { parsePath, serializePath, type Pt, type Subpath } from './pathdata'

type Poly = { pts: Pt[]; box: { x0: number; y0: number; x1: number; y1: number }; area: number }

/** The subpaths grouped into separate areas, in their order (each area at its outline's place). */
export function areasOf(subs: Subpath[]): Subpath[][] {
  const live = subs.filter((s) => s.nodes.length > 0)
  if (live.length < 2) return [live]
  if (live.some((s) => !s.closed)) return live.map((s) => [s])
  const polys = live.map(poly)
  const inside = (i: number, j: number) => {
    if (i === j) return false
    const a = polys[i].box
    const b = polys[j].box
    if (a.x0 < b.x0 || a.y0 < b.y0 || a.x1 > b.x1 || a.y1 > b.y1) return false
    // Contours can touch (a hole meeting its outline at a corner), so a probe
    // lying on j's own edge says nothing: try points along i until one doesn't.
    const tol = 1e-6 * Math.max(1, b.x1 - b.x0, b.y1 - b.y0)
    const pts = polys[i].pts
    const step = Math.max(1, Math.floor(pts.length / 7))
    for (let k = Math.floor(step / 2); k < pts.length; k += step) {
      const p = pts[k]
      if (nearEdge(polys[j].pts, p, tol)) continue
      return contains(polys[j].pts, p)
    }
    return false
  }
  const depth = live.map((_, i) => live.reduce((n, _s, j) => n + (inside(i, j) ? 1 : 0), 0))
  const outlines = live.map((_, i) => i).filter((i) => depth[i] % 2 === 0)
  if (outlines.length < 2) return [live]
  // Contours that cross (an SVG's circle drawn half over a band, wound so the overlap is a hole) only
  // look right drawn together: apart, each would fill on its own. Such a path stays one piece.
  for (let i = 0; i < outlines.length; i++) for (let j = i + 1; j < outlines.length; j++) if (cross(polys[outlines[i]], polys[outlines[j]]) || cross(polys[outlines[j]], polys[outlines[i]])) return [live]
  const areas = new Map<number, number[]>(outlines.map((o) => [o, [o]]))
  live.forEach((_, i) => {
    if (depth[i] % 2 === 0) return
    const around = outlines.filter((o) => inside(i, o)).sort((a, b) => polys[a].area - polys[b].area)[0]
    // A hole with no outline round it (shouldn't happen) stays with the first area.
    areas.get(around ?? outlines[0])!.push(i)
  })
  return outlines.map((o) => areas.get(o)!.sort((a, b) => a - b).map((i) => live[i]))
}

/** A path's pieces: its separate areas, or for a stroked line each of its subpaths. */
export function piecesOf(p: { d: string; stroke?: number }): Subpath[][] {
  const subs = parsePath(p.d)
  return p.stroke ? subs.filter((s) => s.nodes.length > 0).map((s) => [s]) : areasOf(subs)
}

/** Whether a path draws more than one separate piece, so Break apart has something to do. */
export function breaksApart(p: { d: string; stroke?: number }) {
  // Most paths have one subpath: skip the parse (this runs on every selection change and drag).
  const m = p.d.indexOf('M', 1)
  if (m < 0 && p.d.indexOf('m', 1) < 0) return false
  return piecesOf(p).length > 1
}

/**
 * Split each named path drawing more than one area into a path per area, in
 * its place in the paint order, with its color, outline, group and opacity.
 * The first piece keeps the path's id, so a selection or undo step can still
 * name it. Returns the doc unchanged when nothing named has separate areas.
 */
export function breakApart(doc: Doc, ids: string[]): { doc: Doc; selected: string[] } {
  const want = new Set(ids)
  let changed = false
  const selected: string[] = []
  const paths = doc.paths.flatMap((p): DocPath[] => {
    if (!want.has(p.id)) return [p]
    const areas = piecesOf(p)
    if (areas.length < 2) {
      selected.push(p.id)
      return [p]
    }
    changed = true
    const out = areas.map((subs, k) => ({ ...p, id: k ? newId() : p.id, d: serializePath(subs) }))
    selected.push(...out.map((q) => q.id))
    return out
  })
  return changed ? { doc: { ...doc, paths }, selected } : { doc, selected: ids }
}

// ---- Geometry -------------------------------------------------------------------

function poly(s: Subpath): Poly {
  const pts: Pt[] = []
  const n = s.nodes
  for (let i = 0; i < n.length; i++) {
    const a = n[i]
    const b = n[(i + 1) % n.length]
    const c1 = a.out ?? a
    const c2 = b.in ?? b
    const straight = !a.out && !b.in
    const steps = straight ? 1 : 8
    for (let k = 0; k < steps; k++) {
      const t = k / steps
      const u = 1 - t
      pts.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y })
    }
  }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  let area = 0
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]
    area += p.x * q.y - q.x * p.y
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  })
  return { pts, box: { x0, y0, x1, y1 }, area: Math.abs(area / 2) }
}

/**
 * Whether two contours cross: some of a's outline lies inside b and some outside it (points on
 * b's own edge left out, so contours that only touch, or share an edge, don't count).
 */
function cross(a: Poly, b: Poly) {
  if (a.box.x1 <= b.box.x0 || b.box.x1 <= a.box.x0 || a.box.y1 <= b.box.y0 || b.box.y1 <= a.box.y0) return false
  const tol = 1e-6 * Math.max(1, b.box.x1 - b.box.x0, b.box.y1 - b.box.y0)
  // No edge of b near a's box (an island well inside a frame): a lies all on one side of b.
  const { x0, y0, x1, y1 } = a.box
  let near = false
  for (let i = 0, j = b.pts.length - 1; i < b.pts.length && !near; j = i++) {
    const p = b.pts[i]
    const q = b.pts[j]
    near = Math.max(p.x, q.x) >= x0 - tol && Math.min(p.x, q.x) <= x1 + tol && Math.max(p.y, q.y) >= y0 - tol && Math.min(p.y, q.y) <= y1 + tol
  }
  if (!near) return false
  let inside = false
  let outside = false
  // About 64 points along a, like inside()'s probes: every point would cost |a|·|b| for each pair
  // of nested outlines (a frame round many islands), seconds on a big compound path.
  const step = Math.max(1, Math.floor(a.pts.length / 64))
  for (let k = 0; k < a.pts.length; k += step) {
    const p = a.pts[k]
    const bb = b.box
    if (p.x < bb.x0 - tol || p.x > bb.x1 + tol || p.y < bb.y0 - tol || p.y > bb.y1 + tol) outside = true
    else if (nearEdge(b.pts, p, tol)) continue
    else if (contains(b.pts, p)) inside = true
    else outside = true
    if (inside && outside) return true
  }
  return false
}

function contains(poly: Pt[], p: Pt) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}

function nearEdge(poly: Pt[], p: Pt, tol: number) {
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]
    const b = poly[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
    if (Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) <= tol) return true
  }
  return false
}
