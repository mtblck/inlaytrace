/** Cubic Béziers, the small vector arithmetic on points, and the outline measures (area, resampling) that fit.ts and the fit*.ts files beside it share. */
import type { Pt } from './path'
import { hypot2 } from './hypot'

/** A cubic Bézier: start, two handles, end. A straight line has handles on the chord. */
export type Cubic = [Pt, Pt, Pt, Pt]
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y })
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k })
export const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y
export const len = (a: Pt) => hypot2(a.x, a.y)
export const norm = (a: Pt): Pt => {
  const l = len(a)
  return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 }
}
export const dist = (a: Pt, b: Pt) => hypot2(a.x - b.x, a.y - b.y)

export const line = (a: Pt, b: Pt): Cubic => [a, add(a, mul(sub(b, a), 1 / 3)), add(a, mul(sub(b, a), 2 / 3)), b]

/** A cubic whose handles sit on its chord (within 0.15 px, and between the ends) is a line. */
export function isFlat([p0, c1, c2, p3]: Cubic) {
  const d = sub(p3, p0)
  const l = len(d)
  if (l < 1e-9) return true
  const off = (p: Pt) => Math.abs((p.x - p0.x) * d.y - (p.y - p0.y) * d.x) / l
  const t = (p: Pt) => dot(sub(p, p0), d) / (l * l)
  return off(c1) < 0.15 && off(c2) < 0.15 && t(c1) >= -0.01 && t(c1) <= 1.01 && t(c2) >= -0.01 && t(c2) <= 1.01
}
/** The point at `t` along a cubic (`first`, `last`: (1 - t)³ and t³). */
export function pointAt(b: Cubic, t: number, first = (1 - t) ** 3, last = t ** 3): Pt {
  const k1 = 3 * t * (1 - t) ** 2
  const k2 = 3 * t * t * (1 - t)
  return { x: b[0].x * first + b[1].x * k1 + (b[2].x * k2 + b[3].x * last), y: b[0].y * first + b[1].y * k1 + (b[2].y * k2 + b[3].y * last) }
}

/** Shoelace area of a closed polygon (points[0] not repeated). */
export function loopArea(pts: Pt[]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

/** A fitted loop as points: each line's start, sixteen along each curve. */
export const dense = (cubics: Cubic[]) => cubics.flatMap((c) => (isFlat(c) ? [c[0]] : Array.from({ length: 16 }, (_, k) => pointAt(c, k / 16))))

/** About one point per pixel of length, so every measure below is in px. */
export function resample(points: Pt[], closed: boolean): Pt[] {
  const out: Pt[] = []
  const m = closed ? points.length : points.length - 1
  for (let i = 0; i < m; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    if (dist(a, b) < 1e-9) continue // repeated point
    const k = Math.max(1, Math.ceil(dist(a, b)))
    for (let s = 0; s < k; s++) out.push({ x: a.x + ((b.x - a.x) * s) / k, y: a.y + ((b.y - a.y) * s) / k })
  }
  if (!closed && points.length) out.push(points[points.length - 1])
  return out
}
