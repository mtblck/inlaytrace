/**
 * The bands of a gradient along a line (alongGradient.ts): loaded the first
 * time one is drawn, so the first visit downloads less. A band is where one
 * sample of the line is the nearest (its Voronoi cell, within the shape's
 * box), so every point of the shape is in one and takes the color of the line
 * where the line is closest; its gradient runs from the midpoint before its
 * sample to the one after (from the sample itself at the line's ends, padding
 * past them).
 */
import { stopColorAt, type AlongGradient, type Band } from './alongGradient'
import type { Pt } from './pathdata'

/** Most bands: one each few pixels of line, never more than this. */
const MAX_BANDS = 120
const MIN_BANDS = 8
/** Neighboring bands overlap by this much (drawing pixels), the later painted over the earlier: no hairline seams between them. */
const SEAM = 0.75
const round = (v: number) => Math.round(v * 100) / 100

/** The line rounded off (two passes of Chaikin's corner cutting, its ends kept), then resampled evenly: points and their offsets 0 to 1. */
function samples(points: [number, number][]): { x: number; y: number; t: number }[] {
  let pts = points.map(([x, y]) => ({ x, y }))
  for (let pass = 0; pass < 2 && pts.length > 2; pass++) {
    const next = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const [p, q] = [pts[i], pts[i + 1]]
      if (i > 0) next.push({ x: 0.75 * p.x + 0.25 * q.x, y: 0.75 * p.y + 0.25 * q.y })
      if (i < pts.length - 2) next.push({ x: 0.25 * p.x + 0.75 * q.x, y: 0.25 * p.y + 0.75 * q.y })
    }
    next.push(pts[pts.length - 1])
    pts = next
  }
  const at = [0]
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  const total = at[at.length - 1]
  const n = Math.min(MAX_BANDS, Math.max(MIN_BANDS, Math.ceil(total / 4)))
  const out: { x: number; y: number; t: number }[] = []
  let k = 1
  for (let s = 0; s <= n; s++) {
    const want = (total * s) / n
    while (k < pts.length - 1 && at[k] < want) k++
    const span = at[k] - at[k - 1]
    const f = span > 0 ? Math.min(1, Math.max(0, (want - at[k - 1]) / span)) : 0
    out.push({ x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * f, y: pts[k - 1].y + (pts[k].y - pts[k - 1].y) * f, t: s / n })
  }
  return out
}


const polygon = (pts: Pt[]) => `M${pts.map((p) => `${round(p.x)} ${round(p.y)}`).join('L')}Z`

/** A convex polygon cut down to where (q − at)·dir ≤ 0: the same array when nothing is cut. */
function clip(poly: Pt[], at: Pt, dir: Pt): Pt[] {
  const side = (q: Pt) => (q.x - at.x) * dir.x + (q.y - at.y) * dir.y
  if (poly.every((q) => side(q) <= 0)) return poly
  const out: Pt[] = []
  for (let i = 0; i < poly.length; i++) {
    const [p, q] = [poly[i], poly[(i + 1) % poly.length]]
    const [sp, sq] = [side(p), side(q)]
    if (sp <= 0) out.push(p)
    if (sp <= 0 !== sq <= 0) {
      const t = sp / (sp - sq)
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
    }
  }
  return out
}


export function bandsOf(g: AlongGradient, box: { x: number; y: number; w: number; h: number }): Band[] {
  const s = samples(g.points)
  const n = s.length
  const pad = 2
  const frame: Pt[] = [
    { x: box.x - pad, y: box.y - pad },
    { x: box.x + box.w + pad, y: box.y - pad },
    { x: box.x + box.w + pad, y: box.y + box.h + pad },
    { x: box.x - pad, y: box.y + box.h + pad },
  ]
  const mid = (i: number, j: number) => ({ x: (s[i].x + s[j].x) / 2, y: (s[i].y + s[j].y) / 2, t: (s[i].t + s[j].t) / 2 })
  const bands: Band[] = []
  for (let i = 0; i < n; i++) {
    let cell = frame
    // A sample more than twice as far as the cell's farthest corner can't cut it: its bisector misses.
    let reach = Infinity
    for (let j = 0; j < n && cell.length > 2; j++) {
      const len = Math.hypot(s[j].x - s[i].x, s[j].y - s[i].y)
      if (j === i || !(len > 1e-9) || len > 2 * reach + SEAM) continue
      const dir = { x: s[j].x - s[i].x, y: s[j].y - s[i].y }
      // Each band reaches SEAM / 2 past the bisector: neighbors overlap, the later painted over the earlier, with no hairline between.
      const over = SEAM / 2
      const m = mid(i, j)
      const next = clip(cell, { x: m.x + (dir.x / len) * over, y: m.y + (dir.y / len) * over }, dir)
      if (next !== cell) reach = Math.max(...(cell = next).map((c) => Math.hypot(c.x - s[i].x, c.y - s[i].y)))
    }
    if (cell.length < 3) continue
    // The line's last point has no stretch after it: its band runs to it from the midpoint before.
    const [p, q] = i === 0 ? [s[0], mid(0, 1)] : i < n - 1 ? [mid(i - 1, i), mid(i, i + 1)] : [mid(i - 1, i), s[i]]
    bands.push({ d: polygon(cell), x1: round(p.x), y1: round(p.y), x2: round(q.x), y2: round(q.y), from: stopColorAt(g.stops, p.t), to: stopColorAt(g.stops, q.t) })
  }
  return bands
}
