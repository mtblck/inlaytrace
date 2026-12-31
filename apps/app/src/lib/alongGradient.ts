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

/** Works the bands out (alongBands.ts): loaded the first time a gradient along a line is drawn, so the first visit downloads less. */
let bandsOf: ((g: AlongGradient, box: { x: number; y: number; w: number; h: number }) => Band[]) | null = null
let loading: Promise<void> | null = null
const waiting = new Set<() => void>()

/** Loads the band code, once; everyone waiting on it (bandsReady) hears when it has come. */
export function loadBands(): Promise<void> {
  return (loading ??= import('./alongBands').then(
    (m) => {
      bandsOf = m.bandsOf
      for (const f of waiting) f()
    },
    (cause) => {
      loading = null
      throw cause
    },
  ))
}
/** Whether the band code has come, and a way to hear when it does (for useSyncExternalStore). */
export const bandsReady = () => bandsOf !== null
export function onBandsReady(f: () => void) {
  waiting.add(f)
  return () => void waiting.delete(f)
}

/**
 * The bands that draw the gradient over a shape in `box`, in order from the
 * line's start to its end, each over the one before (alongBands.ts). Null
 * until the band code has come: it starts loading, and the shape draws in its
 * average color meanwhile.
 */
export function alongParts(g: AlongGradient, box: { x: number; y: number; w: number; h: number }): { bands: Band[] } | null {
  if (!bandsOf) {
    void loadBands().catch(() => {})
    return null
  }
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

/** A matrix (SVG's a b c d e f) applied to the line's points: the gradient moved with its shape. */
export function moveAlong(g: AlongGradient, m: [number, number, number, number, number, number]): AlongGradient {
  const [a, b, c, d, e, f] = m
  return { ...g, points: g.points.map(([x, y]): [number, number] => [round(a * x + c * y + e), round(b * x + d * y + f)]) }
}
