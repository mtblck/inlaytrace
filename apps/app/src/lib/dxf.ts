/**
 * The drawing as DXF, for cutters and CAD. It has no fills, so a gradient shape
 * is on its average colour's layer, and no widths, so a line is its middle, in
 * its dashes.
 */
import { centerline } from './dashes'
import { fmt, type ExportSize } from './exportSize'
import { parsePath, serializePath } from './pathdata'
import { rgb } from './shading'
import { CUT_CONTOUR, CUT_HEX, pageOf, type Drawable } from './vectorExport'

/** The DXF layer of a sticker's backing, apart from the art's colours so a cutter can pick its outline alone. */
const BACKING_LAYER = 'BACKING'
/** The cut line's DXF layer (colour 6, magenta, unless set); CutContour when named so. */
const CUT_LAYER = 'CUT'
/** How far a DXF polyline may stray from the curve it stands for, in drawing (trace) pixels. */
export const DXF_TOLERANCE = 0.05

/** AutoCAD's 255 indexed colours aren't needed: the nearest of the basic and grey ones is enough to tell layers apart. */
const ACI: [number, number[]][] = [
  [1, [255, 0, 0]],
  [2, [255, 255, 0]],
  [3, [0, 255, 0]],
  [4, [0, 255, 255]],
  [5, [0, 0, 255]],
  [6, [255, 0, 255]],
  [7, [0, 0, 0]],
  [8, [128, 128, 128]],
  [9, [192, 192, 192]],
  [30, [255, 127, 0]],
  [40, [255, 191, 0]],
]
const nearestAci = (hex: string) => {
  const c = rgb(hex).map((v) => v * 255)
  return ACI.reduce((best, [i, a]) => {
    const d = (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[2] - c[2]) ** 2
    return d < best.d ? { i, d } : best
  }, { i: 7, d: Infinity }).i
}

/** A cubic as points, split until each piece is within `tol` of a straight line. */
export function flattenCubic(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }, tol: number, out: { x: number; y: number }[], depth = 0) {
  // Control points' distance from the chord bounds the curve's.
  const dx = d.x - a.x
  const dy = d.y - a.y
  const len = Math.hypot(dx, dy)
  // With the ends together (a one-node loop), the handles' distance from the end is the bound.
  const off =
    len < 1e-9
      ? Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y))
      : Math.max(Math.abs((b.x - a.x) * dy - (b.y - a.y) * dx), Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx)) / len
  if (off <= tol || depth > 16) {
    out.push(d)
    return
  }
  const m = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
  const ab = m(a, b)
  const bc = m(b, c)
  const cd = m(c, d)
  const abc = m(ab, bc)
  const bcd = m(bc, cd)
  const mid = m(abc, bcd)
  flattenCubic(a, ab, abc, mid, tol, out, depth + 1)
  flattenCubic(mid, bcd, cd, d, tol, out, depth + 1)
}

/** A polyline vertex: `bulge` (DXF group 42) bends the segment to the next vertex into an arc, the tangent of a quarter of its angle, counterclockwise positive. */
export type DxfVertex = { x: number; y: number; bulge?: number }

/**
 * A cubic as circular arcs, split until each piece is within `tol` of the arc through its ends and its middle (or
 * of a straight line). Each piece sets the bulge of the vertex it starts from and adds the one it ends at. Far
 * fewer vertices than straight pieces, and a circle comes out as true arcs a cutter moves along smoothly.
 * In coordinates with y up, as DXF has them.
 */
export function arcsOfCubic(a: DxfVertex, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }, tol: number, out: DxfVertex[], depth = 0) {
  const at = (t: number) => {
    const u = 1 - t
    return { x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y }
  }
  const split = () => {
    const m = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
    const ab = m(a, b)
    const bc = m(b, c)
    const cd = m(c, d)
    const abc = m(ab, bc)
    const bcd = m(bc, cd)
    const mid = m(abc, bcd)
    arcsOfCubic(a, ab, abc, mid, tol, out, depth + 1)
    arcsOfCubic(out[out.length - 1], bcd, cd, d, tol, out, depth + 1)
  }
  const dx = d.x - a.x
  const dy = d.y - a.y
  const chord = Math.hypot(dx, dy)
  if (depth > 16) return void out.push({ x: d.x, y: d.y })
  if (chord < 1e-9) {
    // No chord: a loop back to its start is split, a curve with nothing to it is its end point.
    if (Math.hypot(b.x - a.x, b.y - a.y) <= tol && Math.hypot(c.x - a.x, c.y - a.y) <= tol) return void out.push({ x: d.x, y: d.y })
    return split()
  }
  const off = Math.max(Math.abs((b.x - a.x) * dy - (b.y - a.y) * dx), Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx)) / chord
  // Straight within the tolerance (the handles lie along the chord, not past its ends).
  const along = (p: { x: number; y: number }) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / (chord * chord)
  if (off <= tol && along(b) >= -1e-6 && along(b) <= 1 + 1e-6 && along(c) >= -1e-6 && along(c) <= 1 + 1e-6) return void out.push({ x: d.x, y: d.y })
  // The circle through the ends and the middle of the curve.
  const m = at(0.5)
  const side = (dx * (m.y - a.y) - dy * (m.x - a.x)) / chord
  if (Math.abs(side) < 1e-9) return split()
  // Its center lies on the chord's bisector, `h` from the chord on the side away from the arc (a minor arc).
  const half = chord / 2
  const mx = (a.x + d.x) / 2
  const my = (a.y + d.y) / 2
  const along0 = ((m.x - mx) * dx + (m.y - my) * dy) / chord
  // |m - center|² = r²: along0² + (side + h·sign)² = half² + h², h measured away from the arc's side.
  const s = Math.abs(side)
  const h = (half * half - along0 * along0 - s * s) / (2 * s)
  if (h <= 0) return split() // more than a half turn: split it
  const r = Math.hypot(half, h)
  const sign = side > 0 ? 1 : -1
  const cx = mx - (-dy / chord) * h * sign
  const cy = my - (dx / chord) * h * sign
  for (let k = 1; k < 8; k++) {
    const p = at(k / 8)
    if (Math.abs(Math.hypot(p.x - cx, p.y - cy) - r) > tol) return split()
  }
  // The arc lies to the left of a → d when `side` is positive: that is clockwise, a negative bulge.
  a.bulge = (-sign * (r - h)) / half
  out.push({ x: d.x, y: d.y })
}

/**
 * DXF (R12, the version every CAD and cutting program reads): one layer per
 * colour, named for it, each outline (or centerline stroke) a 2D polyline,
 * scaled to the export size in its unit (y up, as DXF has it). Curves are arcs
 * (a bulge on the polyline's vertices) within DXF_TOLERANCE px of the drawing,
 * or with `curves: 'lines'`, and when the export size stretches the drawing
 * (an arc would no longer be one), straight pieces within the same tolerance.
 * Closed outlines are closed polylines; a cutter cuts holes as their own loops.
 */
export function buildDxf(drawing: Drawable, size: ExportSize, o: { curves?: 'arcs' | 'lines' } = {}): string {
  // A sticker's backing on a BACKING layer, first; its cut line on a CUT (or CutContour) layer, last.
  const sticker = drawing.sticker
  const cutLayer = sticker?.cutContour ? CUT_CONTOUR : CUT_LAYER
  const cutAci = !sticker?.cutColor || sticker.cutColor === CUT_HEX ? 6 : nearestAci(sticker.cutColor)
  const items = [
    ...(sticker?.backing ? [{ d: sticker.backing, layer: BACKING_LAYER, aci: nearestAci(sticker.fill) }] : []),
    ...drawing.paths.map((p) => ({ d: p.line && p.stroke ? serializePath(centerline(parsePath(p.d), p.line, p.stroke)) : p.d, layer: `INK_${p.fill.slice(1).toUpperCase()}`, aci: nearestAci(p.fill) })),
    ...(sticker?.cut ? [{ d: sticker.cut, layer: cutLayer, aci: cutAci }] : []),
  ]
  return dxfOf(items, pageOf(drawing), size, o)
}

/** Paths on named layers as a DXF R12 file: what buildDxf and the laser cut file both write. */
export function dxfOf(paths: { d: string; layer: string; aci: number }[], page: { x: number; y: number; width: number; height: number }, size: ExportSize, o: { curves?: 'arcs' | 'lines' } = {}): string {
  const sx = size.width / page.width
  const sy = size.height / page.height
  const map = (p: { x: number; y: number }) => [(p.x - page.x) * sx, size.height - (p.y - page.y) * sy]
  const layers = new Map<string, number>()
  for (const p of paths) if (!layers.has(p.layer)) layers.set(p.layer, p.aci)
  const out: (string | number)[] = []
  const g = (code: number, value: string | number) => out.push(code, value)
  // Header: units for programs that read them ($INSUNITS: 1 in, 4 mm; 0 unitless for px and pt).
  g(0, 'SECTION')
  g(2, 'HEADER')
  g(9, '$ACADVER')
  g(1, 'AC1009')
  g(9, '$INSUNITS')
  g(70, size.unit === 'mm' ? 4 : size.unit === 'in' ? 1 : 0)
  g(9, '$EXTMIN')
  g(10, 0)
  g(20, 0)
  g(9, '$EXTMAX')
  g(10, fmt(size.width))
  g(20, fmt(size.height))
  g(0, 'ENDSEC')
  g(0, 'SECTION')
  g(2, 'TABLES')
  g(0, 'TABLE')
  g(2, 'LAYER')
  g(70, layers.size)
  for (const [name, aci] of layers) {
    g(0, 'LAYER')
    g(2, name)
    g(70, 0)
    g(62, aci)
    g(6, 'CONTINUOUS')
  }
  g(0, 'ENDTAB')
  g(0, 'ENDSEC')
  g(0, 'SECTION')
  g(2, 'ENTITIES')
  const tol = DXF_TOLERANCE
  // An arc stays an arc only when both directions scale alike.
  const arcs = o.curves !== 'lines' && Math.abs(sx - sy) <= 1e-6 * Math.max(sx, sy)
  for (const path of paths) {
    for (const s of parsePath(path.d)) {
      const n = s.nodes
      if (n.length < 2 && !(s.closed && n.length)) continue
      const first = map(n[0])
      const pts: DxfVertex[] = [{ x: first[0], y: first[1] }]
      const segs = s.closed ? n.length : n.length - 1
      const at = (p: { x: number; y: number }) => {
        const [x, y] = map(p)
        return { x, y }
      }
      for (let i = 0; i < segs; i++) {
        const a = n[i]
        const b = n[(i + 1) % n.length]
        if (!a.out && !b.in) pts.push(at(b))
        else if (arcs) arcsOfCubic(pts[pts.length - 1], at(a.out ?? a), at(b.in ?? b), at(b), tol * sx, pts)
        else {
          const flat: { x: number; y: number }[] = []
          flattenCubic(a, a.out ?? a, b.in ?? b, b, tol, flat)
          for (const p of flat) pts.push(at(p))
        }
      }
      // A closed loop ends where it starts; the closed flag draws that edge.
      if (s.closed && pts.length > 1) pts.pop()
      g(0, 'POLYLINE')
      g(8, path.layer)
      g(66, 1)
      g(10, 0)
      g(20, 0)
      g(30, 0)
      g(70, s.closed ? 1 : 0)
      for (const p of pts) {
        g(0, 'VERTEX')
        g(8, path.layer)
        g(10, fmt(p.x))
        g(20, fmt(p.y))
        g(30, 0)
        if (p.bulge) g(42, Math.round(p.bulge * 1e6) / 1e6)
      }
      g(0, 'SEQEND')
      g(8, path.layer)
    }
  }
  g(0, 'ENDSEC')
  g(0, 'EOF')
  return out.join('\n') + '\n'
}
