/**
 * Lines only, for the ink presets: the drawn lines of a colored drawing,
 * without the dark areas between them.
 *
 * Line art splits by lightness, so on a painted drawing every shadow, dark
 * mug and green leaf darker than the split came out as solid ink. A line is
 * darker than both of its sides; a dark area is darker than only one. A
 * black-hat filter (the image's closing minus the image) over a square of
 * radius r finds exactly that, for lines up to about 2r wide: a dark area
 * wider than the square closes to itself and drops out.
 *
 * The radius is measured from the image. As r grows past half the lines'
 * width, the ink found stops growing (the lines are all in); past that, it
 * grows again only as dark areas begin to fit. On a painted pot and two mugs
 * at 1024 px (4.5 px outlines), ink was 2.3% of the image at r 3, 4.1% at 4,
 * 4.2% at 6 and 4.6% at 12; with the 8 px lines of the thick-junctions
 * fixture it was 4.0% at 6 and 6.5% at 8, 12 and 24. The first radius past
 * which ink grows by under a tenth is where the lines are whole; one step more
 * gives a margin for the thicker parts of a hand-drawn line.
 */

/** The radii tried, smallest first. */
const RADII = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32]
/** Ink this much darker than its closing (0–255 lightness) at the default threshold. */
const DEPTH = 40
/** The lines are all in once the next radius adds less than this share. */
const SETTLED = 1.1
/** Fewer ink pixels than this share of the opaque ones isn't a drawing's lines. */
const MIN_INK = 0.002
/** The radius is searched for on a copy no longer than this. */
const SEARCH_EDGE = 1024

/** How much darker than its sides a line must be, from the ink threshold: 'auto' or null is the default, darker thresholds ask for more. */
export const lineDepth = (threshold: number | 'auto' | null | undefined) => (typeof threshold === 'number' ? Math.min(90, Math.max(12, Math.round(DEPTH + (128 - threshold) * 0.3))) : DEPTH)

/**
 * The image's lines as black on white (alpha kept), ready for the ink tracer
 * at any threshold between, with the radius used; null when it finds no lines
 * (too little ink at every radius, or none settles).
 */
export function lineInk(rgba: ArrayLike<number>, width: number, height: number, threshold?: number | 'auto' | null): { rgba: Uint8ClampedArray; radius: number } | null {
  const n = width * height
  const lum = new Float32Array(n)
  let opaque = 0
  for (let i = 0; i < n; i++) {
    // Transparency counts as paper, so a line at the edge of a cut-out still has a light side.
    if (rgba[i * 4 + 3]! < 128) {
      lum[i] = 255
      continue
    }
    opaque++
    lum[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!
  }
  if (!opaque) return null
  const depth = lineDepth(threshold)
  // The radius is found on a copy at most SEARCH_EDGE px long, shrunk by whole
  // steps: closing a 2048 px image at every radius took seconds, and lines stay
  // at least a pixel wide down to here (a 2 px line at 2048 is 1 px at 1024).
  const f = Math.max(1, Math.ceil(Math.max(width, height) / SEARCH_EDGE))
  const small = f > 1 ? shrink(lum, width, height, f) : { lum, width, height }
  const r = settledRadius(small.lum, small.width, small.height, depth, MIN_INK * (opaque / n))
  if (r === null) return null
  const radius = r * f
  const closed = closing(lum, width, height, radius)
  const deep = new Float32Array(n)
  for (let i = 0; i < n; i++) deep[i] = closed[i]! - lum[i]!
  // Each line cut at half its own depth, as a plain split cuts black on white
  // at half way: cut at `depth`, a black line took its anti-aliased edge too
  // and came out a pixel wider. The depth to halve is the deepest within a
  // pixel, so an edge pixel halves its own line's, not that of a darker line
  // drawn a few pixels away.
  const peak = new Float32Array(n)
  const tmp = new Float32Array(n)
  filter(deep, tmp, width, height, 1, true, true)
  filter(tmp, peak, width, height, 1, true, false)
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const ink = deep[i]! > depth && deep[i]! >= peak[i]! / 2
    const v = ink ? 0 : 255
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v
    out[i * 4 + 3] = ink ? 255 : rgba[i * 4 + 3]!
  }
  return { rgba: out, radius }
}

/** The radius past which the ink found stops growing (one step past, for a margin), or null. `least`: the share of all pixels the ink must reach first. */
function settledRadius(lum: Float32Array, width: number, height: number, depth: number, least: number): number | null {
  const n = lum.length
  const count = (r: number) => {
    const closed = closing(lum, width, height, r)
    let c = 0
    for (let i = 0; i < n; i++) if (closed[i]! - lum[i]! > depth) c++
    return c
  }
  const radii = RADII.filter((r) => r * 8 <= Math.min(width, height))
  let prev = radii.length ? count(radii[0]!) : 0
  for (let k = 1; k < radii.length; k++) {
    const next = count(radii[k]!)
    if (prev >= least * n && next < SETTLED * prev) return radii[k]!
    prev = next
  }
  return null
}

/** `lum` averaged over f × f blocks (a partial block at the edge averages what it has). */
function shrink(lum: Float32Array, width: number, height: number, f: number) {
  const w = Math.ceil(width / f)
  const h = Math.ceil(height / f)
  const sum = new Float32Array(w * h)
  const num = new Uint16Array(w * h)
  for (let y = 0; y < height; y++) {
    const row = ((y / f) | 0) * w
    for (let x = 0; x < width; x++) {
      const j = row + ((x / f) | 0)
      sum[j] += lum[y * width + x]!
      num[j]++
    }
  }
  for (let j = 0; j < sum.length; j++) sum[j] /= num[j]!
  return { lum: sum, width: w, height: h }
}

/** Grayscale closing over a (2r+1)² square: the brightest, then the darkest of that, each separable. Off the image is paper (255), so a line along the edge still has a light side there. */
function closing(lum: Float32Array, width: number, height: number, r: number): Float32Array {
  const a = new Float32Array(lum.length)
  const b = new Float32Array(lum.length)
  filter(lum, a, width, height, r, true, true, 255)
  filter(a, b, width, height, r, true, false, 255)
  filter(b, a, width, height, r, false, true)
  filter(a, b, width, height, r, false, false)
  return b
}

/**
 * The max (or min) over a window of 2r+1 along rows (or columns), in time that
 * doesn't grow with r (van Herk / Gil-Werman): each block of 2r+1 keeps a
 * running max from its start and one from its end, and any window spans at
 * most two blocks. Off the image is `off` when given, else nothing (the window shrinks).
 */
function filter(src: Float32Array, dst: Float32Array, width: number, height: number, r: number, max: boolean, rows: boolean, off?: number) {
  const len = rows ? width : height
  const lines = rows ? height : width
  const step = rows ? 1 : width
  const k = 2 * r + 1
  // Max of x is -min of -x: one loop, with the sign flipped in and out.
  const sign = max ? 1 : -1
  // Padded by r on each side, rounded up to whole blocks.
  const padded = Math.ceil((len + 2 * r) / k) * k
  const line = new Float32Array(padded)
  const g = new Float32Array(padded)
  const h = new Float32Array(padded)
  for (let l = 0; l < lines; l++) {
    const base = rows ? l * width : l
    line.fill(off === undefined ? -Infinity : sign * off)
    for (let i = 0, j = base; i < len; i++, j += step) line[i + r] = sign * src[j]!
    for (let s = 0; s < padded; s += k) {
      let m = (g[s] = line[s]!)
      for (let i = s + 1; i < s + k; i++) {
        const v = line[i]!
        if (v > m) m = v
        g[i] = m
      }
      m = h[s + k - 1] = line[s + k - 1]!
      for (let i = s + k - 2; i >= s; i--) {
        const v = line[i]!
        if (v > m) m = v
        h[i] = m
      }
    }
    // The window for output i is padded [i, i + 2r].
    for (let i = 0, j = base; i < len; i++, j += step) {
      const a = h[i]!
      const b = g[i + k - 1]!
      dst[j] = sign * (a > b ? a : b)
    }
  }
}
