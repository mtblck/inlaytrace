/**
 * Likely-bad traces, flagged from the result and the image (`traceWarnings`):
 * what the command line prints beside a file, and what a batch can show
 * before anything is exported.
 *
 * The limits come from tracing every image `npm run score`, `score:photos`
 * and `score:bench` use, and the app's samples, with every preset
 * (scripts/warnings-data.mjs; the numbers are in docs/design-notes.md,
 * "Flagging likely-bad traces"). Each is set well clear of every image traced
 * with the preset that suits it, so a warning means something.
 *
 * Not measured: how closely the trace matches the image. That takes drawing
 * the SVG back into pixels, which needs a renderer the package doesn't have.
 */
import { guessPreset } from './guess'
import { toSvg, type InlayResult } from './inlay'
import { noiseLevel } from './noise'
import type { ImageLike, PresetName } from './presets'
import { shadeLevel } from './shade'

export type TraceWarningCode = 'many-shapes' | 'large-svg' | 'photo-flat-preset'
/** A reason to look at a trace before using it: `code` for programs, `message` for people. */
export type TraceWarning = { code: TraceWarningCode; message: string }

/**
 * Shapes a megapixel past which a trace is following noise or texture rather
 * than shapes (an average shape under 200 px). The presets that suited each
 * image reached 1,933 (Poster on the cardinal photo), every other pairing but
 * Pixel art 2,858; Pixel art on images that aren't pixel art 1,824 to 172,617.
 */
export const MANY_SHAPES_PER_MP = 5000
/** …and only from this many shapes, so a small icon's handful never counts. */
export const MANY_SHAPES_MIN = 2000
/**
 * SVG bytes a pixel past which a file is large for its image: half the
 * image's raw RGBA. The presets that suited each image reached 1.27 (Poster
 * on a 451 × 300 photo), every other pairing but Pixel art 0.82; Pixel art on
 * images that aren't pixel art 0.41 to 14.
 */
export const LARGE_SVG_BYTES_PER_PX = 2
/** …and only from this size, so a 32 px icon's few hundred bytes never count. */
export const LARGE_SVG_MIN = 100 * 1024
/**
 * A photo, for this warning: `guessPreset` says Poster, which it also says of
 * detailed paintings and gradient art, and the image is both grainy
 * (`noiseLevel` this or more: the four photos measured 0.075 to 0.19, the
 * gradient fixtures and the benchmark's still life 0.006 to 0.042, the
 * night-window and pumpkin paintings 0.061 and 0.099)…
 */
export const PHOTO_NOISE = 0.05
/** …and softly shaded (`shadeLevel` this or more: the photos 0.028 to 0.124, the pumpkin painting 0, the night window 0.026). */
export const PHOTO_SHADE = 0.01
/** The presets that draw in flat shapes, which band and blotch a photo: Poster quantizes it instead. */
const FLAT: ReadonlySet<PresetName> = new Set(['logo', 'illustration', 'outline', 'pixel'])

const kb = (bytes: number) => `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`

/**
 * Reasons to doubt a trace, if any: too many shapes for the image's size, an
 * SVG very large for its pixels, or a photo traced with a flat-color preset.
 * `preset` is the one it was traced with (`logo` when none was given).
 * An empty list is a trace with nothing to flag.
 *
 * ```ts
 * const result = trace(image, { preset })
 * for (const w of traceWarnings(result, image, preset)) console.warn(w.message)
 * ```
 */
export function traceWarnings(result: InlayResult, image: ImageLike, preset: PresetName = 'logo'): TraceWarning[] {
  const out: TraceWarning[] = []
  const px = image.width * image.height
  if (!px) return out
  const shapes = result.paths.length
  const perMp = shapes / (px / 1e6)
  if (shapes >= MANY_SHAPES_MIN && perMp >= MANY_SHAPES_PER_MP)
    out.push({
      code: 'many-shapes',
      message: `${shapes.toLocaleString('en-US')} shapes for ${image.width} × ${image.height} px (${Math.round(perMp).toLocaleString('en-US')} a megapixel): the trace is following grain or texture. Try a larger speckle, fewer colors or another preset.`,
    })
  const bytes = toSvg(result).length
  if (bytes >= LARGE_SVG_MIN && bytes / px >= LARGE_SVG_BYTES_PER_PX)
    out.push({
      code: 'large-svg',
      message: `The SVG is ${kb(bytes)}, ${(bytes / px).toFixed(1)} bytes a pixel: half the image's raw pixels or more. Fewer colors or a larger speckle make it smaller.`,
    })
  if (FLAT.has(preset) && guessPreset(image) === 'poster') {
    const { data, width, height } = image
    if (noiseLevel(data, width, height) >= PHOTO_NOISE && shadeLevel(data, width, height) >= PHOTO_SHADE)
      out.push({ code: 'photo-flat-preset', message: `This looks like a photo, and ${preset} draws it in flat shapes, which band and blotch. The poster preset suits photos.` })
  }
  return out
}
