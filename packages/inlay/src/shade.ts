/**
 * How much of an image is softly shaded: a sky's gradient, a ball's
 * highlight, a glow.
 *
 * Flat art is flat inside every shape, and steps hard at every edge. A shade
 * does neither: its colour climbs by a fraction of a level per pixel, in one
 * direction, for a long way. A palette cuts that into bands, so the colour
 * presets measure it first and draw shades as gradients when it is there
 * (`gradients`).
 *
 * The measure reads the image through 3 × 3 means, which average noise down.
 * A sampled pixel is shaded when its colour changes across it by a little
 * (`MIN` to `MAX` levels over 2 × `REACH` px, in the channel that changes
 * most), changes evenly (no more bend than a third of the change, so not an
 * edge), and the four points `REACH` px either side of it change the same
 * way at about the same rate. Noise fails the last test: its slopes point
 * anywhere.
 */
import { hypot2 } from './hypot'

/** Slopes are measured between means this many px either side of a point. */
const REACH = 6
/** A shade changes by at least this many levels (0–255) across 2 × REACH px… */
const MIN = 1.5
/** …and at most this many: more is an edge. */
const MAX = 60
/** How far the middle may stand off the two sides' mean, as a share of the change (and at least `BEND_MIN` levels, which noise alone reaches). */
const BEND = 0.3
const BEND_MIN = 1.5
/** The neighbours' slopes must point within about 30° of the pixel's (cosine)… */
const ALIGNED = 0.85
/** …and be within this factor of its size. */
const RATE = 1.8
/** About this many pixels are measured, spread over the image. */
const SAMPLES = 60_000

/**
 * The share (0–1) of `rgba` that is softly shaded. 0.0003 at most for
 * thirty-odd flat drawings (rendered from vectors, saved as JPEG, or made by
 * an image generator); 0.1 to 0.5 for seven drawings with gradients; 0.03 to
 * 0.12 for three photos.
 */
export function shadeLevel(rgba: ArrayLike<number>, width: number, height: number): number {
  const edge = 2 * REACH + 2
  if (width <= 2 * edge || height <= 2 * edge) return 0
  /** The 3 × 3 mean of one channel about a pixel, or NaN where any of it is transparent. */
  const mean = (x: number, y: number, c: number) => {
    let s = 0
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const i = 4 * ((y + dy) * width + x + dx)
        if (rgba[i + 3]! < 128) return NaN
        s += rgba[i + c]!
      }
    return s / 9
  }
  /** The slope at a point in the channel that changes most, with how far the middle bends off each axis. NaN size by transparency. */
  const slope = (x: number, y: number) => {
    let best = { gx: 0, gy: 0, size: -1, bend: 0 }
    for (let c = 0; c < 3; c++) {
      const m = mean(x, y, c)
      const l = mean(x - REACH, y, c)
      const r = mean(x + REACH, y, c)
      const u = mean(x, y - REACH, c)
      const d = mean(x, y + REACH, c)
      const size = hypot2(r - l, d - u)
      if (Number.isNaN(size)) return { gx: 0, gy: 0, size: NaN, bend: 0 }
      if (size > best.size) best = { gx: r - l, gy: d - u, size, bend: Math.max(Math.abs(l + r - 2 * m), Math.abs(u + d - 2 * m)) }
    }
    return best
  }
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / SAMPLES)))
  let total = 0
  let shaded = 0
  for (let y = edge; y < height - edge; y += stride)
    sample: for (let x = edge; x < width - edge; x += stride) {
      total++
      const g = slope(x, y)
      if (!(g.size >= MIN && g.size <= MAX) || g.bend > Math.max(BEND_MIN, BEND * g.size)) continue
      for (const [dx, dy] of [[REACH, 0], [-REACH, 0], [0, REACH], [0, -REACH]] as const) {
        const k = slope(x + dx, y + dy)
        if (!(k.size >= MIN * 0.6 && k.size <= MAX) || k.gx * g.gx + k.gy * g.gy < ALIGNED * k.size * g.size || k.size > RATE * g.size || g.size > RATE * k.size) continue sample
      }
      shaded++
    }
  return total ? shaded / total : 0
}
