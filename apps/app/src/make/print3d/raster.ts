/**
 * The drawing as a grid of inks, for the 3D print card (make/print3d/model.ts).
 * Each shape is flattened to straight lines in mm and filled in paint order,
 * bottom first, so each cell holds the ink that shows there: Cut out and Tiled
 * drawings come out the same. Lines (strokes) fill as round-capped bands. The
 * grid's cells are a fraction of a millimeter, finer than a printer's nozzle.
 */
import { parsePath, type Pt } from '../../lib/pathdata'

export type Grid = {
  /** Cells across and down. */
  w: number
  h: number
  /** The cell's size in mm, and where cell (0, 0)'s corner is, in mm. */
  cell: number
  ox: number
  oy: number
  /** The ink index that shows in each cell, row by row, or -1 for none. */
  ink: Int16Array
}

/** A shape to fill: closed rings in mm, filled by the nonzero rule, or for a line (`stroke`, its width in mm) the polylines it runs along. */
export type Flat = { rings: Pt[][]; stroke?: number; ink: number }

/** A path's subpaths as polylines in mm (`s` mm per drawing px): curves cut into pieces about `step` mm long. */
export function flatten(d: string, s: number, step = 0.2): { pts: Pt[]; closed: boolean }[] {
  const out: { pts: Pt[]; closed: boolean }[] = []
  for (const sub of parsePath(d)) {
    const { nodes } = sub
    if (!nodes.length) continue
    const pts: Pt[] = [{ x: nodes[0].x * s, y: nodes[0].y * s }]
    const n = sub.closed ? nodes.length : nodes.length - 1
    for (let i = 0; i < n; i++) {
      const a = nodes[i]
      const b = nodes[(i + 1) % nodes.length]
      if (!a.out && !b.in) {
        pts.push({ x: b.x * s, y: b.y * s })
        continue
      }
      const c1 = a.out ?? a
      const c2 = b.in ?? b
      const len = (Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(b.x - c2.x, b.y - c2.y)) * s
      const steps = Math.max(2, Math.min(64, Math.ceil(len / step)))
      for (let k = 1; k <= steps; k++) {
        const t = k / steps
        const u = 1 - t
        const x = u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x
        const y = u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y
        pts.push({ x: x * s, y: y * s })
      }
    }
    out.push({ pts, closed: sub.closed })
  }
  return out
}

/** The bounds of these shapes in mm, a line's half width included, or null with none. */
export function boundsOf(shapes: Flat[]) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const f of shapes) {
    const e = (f.stroke ?? 0) / 2
    for (const r of f.rings)
      for (const p of r) {
        x0 = Math.min(x0, p.x - e)
        y0 = Math.min(y0, p.y - e)
        x1 = Math.max(x1, p.x + e)
        y1 = Math.max(y1, p.y + e)
      }
  }
  return x0 < x1 && y0 < y1 ? { x0, y0, x1, y1 } : null
}

/** Fills rings by the nonzero rule into `grid.ink`: each cell whose center is inside gets `value`. */
export function fillRings(grid: Grid, rings: Pt[][], value: number) {
  const { w, h, cell, ox, oy, ink } = grid
  const rows = new Map<number, number[]>()
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]
      const b = r[(i + 1) % r.length]
      if (a.y === b.y) continue
      const dir = b.y > a.y ? 1 : -1
      const lo = Math.min(a.y, b.y)
      const hi = Math.max(a.y, b.y)
      // Rows whose center line y meets lo <= y < hi.
      const j0 = Math.max(0, Math.ceil((lo - oy) / cell - 0.5))
      const j1 = Math.min(h - 1, Math.ceil((hi - oy) / cell - 0.5) - 1)
      for (let j = j0; j <= j1; j++) {
        const y = oy + (j + 0.5) * cell
        const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)
        let row = rows.get(j)
        if (!row) rows.set(j, (row = []))
        row.push(x, dir)
      }
    }
  }
  const order: number[] = []
  for (const [j, row] of rows) {
    const n = row.length / 2
    order.length = n
    for (let k = 0; k < n; k++) order[k] = k
    order.sort((p, q) => row[p * 2] - row[q * 2])
    // Cells between two crossings are filled where the winding between them isn't zero.
    let wind = 0
    for (let k = 0; k + 1 < n; k++) {
      wind += row[order[k] * 2 + 1]
      if (wind === 0) continue
      const i0 = Math.max(0, Math.ceil((row[order[k] * 2] - ox) / cell - 0.5))
      const i1 = Math.min(w - 1, Math.ceil((row[order[k + 1] * 2] - ox) / cell - 0.5) - 1)
      if (i0 <= i1) ink.fill(value, j * w + i0, j * w + i1 + 1)
    }
  }
}

/** A line of width `width` along `pts` (a closed line repeats its first point last) as polygons: a quad per piece and a round joint at every point. */
export function strokeRings(pts: Pt[], width: number): Pt[][] {
  const r = width / 2
  const out: Pt[][] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (!len) continue
    const nx = (-(b.y - a.y) / len) * r
    const ny = ((b.x - a.x) / len) * r
    out.push([
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny },
      { x: a.x - nx, y: a.y - ny },
    ])
  }
  for (const p of pts) out.push(Array.from({ length: 12 }, (_, k) => ({ x: p.x + r * Math.cos((k * Math.PI) / 6), y: p.y + r * Math.sin((k * Math.PI) / 6) })))
  return out
}

/** The shapes filled into a grid of `cell` mm over their bounds, with `pad` mm of empty cells around them. */
export function rasterize(shapes: Flat[], cell: number, pad: number): Grid | null {
  const b = boundsOf(shapes)
  if (!b) return null
  const ox = b.x0 - pad
  const oy = b.y0 - pad
  const w = Math.ceil((b.x1 + pad - ox) / cell)
  const h = Math.ceil((b.y1 + pad - oy) / cell)
  const grid: Grid = { w, h, cell, ox, oy, ink: new Int16Array(w * h).fill(-1) }
  for (const f of shapes) {
    if (f.stroke) {
      // Each piece is filled on its own: overlapping pieces of one line would cancel under evenodd, and wind oddly under nonzero.
      for (const r of f.rings) for (const ring of strokeRings(r, f.stroke)) fillRings(grid, [ring], f.ink)
    } else fillRings(grid, f.rings, f.ink)
  }
  return grid
}
