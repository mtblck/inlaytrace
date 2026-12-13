/**
 * Rulers and guides over the canvas: the arithmetic, kept apart from the DOM so
 * it can be tested. Positions are in SVG units (the drawing's own pixels), with
 * 0 at the drawing's top left corner, so a guide stays on the same spot of the
 * drawing at every zoom and scroll.
 */

/** A guide: `x` is a vertical line at that x, `y` a horizontal line at that y. */
export type Guide = { id: number; axis: 'x' | 'y'; at: number }

/** How thick the rulers are, in CSS pixels. */
export const RULER_PX = 20
/** How close, on screen, a dragged guide has to come to the canvas's center to snap onto it. */
export const GUIDE_SNAP_PX = 6
/** Labeled ticks are at least this far apart on screen. */
const MAJOR_MIN_PX = 56

/**
 * The ruler's tick spacing at a zoom: the smallest 1, 2 or 5 × 10ⁿ SVG units whose
 * labeled ticks are at least MAJOR_MIN_PX apart, and the unlabeled ticks between
 * them (fifths or halves, whichever stays at least 5 px apart).
 */
export function tickSteps(pxPerUnit: number): { major: number; minor: number } {
  if (!(pxPerUnit > 0) || !Number.isFinite(pxPerUnit)) return { major: 100, minor: 10 }
  const want = MAJOR_MIN_PX / pxPerUnit
  const pow = 10 ** Math.floor(Math.log10(want))
  const major = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= want * (1 - 1e-9)) ?? 10 * pow
  // Ten steps between 1s and 10s would be crowded; 2s split in halves… or fifths of a 5.
  const parts = major / pow === 2 ? [4, 2] : [5, 2]
  const minor = parts.map((n) => major / n).find((s) => s * pxPerUnit >= 5) ?? major
  return { major, minor }
}

/** Ticks from `from` to `to` (SVG units): every minor step, flagged when it is a labeled one. */
export function ticks(from: number, to: number, steps: { major: number; minor: number }): { at: number; major: boolean }[] {
  const out: { at: number; major: boolean }[] = []
  const first = Math.ceil(from / steps.minor)
  const last = Math.floor(to / steps.minor)
  // A guard against a degenerate zoom: a ruler never draws more than a few thousand ticks.
  if (last - first > 5000) return out
  const per = Math.round(steps.major / steps.minor)
  for (let i = first; i <= last; i++) out.push({ at: i * steps.minor, major: i % per === 0 })
  return out
}

/** A ruler's number: whole where the step is whole, else to the step's decimals, and no "-0". */
export function tickLabel(at: number, major: number): string {
  const decimals = major >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(major) - 1e-9))
  const s = at.toFixed(decimals)
  return Number(s) === 0 ? '0' : s
}

/**
 * Where a dragged guide lands: on the canvas's center when it comes within
 * GUIDE_SNAP_PX of it on screen (a soft snap: drag further and it lets go), else
 * on the nearest whole unit, or tenth when zoomed in far enough to place one.
 */
export function placeGuide(at: number, center: number, unit: number): { at: number; snapped: boolean } {
  if (Math.abs(at - center) <= GUIDE_SNAP_PX * unit) return { at: center, snapped: true }
  const round = unit < 0.25 ? 10 : 1
  return { at: Math.round(at * round) / round, snapped: false }
}

/** A guide stays within one drawing's width (or height) of the drawing, each way, so it can't be lost far off it. */
export const clampGuide = (at: number, size: number) => Math.min(2 * size, Math.max(-size, at))

/** What a guide's position reads as, for its label and for a screen reader. */
export function guideText(g: Pick<Guide, 'axis' | 'at'>, center: number): string {
  if (Math.abs(g.at - center) < 1e-9) return 'Center'
  return `${g.axis === 'x' ? 'X' : 'Y'} ${tickLabel(g.at, Number.isInteger(g.at) ? 1 : 0.1)}`
}
