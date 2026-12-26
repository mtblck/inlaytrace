/**
 * Edge-preserving smoothing for painted art, before its palette is picked.
 *
 * A painted poster's skin shadow is a soft ramp with brush and JPEG noise on
 * it. Labelled pixel by pixel, the noise flips each pixel between the two
 * nearest palette colours, and the shadow traces as ragged patches. A
 * bilateral filter averages each pixel with neighbours of a similar colour
 * only, so the noise inside a shadow evens out and the edges between colours
 * (an arm against the dark coat, a line on a face) stay where they are.
 *
 * On a painted film poster traced at 2× in Illustration, this turned the
 * blotchy arm and neck shadows into whole shapes, kept the face lines, and cut
 * the file from 3.3 MB to 2.1 MB; the filter took 4 s of the trace. Stronger
 * (radius 6, three passes at sigma 25) began to wash out lines in the hair.
 */
import { hypot2 } from './hypot'
import { finish, rows, spans, type Pauses } from './pause'

/** Neighbourhood radius, px. */
const RADIUS = 4
/** Spatial falloff (Gaussian sigma, px). */
const SIGMA_SPACE = 3
/** Colour falloff (Gaussian sigma, RGB distance), unless a gentler one is asked for. */
export const SIGMA_COLOR = 30
const PASSES = 3

/**
 * A smoothed copy of `rgba` (`width` × `height`, RGBA). Transparent pixels, and
 * any marked in `keep` (one entry per pixel, non-zero to keep), are left as
 * they are and never averaged into their neighbours. `strength` is how far
 * apart (RGB distance) two colours may be and still be averaged, 30 unless
 * given: lower keeps paler edges, and evens out less.
 */
export function smoothShading(rgba: ArrayLike<number>, width: number, height: number, keep?: ArrayLike<number>, strength = SIGMA_COLOR): Uint8ClampedArray {
  return finish(smoothSteps(rgba, width, height, keep, strength))
}

/** `smoothShading` as steps, pausing after every row (see pause.ts). */
export function* smoothSteps(rgba: ArrayLike<number>, width: number, height: number, keep?: ArrayLike<number>, strength = SIGMA_COLOR, scale = 1): Pauses<Uint8ClampedArray> {
  // Thin lines found first, on the image as given: a faint vein is a minority in every window it crosses, and averaged away.
  // Not in an image enlarged more than RIDGE_SCALE times (the app's small images, blurred as they are enlarged): at 4× the
  // test kept a few more card features but took 15% longer and drew 20% more paths, and at 8× it found the blur's shapes.
  const cls = scale <= RIDGE_SCALE ? yield* ridgeSteps(rgba, width, height, scale, RIDGE_MOST * strength) : new Uint8Array(width * height)
  const dxs: number[] = []
  const dys: number[] = []
  const ws: number[] = []
  for (let dy = -RADIUS; dy <= RADIUS; dy++)
    for (let dx = -RADIUS; dx <= RADIUS; dx++)
      if (dx * dx + dy * dy <= RADIUS * RADIUS) {
        dxs.push(dx)
        dys.push(dy)
        ws.push(Math.exp(-(dx * dx + dy * dy) / (2 * SIGMA_SPACE ** 2)))
      }
  const offsets = Int32Array.from(dxs, (dx, k) => dys[k] * width + dx)
  // Rounded to 32 bits (as they were first stored), and held as 64: the sums are in 64, and converting every tap costs.
  const spatial = Float64Array.from(ws, Math.fround)
  // Indexed by squared RGB distance.
  const near = new Float64Array(3 * 255 * 255 + 1)
  for (let d2 = 0; d2 < near.length; d2++) near[d2] = Math.fround(Math.exp(-d2 / (2 * strength ** 2)))
  let src = Uint8ClampedArray.from(rgba)
  // Kept pixels are made transparent while smoothing, so they are skipped, then put back.
  const kept: number[] = []
  if (keep)
    for (let p = 0; p < width * height; p++)
      if (keep[p] && src[p * 4 + 3] >= 128) {
        kept.push(p, src[p * 4 + 3])
        src[p * 4 + 3] = 0
      }
  let opaque = true
  for (let i = 3; i < src.length && opaque; i += 4) opaque = src[i] >= 128
  for (let pass = 0; pass < PASSES; pass++) {
    const out = new Uint8ClampedArray(src)
    const flat = flatWindows(src, width, height)
    // Row by row in a plain function, pausing between: a long loop in a generator runs slower (see pause.ts).
    for (let y = 0; y < height; y++) {
      smoothRow(src, out, y, width, height, dxs, dys, offsets, spatial, near, cls, flat, opaque)
      yield
    }
    src = out
  }
  for (let k = 0; k < kept.length; k += 2) src[kept[k] * 4 + 3] = kept[k + 1]
  return src
}

/** 1 for each pixel whose whole neighborhood (the square of RADIUS round it, inside the image) is one color. */
function flatWindows(src: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const n = width * height
  const px = new Uint32Array(src.buffer, src.byteOffset, n)
  // The square is flat when each of its rows is and their middles are alike: runs along the rows, then down the columns.
  const across = new Uint8Array(n)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let a = 0; a < width; ) {
      let b = a + 1
      while (b < width && px[row + b] === px[row + a]) b++
      const from = a === 0 ? 0 : a + RADIUS
      const to = b === width ? width : b - RADIUS
      for (let x = from; x < to; x++) across[row + x] = 1
      a = b
    }
  }
  const out = new Uint8Array(n)
  const run = new Int32Array(width)
  for (let y = 0; y < height; y++)
    for (let x = 0, i = y * width; x < width; x++, i++) {
      run[x] = !across[i] ? 0 : y > 0 && run[x] && px[i] === px[i - width] ? run[x] + 1 : 1
      // `run` rows down to here are flat and alike: the pixel RADIUS up has its whole square, or what is inside the image.
      const need = Math.min(2 * RADIUS + 1, y + 1)
      if (run[x] >= need && y >= RADIUS) out[i - RADIUS * width] = 1
      if (y === height - 1) for (let up = 0; up < RADIUS && up <= y; up++) if (run[x] >= Math.min(up + RADIUS, y) + 1) out[i - up * width] = 1
    }
  return out
}

/** One row of a pass of `smoothShading`: from `src` into `out`. */
function smoothRow(src: Uint8ClampedArray, out: Uint8ClampedArray, y: number, width: number, height: number, dxs: number[], dys: number[], offsets: Int32Array, spatial: Float64Array, near: Float64Array, cls: Uint8Array, flat: Uint8Array, opaque: boolean) {
  const n = spatial.length
  // Whole pixels, for the common case below: one read each, not three (red is the low byte, as in every browser's canvas).
  const px = new Int32Array(src.buffer, src.byteOffset, src.length >> 2)
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    // Averaged with its own color only, a pixel stays as it is.
    if (flat[i >> 2] || src[i + 3] < 128) continue
    const r = src[i]
    const g = src[i + 1]
    const b = src[i + 2]
    // Away from the border every tap is inside the image.
    const inside = x >= RADIUS && y >= RADIUS && x < width - RADIUS && y < height - RADIUS
    // Near a thin line, a line pixel is averaged with line pixels only, and any other with any other.
    const c = cls[i >> 2]!
    let sr = 0
    let sg = 0
    let sb = 0
    let sw = 0
    // Most pixels: the whole window inside, opaque and away from any thin line. The same sums, with nothing to test.
    if (inside && opaque && !c) {
      const p = i >> 2
      // Whole-number sums, said so (`| 0`, `imul`): the engine then checks none of them for overflow, a tenth of the time.
      for (let k = 0; k < n; k++) {
        const v = px[p + offsets[k]]
        const jr = v & 255
        const jg = (v >> 8) & 255
        const jb = (v >> 16) & 255
        const dr = (jr - r) | 0
        const dg = (jg - g) | 0
        const db = (jb - b) | 0
        const w = spatial[k] * near[(Math.imul(dr, dr) + Math.imul(dg, dg) + Math.imul(db, db)) | 0]
        sr += w * jr
        sg += w * jg
        sb += w * jb
        sw += w
      }
      out[i] = sr / sw
      out[i + 1] = sg / sw
      out[i + 2] = sb / sw
      continue
    }
    for (let k = 0; k < n; k++) {
      if (!inside) {
        const nx = x + dxs[k]
        const ny = y + dys[k]
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      }
      const j = i + offsets[k] * 4
      if (src[j + 3] < 128) continue
      if (c && cls[j >> 2]! >> 1 !== c >> 1) continue
      const dr = src[j] - r
      const dg = src[j + 1] - g
      const db = src[j + 2] - b
      const w = spatial[k] * near[dr * dr + dg * dg + db * db]
      sr += w * src[j]
      sg += w * src[j + 1]
      sb += w * src[j + 2]
      sw += w
    }
    out[i] = sr / sw
    out[i + 1] = sg / sw
    out[i + 2] = sb / sw
  }
}

/** A line pixel is this much darker than its closing (0–255 lightness) at least. */
const LINE_DEPTH = 6
/** And darkened by this many times that depth, */
const LINE_GAIN = 2
/**
 * until it is this far below its sides, and no further: a line already well apart from them (brows on skin, a dark
 * blue outline on blue) keeps its colour. Darkened by a flat 30 whatever its depth, a navy outline went black
 * wherever it was thin, and stayed navy where it was broad. (Keeping a line's middle a little darker than its soft
 * edge, a quarter level per level of depth, was tried: the navy went black again.)
 */
const LINE_MAX = 30
/** A line is kept only when it spans this many times the radius (bounding-box diagonal): texture is short. */
const LINE_SPAN = 4
/** And a line is this many times deeper than the light specks around it are high. */
const GRAIN = 1.25

/**
 * Painted outlines made plain, before the palette is picked. A painter's line
 * between two near-equal colours (a mouth on a shadowed face, dark trousers
 * against a dark background) is only a few levels darker than either side, so
 * it labels as one of them and is lost. A black-hat filter (the image's
 * closing minus the image, over `radius` px) finds lines up to about twice
 * that wide that are darker than both sides; each is darkened by twice its
 * depth, to LINE_MAX below its sides at most, colour kept, so it labels apart from both sides.
 * Only lines that run a while are kept: brick, foliage and brush texture are
 * dark too, but short. And only lines deeper than the grain around them: a
 * print's stipple is dark specks and light ones alike (see GRAIN). When `lines` (one entry per pixel) is given, each
 * pixel darkened is marked in it with 1, for `smoothShading`'s `keep` and
 * the tracer's `lines`, which leave them be.
 *
 * On a painted film poster at 2× (radius 3), with smoothing, this brought back
 * the mouth, eyes, brows and jaw lines Illustration lost, and the outline
 * parting dark trousers from a dark background, for twice the paths (2.1 to
 * 3.6 MB). The trousers merged with the background until the lines were marked:
 * the outline was found, but smoothing blurred it back into its sides, and,
 * left unsmoothed, it labelled as the near-black of the trousers, close
 * enough to the dark grey on either side to be folded in as a sliver.
 */
export function boostLines(rgba: ArrayLike<number>, width: number, height: number, radius = 2, lines?: Uint8Array): Uint8ClampedArray {
  const r = radius
  const n = width * height
  const out = Uint8ClampedArray.from(rgba)
  const lum = new Float32Array(n)
  for (let i = 0; i < n; i++) lum[i] = 0.299 * out[i * 4] + 0.587 * out[i * 4 + 1] + 0.114 * out[i * 4 + 2]
  // Closing: the brightest over a square, then the darkest over it, each separable.
  const sweep = (src: Float32Array, max: boolean, radius = r) => {
    const across = new Float32Array(n)
    const down = new Float32Array(n)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let v = src[y * width + x]
        for (let k = Math.max(0, x - radius); k <= Math.min(width - 1, x + radius); k++) v = max ? Math.max(v, src[y * width + k]) : Math.min(v, src[y * width + k])
        across[y * width + x] = v
      }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let v = across[y * width + x]
        for (let k = Math.max(0, y - radius); k <= Math.min(height - 1, y + radius); k++) v = max ? Math.max(v, across[k * width + x]) : Math.min(v, across[k * width + x])
        down[y * width + x] = v
      }
    return down
  }
  const closed = sweep(sweep(lum, true), false)
  const depth = new Float32Array(n)
  // Grain is dark specks and light ones alike; a line is only dark. So a line
  // is also deeper than the light specks around it are high (the image minus
  // its opening, at its most within the radius): a print's stipple on skin
  // was darkened into freckles, and a tenth of a poster marked as lines.
  // Specks are small, so the opening is over half the radius: the paint
  // between two lines drawn close together (hatching, a double outline) is a
  // light strip too, and wider than a speck.
  const speck = Math.ceil(radius / 2)
  const opened = sweep(sweep(lum, false, speck), true, speck)
  const rise = new Float32Array(n)
  for (let i = 0; i < n; i++) rise[i] = lum[i] - opened[i]
  const grain = sweep(rise, true)
  for (let i = 0; i < n; i++) if (out[i * 4 + 3] >= 128 && closed[i] - lum[i] > Math.max(LINE_DEPTH, GRAIN * grain[i])) depth[i] = closed[i] - lum[i]
  // Each 8-connected line, kept when its extent is long enough.
  const seen = new Uint8Array(n)
  const stack: number[] = []
  const piece: number[] = []
  const span = LINE_SPAN * radius
  for (let s = 0; s < n; s++) {
    if (!depth[s] || seen[s]) continue
    seen[s] = 1
    stack.push(s)
    piece.length = 0
    let x0 = width
    let x1 = 0
    let y0 = height
    let y1 = 0
    while (stack.length) {
      const i = stack.pop()!
      piece.push(i)
      const x = i % width
      const y = (i - x) / width
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const j = ny * width + nx
          if (depth[j] && !seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        }
    }
    if (hypot2(x1 - x0, y1 - y0) < span) continue
    for (const i of piece) {
      const target = Math.max(0, lum[i] - Math.max(0, Math.min(LINE_GAIN * depth[i], LINE_MAX - depth[i])))
      const f = lum[i] > 0 ? target / lum[i] : 0
      out[i * 4] *= f
      out[i * 4 + 1] *= f
      out[i * 4 + 2] *= f
      if (lines) lines[i] = 1
    }
  }
  return out
}

/** A thin line is this many levels (0–255 lightness) darker or lighter than both its sides at least, */
const RIDGE_MIN = 8
/**
 * and by half of how far apart the lightest and darkest pixels within RIDGE_ROOM px of it are: a JPEG's ringing
 * beside a strong edge is a faint line along it, but a small part of the edge's step.
 */
const RIDGE_SHARE = 0.5
const RIDGE_ROOM = 3
/** Its sides are looked for RIDGE_NEAR to RIDGE_FAR px out, across it: lines up to about two pixels wide. */
const RIDGE_NEAR = 2
const RIDGE_FAR = 3
/** And it runs this many px (bounding-box diagonal) at least: a JPEG's specks are short. */
const RIDGE_SPAN = 6
/** A line that stands out by more than this many times the smoothing's strength is left to the filter, which keeps it anyway. */
const RIDGE_MOST = 2
/** Thin lines are looked for in an image enlarged this many times at most (`scale`): Fine detail's 2×, as `GROWN_MOST`. */
const RIDGE_SCALE = 2

/**
 * Thin lines in `rgba`, for `smoothSteps` to leave intact: 2 for each pixel of
 * a line up to about two pixels wide (each grown `scale` times) that is darker
 * or lighter than both its sides by RIDGE_MIN to `most` levels of lightness,
 * and by RIDGE_SHARE of everything round it, in a line that runs RIDGE_SPAN px
 * or more; 1 for every other pixel within RADIUS of one; 0 for the rest.
 */
export function ridges(rgba: ArrayLike<number>, width: number, height: number, scale = 1, most = 255): Uint8Array {
  return finish(ridgeSteps(rgba, width, height, scale, most))
}

/** `ridges` as steps, pausing after every row (see pause.ts). */
function* ridgeSteps(rgba: ArrayLike<number>, width: number, height: number, scale: number, most: number): Pauses<Uint8Array> {
  const n = width * height
  const lum = new Float32Array(n)
  yield* spans(n, (from, to) => {
    for (let i = from; i < to; i++) lum[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!
  })
  const reach = { near: Math.round(RIDGE_NEAR * scale), far: Math.round(RIDGE_FAR * scale), room: Math.round(RIDGE_ROOM * scale), most }
  const edge = Math.max(reach.far, reach.room)
  const line = new Uint8Array(n)
  yield* rows(edge, height - edge, (y) => ridgeRow(rgba, lum, line, y, width, edge, reach))
  return linesThatRun(line, width, height, RIDGE_SPAN * scale)
}

/** Row `y` of `ridges`' test, before the length test: 1 in `line` for each pixel that stands out from both its sides. */
function ridgeRow(rgba: ArrayLike<number>, lum: Float32Array, line: Uint8Array, y: number, width: number, edge: number, reach: { near: number; far: number; room: number; most: number }) {
  const { near, far, room, most } = reach
  // Across the line: along x, y and both diagonals.
  const steps = [1, width, width + 1, width - 1]
  for (let x = edge; x < width - edge; x++) {
    const p = y * width + x
    if (rgba[p * 4 + 3]! < 128) continue
    const v = lum[p]!
    let best = 0
    for (let d = 0; d < 4; d++) {
      const step = steps[d]!
      // Each side's lightest and darkest, NEAR to FAR px out.
      let aHi = -1
      let aLo = 256
      let bHi = -1
      let bLo = 256
      for (let s = near; s <= far; s++) {
        const a = lum[p + s * step]!
        if (a > aHi) aHi = a
        if (a < aLo) aLo = a
      }
      // Too like one side to stand out from both: most pixels, most ways across.
      if (aHi - v < RIDGE_MIN && v - aLo < RIDGE_MIN) continue
      for (let s = near; s <= far; s++) {
        const b = lum[p - s * step]!
        if (b > bHi) bHi = b
        if (b < bLo) bLo = b
      }
      best = Math.max(best, Math.min(aHi, bHi) - v, v - Math.max(aLo, bLo))
    }
    if (best < RIDGE_MIN || best > most) continue
    let hi = v
    let lo = v
    for (let dy = -room; dy <= room; dy++)
      for (let k = p + dy * width - room, end = k + 2 * room; k <= end; k++) {
        const u = lum[k]!
        if (u > hi) hi = u
        if (u < lo) lo = u
      }
    if (best >= RIDGE_SHARE * (hi - lo)) line[p] = 1
  }
}

/** `ridges`' answer from the pixels that stand out: each 8-connected piece kept if its extent is `span` px or more, and its surroundings marked. */
function linesThatRun(line: Uint8Array, width: number, height: number, span: number): Uint8Array {
  const out = new Uint8Array(width * height)
  const seen = new Uint8Array(width * height)
  const stack: number[] = []
  const piece: number[] = []
  for (let s = 0; s < line.length; s++) {
    if (!line[s] || seen[s]) continue
    seen[s] = 1
    stack.push(s)
    piece.length = 0
    let x0 = width
    let x1 = 0
    let y0 = height
    let y1 = 0
    while (stack.length) {
      const i = stack.pop()!
      piece.push(i)
      const x = i % width
      const y = (i - x) / width
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const j = ny * width + nx
          if (line[j] && !seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        }
    }
    if (hypot2(x1 - x0, y1 - y0) < span) continue
    for (const i of piece) {
      const x = i % width
      const y = (i - x) / width
      for (let ny = Math.max(0, y - RADIUS); ny <= Math.min(height - 1, y + RADIUS); ny++)
        for (let nx = Math.max(0, x - RADIUS); nx <= Math.min(width - 1, x + RADIUS); nx++) out[ny * width + nx] ||= 1
    }
    for (const i of piece) out[i] = 2
  }
  return out
}
