/** Colors as [r, g, b], OKLab (with a cache, since every pass converts the same pixels), and hex in and out. */
import { hypot3 } from './hypot'

export type Rgb = [number, number, number]
export function oklab([r, g, b]: Rgb): Rgb {
  const out: Rgb = [0, 0, 0]
  oklabInto(r, g, b, out, 0)
  return out
}

/**
 * `oklab`, written into `out` at `at` instead of returned: the per-pixel loops
 * call it hundreds of thousands of times a trace, and a fresh array for each
 * was a good part of its cost. Same arithmetic, so the same numbers.
 */
export function oklabInto(r: number, g: number, b: number, out: { [i: number]: number }, at: number) {
  // A pixel's color, not a mix of two: a trace converts the same ones over and over, one pass after another.
  if ((r & 255) === r && (g & 255) === g && (b & 255) === b) {
    const key = (r << 16) | (g << 8) | b
    const slot = (key ^ (key >> 9)) & (LAB_SLOTS - 1)
    if (LAB_KEYS[slot] !== key) {
      LAB_KEYS[slot] = key
      convert(r, g, b, LAB_KEPT, slot * 3)
    }
    out[at] = LAB_KEPT[slot * 3]
    out[at + 1] = LAB_KEPT[slot * 3 + 1]
    out[at + 2] = LAB_KEPT[slot * 3 + 2]
  } else convert(r, g, b, out, at)
}

/** The last color each slot held (-1: none yet) and its OKLab, for `oklabInto`: a fixed 2 MB. */
const LAB_SLOTS = 1 << 16
const LAB_KEYS = new Int32Array(LAB_SLOTS).fill(-1)
const LAB_KEPT = new Float64Array(LAB_SLOTS * 3)

function convert(r: number, g: number, b: number, out: { [i: number]: number }, at: number) {
  const lr = lin(r)
  const lg = lin(g)
  const lb = lin(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  out[at] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  out[at + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  out[at + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
}

const linear = (c: number) => {
  c /= 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/**
 * sRGB to linear light, from a table at 1/16 steps: labelling reads hundreds of
 * mixes per in-between colour (every pair of a 24-colour palette), and the
 * power was half its time. Interpolated, it is within 1e-7 of the formula.
 */
const LIN_STEPS = 16
const LIN = Float64Array.from({ length: 255 * LIN_STEPS + 2 }, (_, i) => linear(i / LIN_STEPS))
function lin(c: number) {
  if (!(c > 0)) return 0
  if (c >= 255) return linear(c)
  const x = c * LIN_STEPS
  const i = Math.floor(x)
  return LIN[i] + (LIN[i + 1] - LIN[i]) * (x - i)
}
export const distance2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

export const distance = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])

export const toHex = (rgb: Rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
const HEX6 = /^#[0-9a-f]{6}$/i
const HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i

/**
 * A color you give as '#rrggbb' or '#rgb' (any case), as '#rrggbb' in lower case: the form every trace compares and
 * writes colors in. Throws a clear Error for anything else ('red', 'rgb(…)', '#ffff', a number), instead of letting
 * it become NaN deep in a trace.
 */
export function normalizeHex(color: string): string {
  if (typeof color === 'string') {
    if (HEX6.test(color)) return color.toLowerCase()
    const m = HEX3.exec(color)
    if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase()
  }
  throw new Error(`Not a color: ${JSON.stringify(color)}. Use hex, as '#rrggbb' or '#rgb'.`)
}

/** '#rrggbb' (or '#rgb') as [r, g, b]. Throws for anything else (see `normalizeHex`). */
export const hexToRgb = (hex: string): Rgb => {
  const h = HEX6.test(hex) ? hex : normalizeHex(hex)
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
}

/** sRGB (0–255) of the grey whose OKLab lightness is `l`: for a grey, L is the cube root of its linear light. */
const greyOf = (l: number) => {
  const y = Math.min(1, Math.max(0, l)) ** 3
  return Math.round(255 * (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055))
}

/** A copy of the image in greys of each pixel's own OKLab lightness; alpha kept. */
export function toGray(px: ArrayLike<number>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length)
  const seen = new Map<number, number>()
  for (let i = 0; i < px.length; i += 4) {
    const key = (px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!
    let v = seen.get(key)
    if (v === undefined) seen.set(key, (v = greyOf(oklab([px[i]!, px[i + 1]!, px[i + 2]!])[0])))
    out[i] = out[i + 1] = out[i + 2] = v
    out[i + 3] = px[i + 3]!
  }
  return out
}
