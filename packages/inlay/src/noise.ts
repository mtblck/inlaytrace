/**
 * How much of an image's flat colour is noisy: JPEG blocks and ringing, or the
 * grain an image generator leaves.
 *
 * Art exported from a drawing program is flat to the last bit inside each
 * shape. The same art saved as a JPEG, or made by an image model, flickers by
 * a few levels from pixel to pixel. Labelled pixel by pixel, that flicker
 * frays every edge and specks every fill, and the fitter spends points
 * following it. So the colour presets measure it, and smooth it away first
 * when it is there (`smoothShading`).
 *
 * The measure looks only where the image is nearly flat (a 5 × 5 window whose
 * lightness spans at most `FLAT` levels, so no edge runs through it) and
 * counts the pixels there that stand off by `STEP` levels or more from the
 * two either side of them, in each of the four directions. A smooth gradient
 * doesn't count: its neighbours cancel. Nor does the edge of a pale fill on
 * white, close enough to pass for flat: along the edge the pixels match.
 */

/** A window is flat when its lightness spans this many levels (0–255) at most. */
const FLAT = 24
/** A pixel is noisy when it differs by this many levels from the mean of the two pixels either side of it, whichever way they are taken. */
const STEP = 0.75
/** About this many windows are measured, spread over the image. */
const SAMPLES = 250_000

/**
 * The share (0–1) of `rgba`'s flat areas that is noisy. 0.0014 at most for
 * fourteen drawings rendered from vectors at 640 px; 0.002 to 0.013 for the
 * same as JPEGs (quality 72 and 92); 0.01 to 0.04 for eight generated images
 * saved as JPEG; 0.04 and up for photos. 0 when the image has no flat area to
 * measure.
 */
export function noiseLevel(rgba: ArrayLike<number>, width: number, height: number): number {
  if (width < 5 || height < 5) return 0
  const n = width * height
  // Lightness in tenths of a level; -1 where transparent.
  const lum = new Int16Array(n)
  for (let p = 0, i = 0; p < n; p++, i += 4) lum[p] = rgba[i + 3]! < 128 ? -1 : Math.round(2.99 * rgba[i]! + 5.87 * rgba[i + 1]! + 1.14 * rgba[i + 2]!)
  const stride = Math.max(1, Math.floor(Math.sqrt(n / SAMPLES)))
  let flat = 0
  let noisy = 0
  for (let y = 2; y < height - 2; y += stride)
    window: for (let x = 2; x < width - 2; x += stride) {
      const p = y * width + x
      let lo = 2550
      let hi = 0
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const v = lum[p + dy * width + dx]!
          if (v < 0) continue window
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
      if (hi - lo > FLAT * 10) continue
      flat++
      // Along a straight edge between two close colours (a pale fill on white) the pixels match, so the least of the four directions is taken.
      const c = 2 * lum[p]!
      const least = Math.min(Math.abs(c - lum[p - 1]! - lum[p + 1]!), Math.abs(c - lum[p - width]! - lum[p + width]!), Math.abs(c - lum[p - width - 1]! - lum[p + width + 1]!), Math.abs(c - lum[p - width + 1]! - lum[p + width - 1]!))
      if (least >= STEP * 20) noisy++
    }
  return flat ? noisy / flat : 0
}
