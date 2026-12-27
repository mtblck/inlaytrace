/**
 * Presets and the one-call API (#162, #163): `trace(image, { preset })`.
 *
 * Each preset is a recipe the app tuned and `npm run score` measures: how the
 * palette is picked, what runs before tracing, and the fitting defaults. Any
 * option given overrides the preset's. The app reads its presets from here,
 * so the package and the app can't drift apart.
 */
import { centerline } from './centerline'
import { run, toSvg, traceSteps, type InlayOptions, type InlayResult, type TraceStep } from './inlay'
import { lineInks } from './lineInks'
import { exactPaletteSteps, normalizeHex, oklab, peakPaletteSteps, quantizePaletteSteps } from './palette'
import { deblurSteps } from './deblur'
import { boostLines, smoothSteps, SIGMA_COLOR } from './smooth'
import { drive, within, type AbortSignalLike, type Pauses } from './pause'
import { noiseLevel } from './noise'
import { shadeLevel } from './shade'
import { lineInk } from './lines'
import { stage } from './stages'

export type PresetName = 'logo' | 'illustration' | 'outline' | 'lineart' | 'centerline' | 'poster' | 'pixel'

/**
 * Anything shaped like ImageData: RGBA bytes (4 a pixel), row by row, and the size. A browser's or a Worker's `ImageData`
 * (from a canvas's `getImageData`) is one as it is; so is `{ data, width, height }` with `data` a Uint8ClampedArray,
 * Uint8Array, Node Buffer or plain array. sharp's `{ data, info }` (after `ensureAlpha().raw()`) gives `data` and `info.width`/`info.height`.
 */
export type ImageLike = { readonly data: ArrayLike<number>; readonly width: number; readonly height: number }

/**
 * How the shapes of a color trace lie on one another.
 * - `'cutout'`: each edge is traced once and shared by the shapes either side. In Logo, Illustration and Outline art each
 *   shape is also written whole under the shapes painted on it, so shapes are nested or side by side, never partly overlapping.
 * - `'tiled'`: every shape cut out, so none overlaps another, as a cutter that cuts each piece on its own wants. Poster and
 *   Pixel art tile when cut out anyway.
 * - `'layers'`: each shape whole, larger first, reaching under the shapes painted after it (Poster's default: no seams show).
 */
export type ShapeMode = 'cutout' | 'tiled' | 'layers'
const SHAPE_MODES: readonly ShapeMode[] = ['cutout', 'tiled', 'layers']

export type TraceOptions = {
  /** What the image is: picks the palette, the steps before tracing and every default below. Default 'logo'. */
  preset?: PresetName
  /**
   * Color presets: at most this many colors are picked (with `keepOutlines`, the outlines' ink can be one more).
   * Logo, Illustration and Outline: when the image has fewer to pick, shapes whose own shade is clearly off the
   * nearest picked color add theirs, up to 16 more; a count that holds the palette back adds none, nor does your own `palette`.
   */
  colors?: number
  /** Color presets: trace with exactly these colors (#rrggbb), instead of picking them from the image. */
  palette?: string[]
  /** Fold colors together before tracing, so the edge between them disappears: { '#from': '#into' }, traced hex to traced hex. */
  merge?: Record<string, string>
  /** Regions smaller than speckle × speckle px merge into their surroundings, unless they stand out from them and are as long as that, or a dot from speckle^2.5 / 90 px (2 px at speckle 8). In Logo, Illustration and Outline art, of the image as given: times `scale`, up to 2. */
  speckle?: number
  /** How far, in px, the fitted outline may stray from the pixels. */
  tolerance?: number
  /** Turns sharper than this (degrees) stay corners. */
  cornerAngle?: number
  /** Half-window in px of the smoothing over the pixel staircase (default 12). */
  smoothing?: number
  /**
   * Color presets: how the shapes lie on one another (see `ShapeMode`). `'cutout'` in every preset but Poster, whose default is `'layers'`.
   * (Before 0.18 it could also be `true` or `false`, which is now `exactShapes`.)
   */
  shapes?: ShapeMode
  /** Draw circles, ellipses, (rounded) rectangles and regular polygons exactly. On in Logo, Illustration, Outline art and Line art. */
  exactShapes?: boolean
  /** Thin drawn lines as stroked paths (Outline art). */
  strokes?: boolean
  /**
   * Soft shading as gradient fills. Left out, Illustration and Outline art always look for shades, and Logo and Poster do when the image
   * has soft shading (`shadeLevel` of 0.01 or more), so flat art traces exactly as before. Off with your own `palette`, whose colors a gradient would leave.
   */
  gradients?: boolean
  /** Join lines' ends across small breaks before tracing. */
  closeGaps?: boolean
  /** How many times the image was enlarged before tracing: line widths and gap sizes grow with it, and in Logo, Illustration and Outline art, up to 2×, `speckle` and the clean-up's other sizes, so the trace keeps what the image's own size keeps; whether it was saved without loss is judged as before it was enlarged. Default 1. */
  scale?: number
  /** Ink presets (lineart, centerline): ink is darker than this (0–255), the image's own split when 'auto', adaptive when null. */
  threshold?: number | 'auto' | null
  /** Ink presets: light ink on a dark background. */
  invert?: boolean
  /** Ink presets: only lines (darker than both their sides), not dark areas, for colored drawings. `threshold` then sets how much darker. Plain split when no lines are found. */
  linesOnly?: boolean
  /** Centerline: the stroke width in px; measured from the ink when left out. */
  strokeWidth?: number
  /** Color presets but pixel art: take the blur out of a soft image before picking colors, so it doesn't trace as a band round every shape. Does nothing to crisp images. */
  deblur?: boolean
  /**
   * Color presets: even out noise and painted shading (JPEG artifacts, an image generator's grain, brushwork) before picking colors,
   * so flat areas trace as whole shapes with far fewer points. Left out, Logo, Illustration and Outline art decide for themselves:
   * on when the image's flat areas are noisy (`noiseLevel` of 0.005 or more), off for clean art, which then traces exactly as before. Poster and Pixel art smooth only when asked.
   */
  smoothShading?: boolean
  /** Color presets: darken faint painted outlines first, so the shapes they part don't merge. Their ink comes on top of `colors`. */
  keepOutlines?: boolean
  /** Color presets but pixel art: trace in grays only, `colors` of them (each pixel's OKLab lightness, as a gray). */
  grayscale?: boolean
}

/** A preset's defaults: what `trace` uses for every option not given. */
export type PresetDefaults = Readonly<Pick<TraceOptions, 'colors' | 'speckle' | 'tolerance' | 'cornerAngle' | 'exactShapes' | 'strokes' | 'gradients' | 'closeGaps' | 'threshold'>> & {
  /** Which kind of trace: filled color shapes, one ink's shapes, or strokes down the ink's middle. */
  readonly kind: 'color' | 'ink' | 'centerline'
  /** How the shapes lie on one another: `'cutout'`, or `'layers'` for Poster. Not given for Pixel art (always tiled) or the ink presets. */
  readonly shapes?: Exclude<ShapeMode, 'tiled'>
}

/** How a colour preset picks its palette. Internal: the preset name says it. */
type Picker = 'peak' | 'quantize' | 'exact'

const ILLUSTRATION = { kind: 'color', colors: 24, speckle: 4, tolerance: 0.75, cornerAngle: 60, exactShapes: true, shapes: 'cutout', gradients: true } as const

/** Every preset's defaults, as the app shows them. */
export const presets: Readonly<Record<PresetName, PresetDefaults>> = {
  logo: { kind: 'color', colors: 8, speckle: 8, tolerance: 1, cornerAngle: 45, exactShapes: true, shapes: 'cutout' },
  illustration: ILLUSTRATION,
  outline: { ...ILLUSTRATION, strokes: true, closeGaps: true },
  lineart: { kind: 'ink', threshold: 'auto', speckle: 6, tolerance: 1, cornerAngle: 45, exactShapes: true, closeGaps: true },
  centerline: { kind: 'centerline', threshold: 'auto', speckle: 4, tolerance: 1, cornerAngle: 45, closeGaps: true },
  poster: { kind: 'color', colors: 24, speckle: 8, tolerance: 0.75, cornerAngle: 90, shapes: 'layers' },
  pixel: { kind: 'color', colors: 32, speckle: 0, tolerance: 0.25, cornerAngle: 0 },
}

const PICKER: Partial<Record<PresetName, Picker>> = { logo: 'peak', illustration: 'peak', outline: 'peak', poster: 'quantize', pixel: 'exact' }

/** Below this share of opaque pixels in its exact colours, an image isn't treated as pixel art. */
const EXACT_COVERAGE = 0.9
/** How many colors shapes may add to a picked palette, each for shapes whose measured shade the palette has no color for (see `ownShades` in inlay.ts). */
const SHADES = 16

/**
 * The share of opaque pixels whose colour is exactly one of `palette`, not
 * counting its first (commonest) colour. A JPEG drawing on a white page is
 * 88% white, so counting the page passed it as pixel art; its other 31
 * "exact" colours were near-whites, and the blue drawing traced as white.
 */
function coverage(pixels: ArrayLike<number>, palette: string[]) {
  const set = new Set(palette.map((hex) => parseInt(hex.slice(1), 16)))
  const first = palette.length ? parseInt(palette[0]!.slice(1), 16) : -1
  let opaque = 0
  let hit = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 128) continue
    const c = (pixels[i]! << 16) | (pixels[i + 1]! << 8) | pixels[i + 2]!
    if (c === first) continue
    opaque++
    if (set.has(c)) hit++
  }
  return opaque ? hit / opaque : 1
}

/**
 * How wide a painted outline is looked for, by how many times the image was
 * enlarged: 2 px at its own size (lines up to about 4 px wide), 3 px at 2×.
 */
export const outlineRadius = (scale: number) => Math.min(4, Math.max(2, Math.round(1.5 * scale)))

/**
 * At this `noiseLevel` or more, the flat-art presets smooth an image before tracing unless told not to.
 * Three times the most that art rendered from vectors measured, and half the least of eight generated images saved as JPEG.
 */
export const NOISY = 0.005
/** Logo and Poster draw gradients unasked when this share of the image is softly shaded (`shadeLevel`): flat art measures 0.0003 at most, shaded art 0.1 and up, photos 0.03 and up. */
export const SHADED = 0.01

/**
 * Smoothing unasked is this strong (see `smoothShading`), half of what it is when asked for. On eight generated images saved as
 * JPEG it took 25% of the points off (30 took 28%); on our own fixtures as JPEG, 20 and up began to lose pale fills 21 from the white beside them.
 */
const UNASKED = 15

/** The trace for `image` with `options`: a preset's recipe, with any option given in place of its default. */
export function tracePreset(image: ImageLike, options: TraceOptions = {}): InlayResult {
  return run(presetSteps(image, options))
}

/** `tracePreset` as steps (see `traceSteps`), for `traceAsync`. */
function* presetSteps(image: ImageLike, options: TraceOptions = {}): Generator<TraceStep, InlayResult> {
  const name = options.preset ?? 'logo'
  const p = Object.hasOwn(presets, name) ? presets[name] : undefined
  if (!p) throw new Error(`Unknown preset "${String(name)}". Use one of: ${Object.keys(presets).join(', ')}.`)
  checkImage(image)
  const { width, height } = image
  checkSize(width, height, image.data.length)
  checkScale(options.scale)
  checkNumbers(options)
  const o = { ...p, ...defined(options), ...settled(p, options) }
  if (p.kind === 'color') Object.assign(o, checkColors(o))
  const fit = { speckle: o.speckle ?? 0, tolerance: o.tolerance ?? 1, cornerAngle: o.cornerAngle ?? 45, ...(o.smoothing !== undefined ? { smoothing: o.smoothing } : {}) }
  const scale = o.scale ?? 1
  // The caches below are keyed by hashes of the pixels, each taken once a trace and only if wanted: the deblurred
  // image is looked up by both the smoothing and the shade caches. None of the pixels hashed change during a trace.
  const hashes = new Map<ArrayLike<number>, string>()
  const hash = (a: ArrayLike<number>) => {
    let k = hashes.get(a)
    if (k === undefined) hashes.set(a, (k = hashOf(a)))
    return k
  }
  const source = () => `${width}x${height}:${hash(image.data)}`
  // What is kept for another image goes as soon as this one is traced (#370): each is a full copy of the pixels.
  if (lastSmoothed.length || lastDeblurred) forget(source())
  let px: ArrayLike<number> = image.data
  if (p.kind !== 'color') {
    // Ink is always the dark side: for light ink on dark, flip a copy first.
    if (o.invert) {
      const flipped = Uint8ClampedArray.from(px)
      for (let i = 0; i < flipped.length; i += 4) for (let k = 0; k < 3; k++) flipped[i + k] = 255 - flipped[i + k]!
      px = flipped
    }
    let threshold = o.threshold === undefined ? 'auto' : o.threshold
    // Lines only: the lines found come back black on white, so any split between takes them.
    const found = o.linesOnly ? lineInk(px, width, height, threshold) : null
    if (found) {
      px = found.rgba
      threshold = 128
    }
    if (p.kind === 'centerline') {
      yield { stage: 'label', done: 0 }
      return centerline(px, width, height, { ...fit, threshold, closeGaps: !!o.closeGaps, scale, ...(o.strokeWidth ? { strokeWidth: o.strokeWidth } : {}) })
    }
    return yield* traceSteps(px, width, height, { ...fit, shapes: !!o.exactShapes, mode: 'binary', threshold, closeGaps: !!o.closeGaps, scale })
  }
  // Greys only: each pixel becomes the grey of its own lightness, so every palette picked from it is grey.
  if (o.grayscale && name !== 'pixel' && !o.palette?.length) px = toGray(px)
  // The blur taken out first, so soft edges' ramps don't pick up a colour of their own (a halo).
  if (o.deblur && name !== 'pixel') px = yield* deblurred(px, width, height, scale, hash, source)
  // Painted outlines made plain first, and marked, so neither smoothing nor the clean-up after labelling takes them away.
  const lines = o.keepOutlines ? new Uint8Array(width * height) : undefined
  if (lines) {
    yield { stage: 'palette', done: 0 }
    px = boostLines(px, width, height, outlineRadius(scale), lines)
  }
  yield { stage: 'palette', done: 0 }
  // Noise and painted shading evened out first, so they don't fleck a fill with the neighbouring colour or fray its edge.
  // Unasked, the flat-art presets do it when the image is noisy, and more gently.
  const unasked = o.smoothShading === undefined && PICKER[name] === 'peak' && noiseLevel(px, width, height) >= NOISY
  const strength = o.smoothShading ? SIGMA_COLOR : unasked ? UNASKED : 0
  const given = px
  if (strength) {
    px = yield* within('palette', 0, smoothed(px, width, height, lines, strength, scale, hash, source))
    stage('smoothed', px, null)
  }
  yield { stage: 'palette', done: 0.5 }
  const picker = PICKER[name]!
  const colors = o.colors ?? 8
  const own = o.palette?.length ? o.palette : null // already checked, in lower-case #rrggbb
  // Peaks are told the width, so they can find pale tints by their flatness.
  let palette =
    own ?? (yield* within('palette', 0.5, picker === 'exact' ? exactPaletteSteps(px, colors) : picker === 'quantize' ? quantizePaletteSteps(px, colors) : peakPaletteSteps(px, colors, { width, scale })))
  // The outlines' ink is a line, not a fill: it comes on top of the cap. On a busy poster at 2×,
  // Keep painted outlines' near-black took Logo's eighth color and cut the red dress.
  // Kept only if the outlines' ink is still one of them.
  if (!own && lines && picker === 'peak' && palette.length >= colors && hasInkOf(px, lines, palette)) {
    const more = yield* within('palette', 0.7, peakPaletteSteps(px, colors + 1, { width, scale }))
    if (hasInkOf(px, lines, more)) palette = more
  }
  // A count that held the palette back is a limit you set: shapes get colors of their own only when it left room (the line inks added next fill room, they don't mark a limit).
  const room = palette.length < colors
  // And the inks of thin drawn lines no color was picked for, while there is room under the cap.
  if (!own && picker === 'peak' && palette.length < colors) palette = [...palette, ...lineInks(px, width, palette, scale).slice(0, colors - palette.length)]
  yield { stage: 'palette', done: 0.8 }
  // Pixel art is its exact colours, which cover all of it. When they cover
  // little (a photo, or art saved as JPEG), the most common exact colours are
  // near-copies of the commonest one: a photo's 32 were all black and grey.
  // Then cluster instead, as Poster does; the edges stay pixel-exact.
  if (!own && picker === 'exact' && coverage(px, palette) < EXACT_COVERAGE) palette = yield* within('palette', 0.85, quantizePaletteSteps(px, colors))
  const pixels = name === 'pixel'
  const merge = o.merge && Object.keys(o.merge).length ? { merge: o.merge } : {}
  yield { stage: 'palette', done: 0.9 }
  // Gradients' stops are sampled from the image, so they'd bring back colours your own palette doesn't have.
  // Logo and Poster band a shade into flat tints unless asked; they look for shades by themselves when the image, as it came, has some.
  const shaded = options.gradients === undefined && !own && !p.gradients && name !== 'pixel' && shadeOf(given, width, height, hash) >= SHADED
  const gradients = options.gradients ?? (!own && (!!p.gradients || shaded))
  const raw: InlayOptions = {
    ...fit,
    mode: 'palette',
    palette,
    ...merge,
    shapes: !!o.exactShapes && !pixels,
    pixels,
    stacked: !pixels && o.shapes === 'layers',
    wholeBackground: !pixels && picker === 'peak' && o.shapes === 'cutout',
    // Poster's clusters get a photo's clean-up; flat art's real colours get flat art's.
    photo: picker === 'quantize',
    strokes: !!o.strokes && !pixels && picker !== 'quantize',
    gradients: gradients && !pixels,
    // Your own colours are all kept: none is folded into another as a faint shade of it.
    faint: !own,
    shades: !own && picker === 'peak' && room ? SHADES : 0,
    closeGaps: !!o.closeGaps,
    scale,
    ...(lines ? { lines } : {}),
    // How softly two close colours meet is read from the image as it came: smoothing softens a pale fill's edge too.
    ...(unasked ? { given } : {}),
  }
  const result = yield* traceSteps(px, width, height, raw)
  if (strength) result.smoothed = true
  if (shaded) result.shaded = true
  return result
}

/** Hashes of pixels (`hashOf`, each array's taken once a trace), and the image's key: what the caches are keyed by. */
type Hash = (px: ArrayLike<number>) => string
type Source = () => string

/**
 * `smoothShading`, remembering its last answer for the same reason `deblurred` does: it costs a second or two per megapixel,
 * and the app traces the same pixels again on every slider change. Each answer notes the image it was for (`source`, the
 * image as given, before deblurring or outlines change it), so a trace of another image lets it go (`forget`, #370): each is
 * a full copy of the pixels (41 MB at 3200 × 3200).
 */
const lastSmoothed: { image: string; key: string; out: Uint8ClampedArray }[] = []
function* smoothed(px: ArrayLike<number>, width: number, height: number, keep: Uint8Array | undefined, strength: number, scale: number, hash: Hash, source: Source): Pauses<Uint8ClampedArray> {
  const key = `${width}x${height}@${strength}x${scale}:${hash(px)}:${keep ? hashOf(keep) : ''}`
  const found = lastSmoothed.find((s) => s.key === key)
  if (found) return found.out
  const out = yield* smoothSteps(px, width, height, keep, strength, scale)
  // The last two are kept, so switching between half strength and full on the same image doesn't smooth it again.
  lastSmoothed.unshift({ image: source(), key, out })
  lastSmoothed.length = Math.min(lastSmoothed.length, 2)
  return out
}

/** Lets go of what `smoothed` and `deblurred` kept for any image but `image` (a `Source`'s key). */
function forget(image: string) {
  for (let k = lastSmoothed.length - 1; k >= 0; k--) if (lastSmoothed[k]!.image !== image) lastSmoothed.splice(k, 1)
  if (lastDeblurred && lastDeblurred.image !== image) lastDeblurred = null
}

/** `shadeLevel`, remembering its last answer: the app traces the same pixels again on every slider change, and the measure takes up to a few tenths of a second. */
let lastShade: { key: string; level: number } | null = null
function shadeOf(px: ArrayLike<number>, width: number, height: number, hash: Hash): number {
  const key = `${width}x${height}:${hash(px)}`
  if (lastShade?.key !== key) lastShade = { key, level: shadeLevel(px, width, height) }
  return lastShade.level
}

/**
 * Forget what traces remember between calls: the last smoothed images, the last shade measure and the last deblurred
 * image (each a full copy of the pixels, tens of MB for a big photo). They only save time when the same pixels are
 * traced again, as the app does on every slider change, and are let go by the next trace of another image anyway; call
 * this to give the memory back sooner, for example from a server between requests. Never changes a trace's result.
 */
export function clearCaches(): void {
  lastSmoothed.length = 0
  lastShade = null
  lastDeblurred = null
}

/** Two hashes of every byte, as one key: milliseconds for a megapixel. */
function hashOf(px: ArrayLike<number>) {
  let h1 = 0x811c9dc5
  let h2 = 0x9747b28c
  for (let i = 0; i < px.length; i++) {
    h1 = Math.imul(h1 ^ px[i]!, 0x01000193)
    h2 = (Math.imul(h2, 0x5bd1e995) + px[i]! + (h2 >>> 15)) | 0
  }
  return `${h1 >>> 0}:${h2 >>> 0}`
}

/**
 * `deblur`, remembering its last answer: the app traces the same pixels
 * again on every slider change (and the target-size search many times), and
 * deblurring costs seconds where the trace costs a fraction of that. Keyed by
 * two hashes of every byte, which take milliseconds; so the last deblurred
 * image stays in memory until another image is traced (`forget`, #370), or
 * another deblurring of it starts. As steps: a first one
 * before it starts, then one at each of `deblurSteps`' pauses; a single one
 * when the answer was remembered.
 */
let lastDeblurred: { image: string; key: string; out: Uint8ClampedArray } | null = null
function* deblurred(px: ArrayLike<number>, width: number, height: number, scale: number, hash: Hash, source: Source): Generator<TraceStep, Uint8ClampedArray> {
  const key = `${width}x${height}@${scale}:${hash(px)}`
  if (lastDeblurred?.key === key) {
    yield { stage: 'deblur', done: 1 }
    return lastDeblurred.out
  }
  lastDeblurred = null
  yield { stage: 'deblur', done: 0 }
  const steps = deblurSteps(px, width, height, undefined, scale)
  for (let pauses = 1; ; pauses++) {
    const r = steps.next()
    if (r.done) {
      lastDeblurred = { image: source(), key, out: r.value }
      return r.value
    }
    // How many pauses there will be isn't known ahead: the search stops when it settles. About this many, usually.
    yield { stage: 'deblur', done: Math.min(1, pauses / DEBLUR_PAUSES) }
  }
}
const DEBLUR_PAUSES = 36

/** sRGB (0–255) of the grey whose OKLab lightness is `l`: for a grey, L is the cube root of its linear light. */
const greyOf = (l: number) => {
  const y = Math.min(1, Math.max(0, l)) ** 3
  return Math.round(255 * (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055))
}

/** A copy of the image in greys of each pixel's own OKLab lightness; alpha kept. */
function toGray(px: ArrayLike<number>): Uint8ClampedArray {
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

/** Throws unless `width` and `height` are whole numbers of at least 1 and `length` bytes hold that many RGBA pixels. */
function checkSize(width: number, height: number, length: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error(`The image's width and height must be whole numbers of at least 1, not ${width} × ${height}.`)
  if (length < width * height * 4) {
    const rgb = length === width * height * 3 ? ' It looks like RGB without alpha: with sharp, call `.ensureAlpha()` before `.raw()`.' : ''
    throw new Error(`The image needs ${width} × ${height} × 4 bytes of RGBA, and has ${length}.${rgb}`)
  }
}

/** Throws unless `scale` is left out or a finite number above 0 (NaN would switch the clean-up off without a word). */
function checkScale(scale: number | undefined) {
  if (scale !== undefined && !(Number.isFinite(scale) && scale > 0)) throw new Error(`\`scale\` must be a number above 0, not ${scale}.`)
}

/**
 * The number options, each checked when given (null counts as not given, as JSON configs write it), so a value
 * that can't mean anything (`colors: 0`, a `threshold` of "128") throws instead of tracing an empty drawing.
 */
function checkNumbers(o: TraceOptions) {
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
  if (o.threshold !== 'auto') at('threshold', (n) => n >= 0 && n <= 255, "a number from 0 to 255, 'auto' or null")
}

/** A palette and a merge map with every color checked (hex, '#rrggbb' or '#rgb') and written as lower-case '#rrggbb'. Throws a clear Error for one that isn't. */
function checkColors<T extends { palette?: string[]; merge?: Record<string, string> }>(o: T): Pick<T, 'palette' | 'merge'> {
  const out: Pick<T, 'palette' | 'merge'> = {} as T
  if (o.palette) {
    if (!Array.isArray(o.palette)) throw new Error('`palette` must be an array of hex colors.')
    out.palette = o.palette.map(normalizeHex)
  }
  if (o.merge) out.merge = Object.fromEntries(Object.entries(o.merge).map(([from, to]) => [normalizeHex(from), normalizeHex(to)]))
  return out
}

/**
 * Options removed in 0.18, each with what to use instead. Given, they throw rather than being ignored,
 * which would trace something other than what was asked for without a word.
 */
const REMOVED: Readonly<Record<string, string>> = {
  layers: "`layers` was removed in 0.18: use `shapes: 'layers'` (for true) or `shapes: 'cutout'` (for false).",
  wholeBackground: "`wholeBackground` was removed in 0.18: use `shapes: 'tiled'` (for false) or `shapes: 'cutout'` (for true, the default).",
}

/**
 * `shapes` as the trace reads it: the mode given, or the preset's (`'cutout'` when it has none).
 * Throws on a `shapes` that isn't a mode, and on an option removed in 0.18.
 */
function settled(p: PresetDefaults, o: TraceOptions): { shapes: ShapeMode } {
  for (const [key, message] of Object.entries(REMOVED)) if ((o as Record<string, unknown>)[key] != null) throw new Error(message)
  // null as unset, as JSON configs give it (for the removed options too).
  const shapes: unknown = o.shapes ?? undefined
  if (typeof shapes === 'boolean') throw new Error(`\`shapes: ${shapes}\` was removed in 0.18: use \`exactShapes: ${shapes}\`. \`shapes\` is now one of ${SHAPE_MODES.map((m) => `'${m}'`).join(', ')}.`)
  if (shapes !== undefined && !SHAPE_MODES.includes(shapes as ShapeMode)) throw new Error(`\`shapes\` must be one of ${SHAPE_MODES.map((m) => `'${m}'`).join(', ')}, not ${JSON.stringify(shapes)}.`)
  return { shapes: (shapes as ShapeMode | undefined) ?? p.shapes ?? 'cutout' }
}

/** Throws unless `image` is an object with array-like `data` (ImageData, or `{ data, width, height }`). */
function checkImage(image: ImageLike) {
  if (!image || typeof image !== 'object' || !image.data || typeof image.data.length !== 'number')
    throw new Error('The image must be ImageData, or { data, width, height } with `data` its RGBA bytes (a Uint8ClampedArray, Uint8Array, Buffer or array).')
}

/** The options given, without the ones explicitly undefined (which would hide a preset's default). */
function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}

/**
 * Trace an image into filled shapes that share their edges exactly (or, with
 * the centerline preset, strokes down the ink's middle).
 *
 *     trace(imageData, { preset: 'logo' })
 *     trace({ data, width, height }, { preset: 'poster', colors: 16 })
 */
export function trace(image: ImageLike, options?: TraceOptions): InlayResult {
  noPositional('trace', options)
  return tracePreset(image, options)
}

/** `toSvg(trace(…))` in one call. */
export function traceInlay(image: ImageLike, options?: TraceOptions): string {
  noPositional('traceInlay', options)
  return toSvg(tracePreset(image, options))
}

/** Throws for the positional form, `trace(rgba, width, height, options)`, removed in 0.18. */
function noPositional(name: string, options: unknown) {
  if (typeof options === 'number') throw new Error(`\`${name}(rgba, width, height, options)\` was removed in 0.18: use \`${name}({ data: rgba, width, height }, { preset, … })\`.`)
}

export type { AbortSignalLike }

export type TraceAsyncOptions = TraceOptions & {
  /** Stops the trace at its next pause: the promise rejects with the signal's reason. */
  signal?: AbortSignalLike
  /** Called at each pause with the stage under way and how far through it (0 to 1). */
  onProgress?: (step: TraceStep) => void
}

/**
 * `trace`, but it pauses between its stages (and every few hundred edges
 * while fitting) to report progress and let the thread get on with other
 * work, and it stops when `signal` aborts. Same result as `trace`.
 *
 *     const controller = new AbortController()
 *     const result = await traceAsync(image, { preset: 'poster', signal: controller.signal, onProgress: (s) => console.log(s.stage, s.done) })
 */
export async function traceAsync(image: ImageLike, options: TraceAsyncOptions = {}): Promise<InlayResult> {
  const { signal, onProgress, ...rest } = options
  return drive(presetSteps(image, rest), signal, onProgress)
}

/**
 * Whether a colour of `palette` is the painted outlines' ink: most of the
 * pixels nearest it (by RGB) are ones boostLines marked as lines, and there
 * are enough of them to be lines (0.1% of the image), not a small dark fill
 * beside one.
 */
const INK_SHARE = 0.001

function hasInkOf(px: ArrayLike<number>, lines: Uint8Array, palette: string[]): boolean {
  const rgb = palette.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] as const)
  const all = new Uint32Array(rgb.length)
  const inLines = new Uint32Array(rgb.length)
  let any = false
  let opaque = 0
  for (let p = 0; p < lines.length; p++) {
    const i = p * 4
    if (px[i + 3]! < 128) continue
    opaque++
    let best = 0
    let bestD = Infinity
    for (let k = 0; k < rgb.length; k++) {
      const c = rgb[k]!
      const d = (px[i]! - c[0]) ** 2 + (px[i + 1]! - c[1]) ** 2 + (px[i + 2]! - c[2]) ** 2
      if (d < bestD) {
        bestD = d
        best = k
      }
    }
    all[best]++
    if (lines[p]) {
      inLines[best]++
      any = true
    }
  }
  return any && rgb.some((_, k) => all[k]! >= INK_SHARE * opaque && inLines[k]! * 2 >= all[k]!)
}
