/**
 * Which preset suits an image (`guessPreset`): Poster for a photo, Line art
 * for ink on paper, otherwise Logo. The app's guide starts on the same guess
 * (apps/app/src/lib/guide.ts), and the command line's `--preset auto` uses it.
 *
 * No DOM: images are shrunk by averaging boxes of pixels, so it runs in a
 * worker or in Node as well as in a page.
 */
import type { ImageLike, PresetName } from './presets'
import { noiseLevel } from './noise'
import { shadeLevel } from './shade'

/** A pixel has color when its channels are more than this apart: gray ink, even scanned, stays under it. */
const COLOR_SPREAD = 40
/** An image is in color when at least this share of its opaque pixels have color. */
const COLOR_SHARE = 0.03
/**
 * More colors than this (`coverColors`) and an image is a photo. Flat art
 * needs a handful: the scripts/fixtures logos 2 to 4, the sample badge 13 to
 * 19 as a JPEG. Photos need dozens: 36 to 81 for scripts/fixtures/photos.
 */
const PHOTO_COLORS = 30
/** The photo check reads a copy this long on its long edge. */
const PHOTO_EDGE = 96
/** The ink check reads a copy this long: at 96 px a drawing's lines blur into gray. */
const INK_EDGE = 256

/** Whether a pixel (r, g, b) has color, by `COLOR_SPREAD`. */
export const isColored = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b) > COLOR_SPREAD

/** Whether RGBA pixels are in color: `COLOR_SHARE` of the opaque ones or more have color. Transparent only: no. */
export function inColor(rgba: ArrayLike<number>): boolean {
  let opaque = 0
  let colored = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    opaque++
    if (isColored(rgba[i], rgba[i + 1], rgba[i + 2])) colored++
  }
  return opaque > 0 && colored / opaque >= COLOR_SHARE
}

/**
 * How many colors (at 4 bits a channel) it takes to cover 90% of the opaque
 * pixels. Read on a small copy (`PHOTO_EDGE`): flat art needs a handful,
 * photos dozens.
 */
export function coverColors(rgba: ArrayLike<number>): number {
  const bins = new Map<number, number>()
  let n = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    n++
    const k = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4)
    bins.set(k, (bins.get(k) ?? 0) + 1)
  }
  const counts = [...bins.values()].sort((a, b) => b - a)
  let covered = 0
  let k = 0
  for (const c of counts) {
    if (covered >= 0.9 * n) break
    covered += c
    k++
  }
  return k
}

/** Gray pixels (lightness between these) inside the dark, away from the paper: a drawing shaded in gray… */
const INK_GRAY = [64, 200]
/** …no nearer the paper (lighter than INK_GRAY's top) than this many pixels, where a line's soft edge is… */
const INK_AWAY = 2
/** …this share of the dark pixels or more, and it is a gray drawing (a faceted stag in grays on black), not ink. */
const INK_GRAYS = 0.1

/**
 * Whether an image is ink on paper: almost no pixel has color, and some are
 * dark: either few, or nearly all of them black. Measured on a small copy
 * (RGBA), transparent pixels left out. A dark gray truck on pale gray (half its
 * pixels dark, few black) is a drawing in gray, not ink: as Line art it came
 * out a black blot. Given the copy's `width`, gray shading inside the dark
 * (INK_GRAYS) also says it isn't ink: Line art drew a faceted black stag's gray
 * facets as solid black.
 */
export function looksInky(rgba: ArrayLike<number>, width?: number): boolean {
  let opaque = 0
  let dark = 0
  let black = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    opaque++
    const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]
    if (luma < 96) dark++
    if (luma < 32) black++
  }
  // Mostly dark is still ink when the dark is black (a silhouette, a stencil).
  const inky = opaque > 0 && !inColor(rgba) && dark / opaque > 0.01 && (dark / opaque < 0.35 || black / dark > 0.8)
  return inky && !(width && grayInside(rgba, width) >= INK_GRAYS * dark)
}

/** How many opaque pixels are gray (INK_GRAY) and at least INK_AWAY px from any lighter pixel. */
function grayInside(rgba: ArrayLike<number>, w: number): number {
  const h = Math.floor(rgba.length / 4 / w)
  const luma = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) luma[i] = rgba[i * 4 + 3] < 128 ? 255 : 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  let gray = 0
  for (let y = INK_AWAY; y < h - INK_AWAY; y++)
    for (let x = INK_AWAY; x < w - INK_AWAY; x++) {
      const l = luma[y * w + x]
      if (l < INK_GRAY[0] || l > INK_GRAY[1]) continue
      let away = true
      for (let dy = -INK_AWAY; dy <= INK_AWAY && away; dy++)
        for (let dx = -INK_AWAY; dx <= INK_AWAY && away; dx++) if (luma[(y + dy) * w + x + dx] > INK_GRAY[1]) away = false
      if (away) gray++
    }
  return gray
}

/**
 * An image shrunk to at most `maxEdge` on its long edge by averaging the
 * pixels each new one covers (alpha-weighted, so a transparent pixel's color
 * doesn't bleed in). Never enlarged: a smaller image comes back as it is.
 */
export function shrink(image: ImageLike, maxEdge: number): ImageLike {
  const { width, height, data } = image
  const long = Math.max(width, height)
  if (long <= maxEdge) return image
  const w = Math.max(1, Math.round((width * maxEdge) / long))
  const h = Math.max(1, Math.round((height * maxEdge) / long))
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = y0; sy < y1; sy++)
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4
          const al = data[i + 3]
          r += data[i] * al
          g += data[i + 1] * al
          b += data[i + 2] * al
          a += al
        }
      const o = (y * w + x) * 4
      const n = (y1 - y0) * (x1 - x0)
      if (a > 0) {
        out[o] = r / a
        out[o + 1] = g / a
        out[o + 2] = b / a
      }
      out[o + 3] = a / n
    }
  }
  return { data: out, width: w, height: h }
}

/**
 * Whether an image looks like a photo, which Poster suits better than the
 * flat-color presets: more than 30 colors cover 90% of it at 96 px.
 */
export function looksLikePhoto(image: ImageLike): boolean {
  return coverColors(shrink(image, PHOTO_EDGE).data) > PHOTO_COLORS
}

/**
 * A photo, not only many-colored (`looksLikePhoto` also says so of detailed
 * paintings and gradient art): grainy (`noiseLevel` this or more: the four
 * photos measured 0.075 to 0.19, the gradient fixtures and the benchmark's
 * still life 0.006 to 0.042, the night-window and pumpkin paintings 0.061 and
 * 0.099)…
 */
export const PHOTO_NOISE = 0.05
/** …and softly shaded (`shadeLevel` this or more: the photos 0.028 to 0.124, the pumpkin painting 0, the night window 0.026). See docs/design-notes.md, "Flagging likely-bad traces". */
export const PHOTO_SHADE = 0.01

/** Many colors, grain and soft shading: a photograph, which Poster suits, not a detailed drawing. */
export function isPhotograph(image: ImageLike): boolean {
  if (!looksLikePhoto(image)) return false
  const { data, width, height } = image
  return noiseLevel(data, width, height) >= PHOTO_NOISE && shadeLevel(data, width, height) >= PHOTO_SHADE
}

/**
 * The preset to start an image on: `poster` for a photo; `illustration` for
 * art with many colors that isn't one (a detailed painting, gradient art);
 * `lineart` for ink on paper (almost no color, some dark lines, not shaded in gray); otherwise
 * `logo`. It reads two small copies of the image, and the full size only when
 * it has many colors.
 *
 * ```ts
 * const svg = toSvg(trace(image, { preset: guessPreset(image) }))
 * ```
 */
export function guessPreset(image: ImageLike): PresetName {
  if (looksLikePhoto(image)) return isPhotograph(image) ? 'poster' : 'illustration'
  const small = shrink(image, INK_EDGE)
  return looksInky(small.data, small.width) ? 'lineart' : 'logo'
}
