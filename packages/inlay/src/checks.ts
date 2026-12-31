/** The checks `trace` makes on what it's given, each throwing a clear Error rather than tracing something else without a word. */
import { normalizeHex } from './palette'
import type { ImageLike, TraceOptions } from './presets'

/** Throws unless `width` and `height` are whole numbers of at least 1 and `length` bytes hold that many RGBA pixels. */
export function checkSize(width: number, height: number, length: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error(`The image's width and height must be whole numbers of at least 1, not ${width} × ${height}.`)
  if (length < width * height * 4) {
    const rgb = length === width * height * 3 ? ' It looks like RGB without alpha: with sharp, call `.ensureAlpha()` before `.raw()`.' : ''
    throw new Error(`The image needs ${width} × ${height} × 4 bytes of RGBA, and has ${length}.${rgb}`)
  }
}

/** Throws unless `scale` is left out or a finite number above 0 (NaN would switch the clean-up off without a word). */
export function checkScale(scale: number | undefined) {
  if (scale !== undefined && !(Number.isFinite(scale) && scale > 0)) throw new Error(`\`scale\` must be a number above 0, not ${scale}.`)
}

/**
 * The number options, each checked when given (null counts as not given, as JSON configs write it), so a value
 * that can't mean anything (`colors: 0`, a `threshold` of "128") throws instead of tracing an empty drawing.
 */
export function checkNumbers(o: TraceOptions) {
  const at = (key: keyof TraceOptions, ok: (n: number) => boolean, rule: string) => {
    const v: unknown = o[key]
    if (v != null && !(typeof v === 'number' && Number.isFinite(v) && ok(v))) throw new Error(`\`${key}\` must be ${rule}, not ${JSON.stringify(v)}.`)
  }
  at('colors', (n) => Number.isInteger(n) && n >= 1, 'a whole number from 1')
  at('speckle', (n) => n >= 0, 'a number from 0')
  at('tolerance', (n) => n > 0, 'a number above 0')
  at('cornerAngle', (n) => n >= 0 && n <= 180, 'a number of degrees from 0 to 180')
  at('smoothing', (n) => n >= 0, 'a number from 0')
  at('strokeWidth', (n) => n > 0, 'a number above 0')
  at('triangles', (n) => n >= 2 && n <= 100_000, 'a number from 2 to 100,000')
  if (o.threshold !== 'auto') at('threshold', (n) => n >= 0 && n <= 255, "a number from 0 to 255, 'auto' or null")
}

/** A palette and a merge map with every color checked (hex, '#rrggbb' or '#rgb') and written as lower-case '#rrggbb'. Throws a clear Error for one that isn't. */
export function checkColors<T extends { palette?: string[]; merge?: Record<string, string> }>(o: T): Pick<T, 'palette' | 'merge'> {
  const out: Pick<T, 'palette' | 'merge'> = {} as T
  if (o.palette) {
    if (!Array.isArray(o.palette)) throw new Error('`palette` must be an array of hex colors.')
    out.palette = o.palette.map(normalizeHex)
  }
  if (o.merge) out.merge = Object.fromEntries(Object.entries(o.merge).map(([from, to]) => [normalizeHex(from), normalizeHex(to)]))
  return out
}

/** Throws unless `image` is an object with array-like `data` (ImageData, or `{ data, width, height }`). */
export function checkImage(image: ImageLike) {
  if (!image || typeof image !== 'object' || !image.data || typeof image.data.length !== 'number')
    throw new Error('The image must be ImageData, or { data, width, height } with `data` its RGBA bytes (a Uint8ClampedArray, Uint8Array, Buffer or array).')
}
