/**
 * Text set with the Text tool. It's drawn as one shape, its letters' outlines,
 * so it looks the same in every file and every tool works on it; what it says
 * and how it's set goes with the shape, so it can be typed in again. Small, as
 * it loads with the app: setting the type is lib/textRender.ts.
 *
 * `of` is a fingerprint of the outlines those words were drawn as. Moving,
 * scaling and turning the shape renew it; anything else that changes the
 * outlines (a node, a cut, Combine) leaves it behind, and the shape is then a
 * plain one. So a tool that knows nothing of text can't leave words on a shape
 * that no longer says them.
 */
import type { Affine } from './transform'

export const ALIGNS = ['left', 'center', 'right'] as const
export type TextAlign = (typeof ALIGNS)[number]
/** How text is set: `font` is a style's id (public/models/fonts/index.json), `spacing` between letters in hundredths of the size, `leading` from line to line in sizes. */
export type TextStyle = { font: string; size: number; align: TextAlign; spacing: number; leading: number }
/** `at` places the text in the drawing: its first line's baseline starts (or centers, or ends) at the origin. */
export type TextInfo = TextStyle & { words: string; at: [number, number, number, number, number, number]; of: string }

export const TEXT_DEFAULT: TextStyle = { font: 'Montserrat-700', size: 48, align: 'left', spacing: 0, leading: 1.2 }
/** The most one text holds, and what its settings keep to. */
export const MAX_WORDS = 500
export const TEXT_LIMITS = { size: [1, 5000], spacing: [-20, 200], leading: [0.5, 5] } as const

/** A scaled text's own size can be past what its field takes, which is the size it's seen at; these are only sane bounds. */
const KEPT_SIZE = [1e-4, 1e7] as const
export const keptSize = (v: number) => Math.min(KEPT_SIZE[1], Math.max(KEPT_SIZE[0], v))

/** A short fingerprint (FNV-1a) of path data. */
export function fingerprint(d: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d.charCodeAt(i), 0x01000193)
  return `${d.length.toString(36)}-${(h >>> 0).toString(36)}`
}

/** The text a shape still says, or null for a plain shape. */
export const textOf = (p: { d: string; text?: TextInfo }): TextInfo | null => (p.text && p.text.of === fingerprint(p.d) ? p.text : null)

/** A shape's text once the shape has been moved, scaled or turned by `m` into `d`. */
export function moveText(p: { d: string; text?: TextInfo }, m: Affine, d: string): TextInfo | undefined {
  const t = textOf(p)
  if (!t) return undefined
  const [a, b, c, e, x, y] = t.at
  return { ...t, at: [m.a * a + m.c * b, m.b * a + m.d * b, m.a * c + m.c * e, m.b * c + m.d * e, m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f], of: fingerprint(d) }
}

/** How much bigger the text is drawn than it's set: scaling its box scales its size with it. */
export const textScale = (t: Pick<TextInfo, 'at'>) => Math.sqrt(Math.abs(t.at[0] * t.at[3] - t.at[1] * t.at[2]))

const within = (v: unknown, [lo, hi]: readonly [number, number]): v is number => typeof v === 'number' && v >= lo && v <= hi

/** Saved text with everything checked, or undefined. */
export function checkText(x: unknown): TextInfo | undefined {
  if (!x || typeof x !== 'object') return undefined
  const { words, font, size, align, spacing, leading, at, of } = x as Record<string, unknown>
  if (typeof words !== 'string' || !words.trim() || words.length > MAX_WORDS || typeof of !== 'string' || of.length > 32) return undefined
  // It becomes part of a file's address.
  if (typeof font !== 'string' || !/^[A-Za-z0-9]{1,40}-\d{3}$/.test(font)) return undefined
  if (!within(size, KEPT_SIZE) || !within(spacing, TEXT_LIMITS.spacing) || !within(leading, TEXT_LIMITS.leading) || !ALIGNS.includes(align as TextAlign)) return undefined
  if (!Array.isArray(at) || at.length !== 6 || !at.every((v) => Number.isFinite(v))) return undefined
  return { words, font, size, align: align as TextAlign, spacing, leading, at: [...at] as TextInfo['at'], of }
}
