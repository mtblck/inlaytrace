/**
 * A line of varying width, made with the Width tool. SVG has no such stroke, so
 * it's drawn as the area it covers, a filled shape that looks the same in every
 * file; the line it came from and its widths go with the shape, so they can be
 * changed again (ADR 0021). Small, as it loads with the app: the geometry is
 * lib/widthLine.ts.
 *
 * `of` is a fingerprint of the outline those widths were drawn as, as for text
 * (lib/textShape.ts): moving, scaling and turning the shape renew it, and
 * anything else that changes the outline leaves a plain shape.
 */
import { checkLine, type LineStyle } from './lineStyle'
import { fingerprint } from './textShape'
import type { Affine } from './transform'

/** The line's width at one place: on its outline `sub`, `at` of the way along (0 to 1), reaching `l` to its left and `r` to its right. */
export type WidthPoint = { sub: number; at: number; l: number; r: number }
/** `line` is the path, `stroke` its width where no point says otherwise, `style` its ends and corners. */
export type Varied = { line: string; stroke: number; style?: LineStyle; points: WidthPoint[]; of: string }

/** How a shape is drawn, as text: the same only while nothing about its line has changed. */
export const drawnAs = (p: { d: string; stroke?: number; line?: LineStyle }) => JSON.stringify([p.d, p.stroke, p.line])

const MAX_POINTS = 500
const PATH = /^[\d\s,.eE+\-MmLlHhVvCcSsQqTtAaZz]+$/

/** The varying line a shape still is, or null for any other. */
export const variedOf = (p: { d: string; varied?: Varied }): Varied | null => (p.varied && p.varied.of === fingerprint(p.d) ? p.varied : null)

/** It once the shape has been moved, scaled or turned by `m` into `d`, and its line into `line`. */
export function moveVaried(v: Varied, m: Affine, d: string, line: string): Varied {
  const det = m.a * m.d - m.b * m.c
  const k = Math.sqrt(Math.abs(det))
  // Flipped, its left is its right.
  const points = v.points.map(({ l, r, ...p }) => (det < 0 ? { ...p, l: r * k, r: l * k } : { ...p, l: l * k, r: r * k }))
  return { ...v, line, stroke: v.stroke * k, points, of: fingerprint(d) }
}

const num = (v: unknown, max: number): v is number => typeof v === 'number' && v >= 0 && v <= max

/** A saved one with everything checked, or undefined. */
export function checkVaried(x: unknown): Varied | undefined {
  if (!x || typeof x !== 'object') return undefined
  const { line, stroke, style, points, of } = x as Record<string, unknown>
  if (typeof line !== 'string' || !PATH.test(line) || typeof of !== 'string' || of.length > 32 || !num(stroke, 1e6) || !stroke) return undefined
  if (!Array.isArray(points) || !points.length || points.length > MAX_POINTS) return undefined
  const ok = points.every((p) => p && typeof p === 'object' && Number.isInteger(p.sub) && p.sub >= 0 && num(p.at, 1) && num(p.l, 1e6) && num(p.r, 1e6))
  if (!ok) return undefined
  const s = checkLine(style)
  return { line, stroke, ...(s ? { style: s } : {}), points: points.map(({ sub, at, l, r }) => ({ sub, at, l, r })), of }
}
