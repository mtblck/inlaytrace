/**
 * How a line is drawn besides its color and width: its ends, its corners and
 * its dashes. Round ends and corners and an unbroken line are how every traced
 * and drawn line starts, and aren't stored. Dashes are in widths of the line,
 * so they keep their look when it's scaled or made thicker, in the drawing and
 * in every export.
 */
import type { Cap, Join } from './strokeOutline'

export type LineStyle = { cap?: Exclude<Cap, 'round'>; join?: Exclude<Join, 'round'>; dash?: number[] }
/** A change to a line's style; `dash: null` makes it unbroken. */
export type LinePatch = { cap?: Cap; join?: Join; dash?: number[] | null }

const MAX_DASH = 16
/** Dashes this many widths long go around any drawing; longer ones are kept at it. */
const LONGEST = 10_000
const r3 = (v: number) => Math.round(v * 1000) / 1000
/** Lengths in widths keep six decimals, so what's typed in px on a wide line comes back as typed. */
const kept = (v: number) => Math.round(Math.min(v, LONGEST) * 1e6) / 1e6

/** A dash list as kept: an even number of lengths, none below 0 and not all 0; null for an unbroken line. */
export function checkDash(x: unknown): number[] | null {
  if (!Array.isArray(x) || !x.length || x.length > MAX_DASH * (x.length % 2 ? 1 : 2)) return null
  if (!x.every((v): v is number => typeof v === 'number' && v >= 0 && Number.isFinite(v))) return null
  const d = (x.length % 2 ? [...x, ...x] : x).map(kept)
  // With no gaps it's unbroken, and with no dashes or gaps there is nothing to repeat.
  return d.some((v, i) => i % 2 && v > 0) ? d : null
}

/** A style with anything malformed dropped; undefined when nothing but the usual is left. */
export function checkLine(x: unknown): LineStyle | undefined {
  if (!x || typeof x !== 'object') return undefined
  const { cap, join, dash } = x as Record<string, unknown>
  const d = checkDash(dash)
  const out: LineStyle = { ...(cap === 'butt' || cap === 'square' ? { cap } : {}), ...(join === 'miter' || join === 'bevel' ? { join } : {}), ...(d ? { dash: d } : {}) }
  return Object.keys(out).length ? out : undefined
}

/**
 * The style with a change made to it. Dots (dashes of no length) have only
 * their ends to show: picking dots makes flat ends round, and picking flat
 * ends makes dots as long as they're wide.
 */
export function patchLine(line: LineStyle | undefined, patch: LinePatch): LineStyle | undefined {
  const next = checkLine({ ...line, ...patch })
  if (next?.cap !== 'butt' || !next.dash?.some((v, i) => i % 2 === 0 && !v)) return next
  if (patch.dash && !patch.cap) return checkLine({ ...next, cap: 'round' })
  if (patch.cap !== 'butt') return next
  return checkLine({ ...next, dash: next.dash.map((v, i) => (i % 2 ? Math.max(v - 1, 0.1) : v || 1)) })
}

/** The dash list in px, for a line `width` wide. */
export const dashPx = (line: LineStyle | undefined, width: number) => line?.dash?.map((v) => r3(v * width))

/** SVG's attributes for the style, for a line `width` wide, in the order they've always been written. */
export const lineAttrs = (line: LineStyle | undefined, width: number) =>
  ` stroke-linecap="${line?.cap ?? 'round'}" stroke-linejoin="${line?.join ?? 'round'}"${line?.dash ? ` stroke-dasharray="${line.dash.map((v) => Number((v * width).toPrecision(4))).join(' ')}"` : ''}`
