/**
 * Editing a shape's gradient by hand (the Gradient tool): where it runs, its
 * kind, and its stops. A gradient is the tracer's own (lib/svg.ts): a line
 * (linear) or a circle (radial) in the drawing's units, and up to 16 stops.
 *
 * The tool works on the gradient "baked": a shape that was moved or scaled
 * carries its gradient's move as a matrix, and here that is folded into the
 * points, so the handles on the canvas are where the gradient is. (Under a
 * skew or an uneven scale that is the nearest plain gradient, not the same one.)
 */
import { checkGradient, normalizeHex, type Gradient } from './svg'
import { endsOf, tidyLine } from './alongGradient'
import type { Pt } from './pathdata'

export const MAX_STOPS = 16
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const round = (v: number) => Math.round(v * 1000) / 1000

/** The gradient's line: start and end (linear, or a drawn line's ends), or the center and a point on the circle (radial), where it is drawn. */
export function lineOf(g: Gradient): { a: Pt; b: Pt } {
  if (g.type === 'along') return endsOf(g)
  const t = g.transform ?? [1, 0, 0, 1, 0, 0]
  const at = (x: number, y: number) => ({ x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] })
  return g.type === 'linear' ? { a: at(g.x1, g.y1), b: at(g.x2, g.y2) } : { a: at(g.cx, g.cy), b: at(g.cx + g.r, g.cy) }
}

/** The gradient along a new line, with no matrix of its own. Too short a line is no change. */
export function withLine(g: Gradient, a: Pt, b: Pt, type: Gradient['type'] = g.type): Gradient {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  if (!(length > 0.01)) return g
  // Along a line: a straight one, until one is drawn.
  if (type === 'along') return checkGradient({ type, points: [[round(a.x), round(a.y)], [round(b.x), round(b.y)]], stops: g.stops }) ?? g
  const next = type === 'linear' ? { type, x1: round(a.x), y1: round(a.y), x2: round(b.x), y2: round(b.y), stops: g.stops } : { type, cx: round(a.x), cy: round(a.y), r: round(length), stops: g.stops }
  return checkGradient(next) ?? g
}

/** With its matrix folded into its points. (A line drawn along has none: its points are moved.) */
export const baked = (g: Gradient): Gradient => {
  if (g.type === 'along') return g
  const { a, b } = lineOf(g)
  return withLine({ ...g, transform: undefined }, a, b)
}

/** The gradient along a line drawn with the pointer (tidied to within `tolerance`), whatever its style was. Too short a line is no change. */
export function withPoints(g: Gradient, drawn: Pt[], tolerance: number): Gradient {
  return checkGradient({ type: 'along', points: tidyLine(drawn, tolerance), stops: g.stops }) ?? g
}

/** The way the line runs, in whole degrees: 0 is left to right, 90 top to bottom. */
export function angleOf(g: Gradient): number {
  const { a, b } = lineOf(g)
  return (Math.round((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) + 360) % 360
}

/** The line turned to an angle about its middle, its length kept. */
export function withAngle(g: Gradient, degrees: number): Gradient {
  const { a, b } = lineOf(g)
  const half = Math.hypot(b.x - a.x, b.y - a.y) / 2
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const t = (degrees * Math.PI) / 180
  const d = { x: Math.cos(t) * half, y: Math.sin(t) * half }
  return withLine(g, { x: mid.x - d.x, y: mid.y - d.y }, { x: mid.x + d.x, y: mid.y + d.y })
}

/** Linear, radial or along a line, from the same start to the same end. */
export const withType = (g: Gradient, type: Gradient['type']): Gradient => {
  if (g.type === type) return g
  const { a, b } = lineOf(g)
  return withLine(g, a, b, type)
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hexOf = (c: number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [channels(a), channels(b)]
  return hexOf(x.map((v, i) => v + (y[i] - v) * t))
}

/** The color the gradient shows at an offset (0 to 1). */
export function colorAt(g: Gradient, offset: number): string {
  const s = g.stops
  if (offset <= s[0].offset) return s[0].color
  for (let i = 1; i < s.length; i++) {
    if (offset > s[i].offset) continue
    const span = s[i].offset - s[i - 1].offset
    return span > 0 ? mix(s[i - 1].color, s[i].color, (offset - s[i - 1].offset) / span) : s[i].color
  }
  return s[s.length - 1].color
}

const withStops = (g: Gradient, stops: Gradient['stops']): Gradient => checkGradient({ ...g, stops }) ?? g

/** A new stop at an offset, in the color the gradient has there. `index` is where it landed. */
export function addStop(g: Gradient, offset: number): { gradient: Gradient; index: number } {
  const at = round(clamp01(offset))
  if (g.stops.length >= MAX_STOPS) return { gradient: g, index: -1 }
  let index = g.stops.findIndex((s) => s.offset > at)
  if (index < 0) index = g.stops.length
  const stops = [...g.stops.slice(0, index), { offset: at, color: colorAt(g, at) }, ...g.stops.slice(index)]
  return { gradient: withStops(g, stops), index }
}

/** A stop moved along the line, never past its neighbors. */
export function moveStop(g: Gradient, index: number, offset: number): Gradient {
  if (!g.stops[index]) return g
  const lo = g.stops[index - 1]?.offset ?? 0
  const hi = g.stops[index + 1]?.offset ?? 1
  return withStops(g, g.stops.map((s, i) => (i === index ? { ...s, offset: round(Math.min(hi, Math.max(lo, offset))) } : s)))
}

export function colorStop(g: Gradient, index: number, color: string): Gradient {
  const hex = normalizeHex(color)
  return hex && g.stops[index] ? withStops(g, g.stops.map((s, i) => (i === index ? { ...s, color: hex } : s))) : g
}

/** Without one stop; a gradient keeps at least two. */
export const removeStop = (g: Gradient, index: number): Gradient => (g.stops.length > 2 && g.stops[index] ? withStops(g, g.stops.filter((_, i) => i !== index)) : g)

/** The same colors the other way round. */
export const reversed = (g: Gradient): Gradient => withStops(g, [...g.stops].reverse().map((s) => ({ offset: round(1 - s.offset), color: s.color })))

/**
 * A first gradient for a flat shape: its own color fading across its width to
 * a lighter one (a darker one, for a pale shape), so adding one shows at once.
 */
export function defaultGradient(box: { x: number; y: number; w: number; h: number }, fill: string): Gradient | null {
  const from = normalizeHex(fill) ?? '#888888'
  const [r, g, b] = channels(from)
  const pale = 0.2126 * r + 0.7152 * g + 0.0722 * b > 150
  const to = mix(from, pale ? '#000000' : '#ffffff', 0.55)
  const y = box.y + box.h / 2
  return checkGradient({ type: 'linear', x1: round(box.x), y1: round(y), x2: round(box.x + Math.max(box.w, 0.1)), y2: round(y), stops: [{ offset: 0, color: from }, { offset: 1, color: to }] })
}
