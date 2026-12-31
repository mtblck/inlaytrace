/**
 * Tidy a shape: redraw a wobbly outline as the clean shape it was meant to be,
 * a circle, an ellipse, a rectangle, a regular polygon or a star.
 *
 * The tracer does this by itself for outlines that fit a shape closely
 * (packages/inlay/src/shapes.ts); this is the same idea asked for by hand, on
 * one shape, so it fits whatever it's given and says how close each shape
 * comes. The size and angle come from the outline's area, centroid and second
 * moments (so a lumpy edge pulls the fit only as much as the area it adds), and
 * a polygon's or star's points from the bumps in its distance from the center.
 *
 * Only the shape's outer outline is tidied: holes and separate areas stay as
 * they were, so a ring's inside or an eye's glint isn't lost.
 */
import { parsePath, serializePath, type PathNode, type Pt, type Subpath } from './pathdata'
import { flatten, reverseSub, signedArea } from './svgShapes'

export type TidyKind = 'circle' | 'ellipse' | 'rectangle' | 'polygon' | 'star'
export const TIDY_KINDS: TidyKind[] = ['circle', 'ellipse', 'rectangle', 'polygon', 'star']
export const TIDY_LABEL: Record<TidyKind, string> = { circle: 'Circle', ellipse: 'Ellipse', rectangle: 'Rectangle', polygon: 'Polygon', star: 'Star' }

/** One way to tidy a shape: its path data, and how far the outline strays from it (RMS, as a share of the shape's size). */
export type TidyFit = { kind: TidyKind; d: string; off: number; points?: number }

/** How plain each shape is: the plainer wins a close call. */
const RANK: Record<TidyKind, number> = { circle: 0, rectangle: 1, ellipse: 1, polygon: 2, star: 3 }
const KAPPA = 0.5522847498307936
/** Within this of level or upright (degrees), a rectangle or ellipse is drawn level or upright. */
const SNAP_DEGREES = 3
const MIN_POINTS = 3
const MAX_POINTS = 12
/** The bins of the distance-from-center profile a polygon or star is read from. */
const BINS = 360

const r2 = (v: number) => Math.round(v * 100) / 100
const node = (p: Pt, inH: Pt | null = null, out: Pt | null = null): PathNode => ({ x: r2(p.x), y: r2(p.y), in: inH && { x: r2(inH.x), y: r2(inH.y) }, out: out && { x: r2(out.x), y: r2(out.y) } })

type Frame = { cx: number; cy: number; area: number; big: number; small: number; angle: number }

/** Area, centroid and principal second moments (per unit area) of a closed polygon. */
function frameOf(pts: Pt[]): Frame | null {
  let a = 0
  let sx = 0
  let sy = 0
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const c = p.x * q.y - q.x * p.y
    a += c
    sx += (p.x + q.x) * c
    sy += (p.y + q.y) * c
    sxx += (p.x * p.x + p.x * q.x + q.x * q.x) * c
    syy += (p.y * p.y + p.y * q.y + q.y * q.y) * c
    sxy += (p.x * q.y + 2 * p.x * p.y + 2 * q.x * q.y + q.x * p.y) * c
  }
  a /= 2
  if (Math.abs(a) < 1e-6) return null
  const cx = sx / (6 * a)
  const cy = sy / (6 * a)
  const m20 = sxx / (12 * a) - cx * cx
  const m02 = syy / (12 * a) - cy * cy
  const m11 = sxy / (24 * a) - cx * cy
  const d = Math.hypot((m20 - m02) / 2, m11)
  const mid = (m20 + m02) / 2
  return { cx, cy, area: Math.abs(a), big: mid + d, small: Math.max(0, mid - d), angle: 0.5 * Math.atan2(2 * m11, m20 - m02) }
}

/** An angle (radians) held level or upright when it's within a few degrees of it. */
function snapAngle(t: number) {
  const quarter = Math.PI / 2
  const near = Math.round(t / quarter) * quarter
  return Math.abs(t - near) < (SNAP_DEGREES * Math.PI) / 180 ? near : t
}

const turn = (cx: number, cy: number, angle: number) => {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return (u: number, v: number): Pt => ({ x: cx + u * cos - v * sin, y: cy + u * sin + v * cos })
}

/** An ellipse with half-axes a and b, turned by `angle`, as four smooth nodes. */
function ellipseSub(cx: number, cy: number, a: number, b: number, angle: number): Subpath {
  const at = turn(cx, cy, angle)
  const ka = a * KAPPA
  const kb = b * KAPPA
  return {
    closed: true,
    nodes: [node(at(0, -b), at(-ka, -b), at(ka, -b)), node(at(a, 0), at(a, -kb), at(a, kb)), node(at(0, b), at(ka, b), at(-ka, b)), node(at(-a, 0), at(-a, kb), at(-a, -kb))],
  }
}

/** A rectangle w by h, turned by `angle`, clockwise from the top left. */
function rectSub(cx: number, cy: number, w: number, h: number, angle: number): Subpath {
  const at = turn(cx, cy, angle)
  return { closed: true, nodes: [node(at(-w / 2, -h / 2)), node(at(w / 2, -h / 2)), node(at(w / 2, h / 2)), node(at(-w / 2, h / 2))] }
}

/** A regular polygon (inner null) or star (inner radius given) with `n` points, the first at `start` radians. */
function starSub(cx: number, cy: number, n: number, outer: number, inner: number | null, start: number): Subpath {
  const nodes: PathNode[] = []
  for (let i = 0; i < n; i++) {
    const t = start + (2 * Math.PI * i) / n
    nodes.push(node({ x: cx + outer * Math.cos(t), y: cy + outer * Math.sin(t) }))
    if (inner !== null) {
      const m = t + Math.PI / n
      nodes.push(node({ x: cx + inner * Math.cos(m), y: cy + inner * Math.sin(m) }))
    }
  }
  return { closed: true, nodes }
}

/**
 * The outline's distance from the center, binned by angle (the farthest point
 * in each bin, gaps filled from their neighbours), and its strongest ripple
 * from 3 to 12 times round: how many points it has and where the first one is.
 */
function pointsOf(pts: Pt[], cx: number, cy: number) {
  const prof = new Float64Array(BINS).fill(-1)
  for (const p of pts) {
    const k = Math.floor(((Math.atan2(p.y - cy, p.x - cx) / (2 * Math.PI) + 1) % 1) * BINS) % BINS
    prof[k] = Math.max(prof[k], Math.hypot(p.x - cx, p.y - cy))
  }
  const known = [...prof.keys()].filter((k) => prof[k] >= 0)
  if (known.length < 8) return null
  for (let k = 0; k < BINS; k++) {
    if (prof[k] >= 0) continue
    // Fill a gap along the straight line between the nearest known bins either side.
    let a = k
    while (prof[(a + BINS) % BINS] < 0) a--
    let b = k
    while (prof[b % BINS] < 0) b++
    const ra = prof[(a + BINS) % BINS]
    const rb = prof[b % BINS]
    prof[k] = ra + ((rb - ra) * (k - a)) / (b - a)
  }
  const mean = prof.reduce((s, r) => s + r, 0) / BINS
  let best = { n: 0, power: 0, phase: 0 }
  for (let n = MIN_POINTS; n <= MAX_POINTS; n++) {
    let re = 0
    let im = 0
    for (let k = 0; k < BINS; k++) {
      const t = (2 * Math.PI * (k + 0.5)) / BINS
      re += (prof[k] - mean) * Math.cos(n * t)
      im += (prof[k] - mean) * Math.sin(n * t)
    }
    const power = Math.hypot(re, im) * (2 / BINS)
    if (power > best.power) best = { n, power, phase: Math.atan2(im, re) }
  }
  if (!best.n) return null
  const { n } = best
  // The ripple peaks at angles phase/n + 2πj/n: the points. Read the radius at each, and midway between them.
  const start = best.phase / n
  const at = (t: number) => prof[Math.floor((((t / (2 * Math.PI)) % 1) + 1) % 1 * BINS) % BINS]
  let outer = 0
  let inner = 0
  for (let j = 0; j < n; j++) {
    outer += at(start + (2 * Math.PI * j) / n)
    inner += at(start + (2 * Math.PI * (j + 0.5)) / n)
  }
  return { n, start, outer: outer / n, inner: inner / n, ripple: best.power / mean }
}

/** The distance from p to the closed polyline through `poly`. */
function distanceTo(poly: Pt[], p: Pt) {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy))
  }
  return best
}

/** How far the outline strays from a candidate: RMS distance of up to 240 of its points, over the shape's size (the side of a square of its area). */
function offBy(pts: Pt[], sub: Subpath, size: number) {
  const poly = flatten(sub)
  const step = Math.max(1, Math.floor(pts.length / 240))
  let sum = 0
  let n = 0
  for (let i = 0; i < pts.length; i += step) {
    sum += distanceTo(poly, pts[i]) ** 2
    n++
  }
  return Math.sqrt(sum / n) / size
}

/** The subpath tidying works on: the closed one with the largest area. */
function mainOf(subs: Subpath[]) {
  let best = -1
  let area = 0
  subs.forEach((s, i) => {
    if (!s.closed || s.nodes.length < 2) return
    const a = Math.abs(signedArea(flatten(s)))
    if (a > area) {
      area = a
      best = i
    }
  })
  return best
}

/**
 * Every way to tidy the shape drawn by `d`, best first; or null if it has no
 * closed outline to tidy. A polygon or star is offered only when the outline
 * has clear points; a star only when its dips go well in from a polygon's sides.
 */
export function tidyFits(d: string): TidyFit[] | null {
  const subs = parsePath(d)
  const main = mainOf(subs)
  if (main < 0) return null
  const pts = flatten(subs[main])
  const f = frameOf(pts)
  if (!f || f.area < 1) return null
  const size = Math.sqrt(f.area)
  // The fitted outline runs the same way round as the old one, so holes and the nonzero fill still work.
  const clockwise = signedArea(pts) > 0
  const write = (sub: Subpath) => serializePath(subs.map((s, i) => (i === main ? (signedArea(flatten(sub)) > 0 === clockwise ? sub : reverseSub(sub)) : s)))
  const fits: TidyFit[] = []
  const add = (kind: TidyKind, sub: Subpath, points?: number) => fits.push({ kind, d: write(sub), off: offBy(pts, sub, size), ...(points ? { points } : {}) })

  const pointed = pointsOf(pts, f.cx, f.cy)
  // A square's moments are the same every way round, so its turn comes from where its corners are.
  const squarish = f.big > 0 && (f.big - f.small) / f.big < 0.1
  const angle = snapAngle(squarish && pointed?.n === 4 ? pointed.start - Math.PI / 4 : f.angle)
  add('circle', ellipseSub(f.cx, f.cy, Math.sqrt(f.area / Math.PI), Math.sqrt(f.area / Math.PI), 0))
  // A filled ellipse's variance along a half-axis a is a²/4; a rectangle's along a side w is w²/12.
  add('ellipse', ellipseSub(f.cx, f.cy, 2 * Math.sqrt(f.big), 2 * Math.sqrt(f.small), angle))
  add('rectangle', rectSub(f.cx, f.cy, Math.sqrt(12 * f.big), Math.sqrt(12 * f.small), angle))
  if (pointed && pointed.ripple > 0.02) {
    const { n, start, outer, inner } = pointed
    add('polygon', starSub(f.cx, f.cy, n, outer, null, start), n)
    // A regular polygon's sides come in to outer·cos(π/n) midway; a star's dips go well past that.
    if (inner < outer * Math.cos(Math.PI / n) * 0.85) add('star', starSub(f.cx, f.cy, n, outer, inner, start), n)
  }
  // A simpler shape wins over one that fits only a little closer: an ellipse fits a circle as well as a circle does.
  const score = (t: TidyFit) => t.off * (1 + 0.2 * RANK[t.kind]) + 0.001 * RANK[t.kind]
  return fits.sort((a, b) => score(a) - score(b))
}

/** The shape tidied into `kind` ('best': the closest fit); null if it can't be. */
export function tidyPath(d: string, kind: TidyKind | 'best'): string | null {
  const fits = tidyFits(d)
  const fit = kind === 'best' ? fits?.[0] : fits?.find((f) => f.kind === kind)
  return fit?.d ?? null
}
