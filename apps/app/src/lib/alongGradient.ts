/**
 * A gradient along a line (the Gradient tool's third style, next to linear and
 * radial): the person draws a line across a shape, and the stops run from the
 * line's start to its end, each color reaching out sideways from the line.
 *
 * SVG, PDF and PostScript have no such gradient, so it is drawn, in Inlay and
 * in every export, from parts they all have: the shape as a clip, its average
 * color under everything, and bands: the line is sampled every few pixels, and
 * a band is where one sample is the line's nearest point, filled with a plain
 * linear gradient along the line there. Each point of the shape so takes the
 * color the line has where it is closest; past the line's ends the end colors
 * carry on (as SVG pads a linear gradient). Inlay's canvas draws the same
 * parts the files carry, so they look alike.
 */
import type { GradientStop } from 'inlaytrace'
import { parsePath, type Pt } from './pathdata'

/** `transform` is never set: a move is applied to the points themselves (moveAlong). */
export type AlongGradient = { type: 'along'; points: [number, number][]; stops: GradientStop[]; transform?: undefined }

/** The shortest line (drawing pixels) a gradient runs along: its bands' ends are kept to 0.01 px, and a shading needs a length. */
export const MIN_LENGTH = 0.5
/** The most points a drawn line keeps (after tidying). */
export const MAX_POINTS = 256
/** Most bands: one each few pixels of line, never more than this. */
const MAX_BANDS = 120
const MIN_BANDS = 8
/** Neighboring bands overlap by this much (drawing pixels), the later painted over the earlier: no hairline seams between them. */
const SEAM = 0.75

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const round = (v: number) => Math.round(v * 100) / 100

/** A line's points as two finite numbers each, at least two of them and the line MIN_LENGTH long; null if anything is off. */
export function checkPoints(x: unknown): [number, number][] | null {
  if (!Array.isArray(x) || x.length < 2 || x.length > MAX_POINTS) return null
  const out: [number, number][] = []
  for (const p of x as unknown[]) {
    if (!Array.isArray(p) || p.length !== 2 || !finite(p[0]) || !finite(p[1])) return null
    out.push([p[0], p[1]])
  }
  return lengthOf(out) >= MIN_LENGTH ? out : null
}

const lengthOf = (pts: [number, number][]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0)

/** The first and last points: where the line starts and ends. */
export const endsOf = (g: AlongGradient): { a: Pt; b: Pt } => {
  const [a, b] = [g.points[0], g.points[g.points.length - 1]]
  return { a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } }
}

function toSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const len2 = dx * dx + dy * dy
  const t = len2 > 1e-18 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
}

/**
 * A line as drawn with the pointer, tidied: points within `tolerance` of the
 * line through their neighbors dropped (Ramer–Douglas–Peucker), loosened until
 * at most MAX_POINTS are left.
 */
export function tidyLine(drawn: Pt[], tolerance: number): [number, number][] {
  const pts = drawn.filter((p, i) => i === 0 || Math.hypot(p.x - drawn[i - 1].x, p.y - drawn[i - 1].y) > 1e-6)
  if (pts.length < 2) return pts.map((p) => [round(p.x), round(p.y)])
  for (let tol = Math.max(tolerance, 1e-3); ; tol *= 1.5) {
    const keep = new Array<boolean>(pts.length).fill(false)
    keep[0] = keep[pts.length - 1] = true
    const stack: [number, number][] = [[0, pts.length - 1]]
    while (stack.length) {
      const [i, j] = stack.pop()!
      const a = pts[i]
      const b = pts[j]
      let far = -1
      let worst = tol
      for (let k = i + 1; k < j; k++) {
        // To the segment, not the line through it: a stroke drawn back over itself keeps its turn.
        const dist = toSegment(pts[k], a, b)
        if (dist > worst) [far, worst] = [k, dist]
      }
      if (far >= 0) {
        keep[far] = true
        stack.push([i, far], [far, j])
      }
    }
    const out = pts.filter((_, i) => keep[i]).map((p): [number, number] => [round(p.x), round(p.y)])
    if (out.length <= MAX_POINTS) return out
  }
}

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

export const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hexOf = (c: number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
/** Two colors mixed in sRGB, as SVG mixes a gradient's: `t` 0 is `a`, 1 is `b`. */
export const mix = (a: string, b: string, t: number) => {
  const [x, y] = [channels(a), channels(b)]
  return hexOf(x.map((v, i) => v + (y[i] - v) * t))
}

/** The stops' color at an offset (0 to 1), as SVG draws it. The Gradient tool's stop bar uses it too (gradientEdit.ts colorAt). */
export function stopColorAt(stops: GradientStop[], offset: number): string {
  if (offset <= stops[0].offset) return stops[0].color
  for (let i = 1; i < stops.length; i++) {
    if (offset > stops[i].offset) continue
    const span = stops[i].offset - stops[i - 1].offset
    return span > 0 ? mix(stops[i - 1].color, stops[i].color, (offset - stops[i - 1].offset) / span) : stops[i].color
  }
  return stops[stops.length - 1].color
}

/** A box around a path's points and handles: never smaller than the shape. */
export function roughBox(d: string): { x: number; y: number; w: number; h: number } | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const sub of parsePath(d))
    for (const n of sub.nodes)
      for (const p of [n, n.in, n.out]) {
        if (!p) continue
        x0 = Math.min(x0, p.x)
        y0 = Math.min(y0, p.y)
        x1 = Math.max(x1, p.x)
        y1 = Math.max(y1, p.y)
      }
  return x1 >= x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

/** A band (the stretch of the line nearest one of its points), as path data in the drawing's pixels, and its linear gradient. */
export type Band = { d: string; x1: number; y1: number; x2: number; y2: number; from: string; to: string }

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

/**
 * The bands that draw the gradient over a shape in `box`, in order from the
 * line's start to its end, each over the one before. A band is where one
 * sample of the line is the nearest (its Voronoi cell, within the box), so
 * every point of the shape is in one and takes the color of the line where the
 * line is closest; its gradient runs from the midpoint before its sample to the
 * one after (from the sample itself at the line's ends, padding past them).
 */
export function alongParts(g: AlongGradient, box: { x: number; y: number; w: number; h: number }): { bands: Band[] } {
  // A gradient is never changed in place, so its parts are worked out once per box: the canvas and every export share them.
  const key = `${box.x},${box.y},${box.w},${box.h}`
  let byBox = cache.get(g)
  if (!byBox) cache.set(g, (byBox = new Map()))
  const hit = byBox.get(key)
  if (hit) return hit
  const parts = { bands: bandsOf(g, box) }
  if (byBox.size > 4) byBox.clear()
  byBox.set(key, parts)
  return parts
}
const cache = new WeakMap<AlongGradient, Map<string, { bands: Band[] }>>()

function bandsOf(g: AlongGradient, box: { x: number; y: number; w: number; h: number }): Band[] {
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

/** A matrix (SVG's a b c d e f) applied to the line's points: the gradient moved with its shape. */
export function moveAlong(g: AlongGradient, m: [number, number, number, number, number, number]): AlongGradient {
  const [a, b, c, d, e, f] = m
  return { ...g, points: g.points.map(([x, y]): [number, number] => [round(a * x + c * y + e), round(b * x + d * y + f)]) }
}
