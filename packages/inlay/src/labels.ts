/**
 * Labels (step 1 of inlay.ts): every pixel given a palette color (`labelPalette`), or ink or paper for line
 * art (`labelBinary`, `otsu`); merges you asked for (`mergeLabels`); and whether the image was saved without
 * loss (`lossless`).
 */
import { hexToRgb, oklab, oklabInto, type Rgb } from './palette'
import { closeGaps } from './gaps'
import { hypot3 } from './hypot'
import { rows, spans } from './pause'
import { SOLID } from './subpixel'

/** How much further (px) an edge's blend reaches for each time a drawing was enlarged past its own size (`lossless`). */
const ENLARGED_BLEND = 1.5
/** The share of solid pixels within SOLID of their colour, from which an image counts as saved without loss. */
const LOSSLESS = 0.99

/**
 * Whether an image looks saved without loss: the pixels inside each region
 * (all four neighbours the same colour) are its colour, within SOLID. In the
 * score's drawings saved as PNG, 99.99% are; as JPEG q72, 84–97%. JPEG
 * spreads the blend at an edge over a few pixels and adds noise to it, so
 * its edges are read another way (`edgePoints`, lossy).
 *
 * Decided as on the image before it was enlarged: a smooth enlargement
 * spreads an edge's blend over more pixels (ENLARGED_BLEND each way for each
 * time it was enlarged past the first), and a pixel a pixel in from an edge
 * was part blend. A clean drawing enlarged 2× counted 97.0% solid, and was read
 * as a JPEG; three pixels in, 99.3%. So inside is then the same colour that far.
 */
export function lossless(rgba: ArrayLike<number>, labels: Int32Array, w: number, h: number, colors: string[], scale = 1) {
  const pal = colors.map((c) => (c ? hexToRgb(c) : null))
  const r = 1 + Math.ceil(ENLARGED_BLEND * Math.max(0, scale - 1))
  const same = (i: number, l: number, step: number) => {
    for (let k = 1; k <= r; k++) if (labels[i - k * step] !== l || labels[i + k * step] !== l) return false
    return true
  }
  let inside = 0
  let exact = 0
  for (let y = r; y < h - r; y++)
    for (let x = r; x < w - r; x++) {
      const i = y * w + x
      const l = labels[i]
      const c = pal[l]
      if (!c || !same(i, l, 1) || !same(i, l, w)) continue
      inside++
      if (Math.abs(rgba[i * 4] - c[0]) <= SOLID && Math.abs(rgba[i * 4 + 1] - c[1]) <= SOLID && Math.abs(rgba[i * 4 + 2] - c[2]) <= SOLID) exact++
    }
  return inside > 0 && exact >= LOSSLESS * inside
}

// ---- 1. Labels ----------------------------------------------------------------------

/** The label a color ends up as under `merge`: the chain from `hex` is followed to the last color `index` has, or `label` itself if it has none of them. */
export function mergedInto(hex: string, label: number, merge: Record<string, string>, index: Map<string, number>): number {
  let to = hex
  let at = label
  const seen = new Set<string>()
  while (merge[to] && !seen.has(to)) {
    seen.add(to)
    to = merge[to].toLowerCase()
    const k = index.get(to)
    if (k !== undefined) at = k
  }
  return at
}

/** Relabel merged colours as their targets, following chains, in place. */
export function mergeLabels(labels: Int32Array, colors: string[], merge: Record<string, string>) {
  const index = new Map(colors.map((c, i) => [c, i]))
  // Follow the chain to the last colour this palette still has: with fewer
  // colours a target can be missing, and then its own target (or nothing) wins.
  const remap = colors.map((c, i) => mergedInto(c, i, merge, index))
  if (remap.every((t, i) => t === i)) return
  for (let i = 0; i < labels.length; i++) labels[i] = remap[labels[i]]
}

/**
 * The colour an in-between pixel holds most of, read as an anti-aliased mix
 * of two palette colours (mixed as a renderer mixes them, in sRGB): the
 * pair whose mix comes nearest the pixel, if nearer than any one colour
 * (`solid`). Nearest-colour alone took the pale edge of a grey letter for
 * light blue, the palette's only colour that light. Only for a pixel more
 * than `MIX_FAR` from every colour: a pale blue fill lies on the line from
 * white to the blue ink too, and read as a mix a pale "+" eroded to white.
 */
const MIX_FAR = 0.05

type Pair = { i: number; j: number; a: Rgb; d: Rgb; len: number; span: number }

/** Every pair of palette colours, with what mixOf needs of each. */
function pairsOf(pal: Rgb[], labs: Rgb[]): Pair[] {
  const pairs: Pair[] = []
  for (let i = 0; i < pal.length; i++)
    for (let j = i + 1; j < pal.length; j++) {
      const a = pal[i]
      const d: Rgb = [pal[j][0] - a[0], pal[j][1] - a[1], pal[j][2] - a[2]]
      const len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
      const span = hypot3(labs[i][0] - labs[j][0], labs[i][1] - labs[j][1], labs[i][2] - labs[j][2])
      if (len) pairs.push({ i, j, a, d, len, span })
    }
  return pairs
}

/** Scratch for the mix mixOf is weighing, in OKLab. */
const mixLab: Rgb = [0, 0, 0]

function mixOf(rgb: Rgb, lab: Rgb, pairs: Pair[], labs: Rgb[], solid: number): number | undefined {
  let best: number | undefined
  let bd = solid
  let bspan = Infinity
  for (const { i, j, a, d, len, span } of pairs) {
    const t = Math.min(1, Math.max(0, ((rgb[0] - a[0]) * d[0] + (rgb[1] - a[1]) * d[1] + (rgb[2] - a[2]) * d[2]) / len))
    oklabInto(a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2], mixLab, 0)
    const e = hypot3(mixLab[0] - lab[0], mixLab[1] - lab[1], mixLab[2] - lab[2])
    // Equally good fits: the closer pair. A grey is a mix of black and white,
    // and of red and cyan too, but only the first is likely in an image.
    if (e < bd - 1e-3 || (best !== undefined && e < bd + 1e-3 && span < bspan)) {
      bd = Math.min(bd, e)
      bspan = span
      // Exactly halfway: the endpoint nearer in OKLab, not the later one.
      const di = hypot3(lab[0] - labs[i][0], lab[1] - labs[i][1], lab[2] - labs[i][2])
      const dj = hypot3(lab[0] - labs[j][0], lab[1] - labs[j][1], lab[2] - labs[j][2])
      best = t < 0.5 ? i : t > 0.5 ? j : di <= dj ? i : j
    }
  }
  return best
}

/** Flag, above the label bits (room for 16M palette colors), on a pixel sitting between two of them. */
const UNSURE = 0x1000000
/** And on one of those further than MIX_FAR from every colour (read as a mix), and on a pixel within MIX_FAR of its colour. */
const FAR = 0x2000000
const NEAR = 0x4000000

/**
 * How far round a blend (px, at 1×) the colours it may be a mix of are looked for (`localMixes`), and how much
 * further for each time the drawing was enlarged past its own size (the enlargement spreads an edge's blend).
 */
const MIX_REACH = 2
const MIX_REACH_GROWN = 1.5
/** A blend `localMixes` reads lies on an edge: its colour differs by this much (OKLab) from a pixel `scale` px from it. Soft shading changes far less. */
const MIX_EDGE = 0.2
/** And the mix comes this many times nearer it than its nearest colour does: a colour of its own off the palette keeps what `mixOf` read. */
const MIX_FIT = 0.5
/** Up to this much of the colour seen beside it, a blend is the other colour's (a thin mark's ink), not half: see `localMixes`. */
const MIX_INK = 0.6

/**
 * A blend at an edge is a mix of a colour seen beside it: one end of its pair is the colour of a pixel within
 * MIX_REACH that is plainly that colour (`state` 1), the other any of the palette's. `mixOf` weighs every pair, and
 * any pair of a palette of many colours mixes to nearly anything: a dark-brown brow's edge on peach skin, blurred by
 * the enlargement, came as near a mix of a green and a rust as of the brow's ink and the skin, and came out green
 * (the pumpkin poster's wagon riders and cider-stand man at 2×). With the skin it lies by fixed, only the brow's
 * inks fit. Only a blend `mixOf` read (between two colours, further than MIX_FAR from each), on an edge (MIX_EDGE),
 * that the pair explains (MIX_FIT); one labeled either end of the pair keeps it. It takes the end it holds more of,
 * where the other end is a colour seen there too (an edge between two fills); where it isn't (a mark too thin to
 * have a plain pixel of its own: an eye, a brow), the mark's ink up to MIX_INK of the colour round it, so a mark
 * blurred to half its ink keeps its size.
 */
function* localMixes(rgba: ArrayLike<number>, w: number, h: number, pal: Rgb[], labs: Rgb[], labels: Int32Array, state: Uint8Array, scale: number) {
  const r = MIX_REACH + Math.ceil(MIX_REACH_GROWN * Math.max(0, scale - 1))
  const step = Math.max(1, Math.round(scale))
  const lab: Rgb = [0, 0, 0]
  const other: Rgb = [0, 0, 0]
  const seen: number[] = []
  const d = (p: Rgb, q: Rgb) => hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  const out = labels.slice()
  // What a colour with these colours seen round it becomes (-1: stays): an edge repeats both, so most pixels are one lookup.
  const decided = new Map<string, number>()
  yield* rows(0, h, (y) => {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (state[i] !== 2) continue
      seen.length = 0
      for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++)
        for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) {
          const j = yy * w + xx
          if (state[j] === 1 && !seen.includes(labels[j])) seen.push(labels[j])
        }
      if (!seen.length) continue
      const rgb: Rgb = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]
      oklabInto(rgb[0], rgb[1], rgb[2], lab, 0)
      let edge = 0
      for (let dy = -step; dy <= step; dy += step)
        for (let dx = -step; dx <= step; dx += step) {
          const j = (y + dy) * w + x + dx
          // A transparent neighbour's colour is whatever the file left there, not an edge.
          if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || rgba[j * 4 + 3] < 128) continue
          oklabInto(rgba[j * 4], rgba[j * 4 + 1], rgba[j * 4 + 2], other, 0)
          edge = Math.max(edge, d(other, lab))
        }
      if (edge < MIX_EDGE) continue
      seen.sort((p, q) => p - q)
      const key = `${(rgb[0] << 16) | (rgb[1] << 8) | rgb[2]}:${seen.join(',')}`
      const known = decided.get(key)
      if (known !== undefined) {
        if (known >= 0) out[i] = known
        continue
      }
      decided.set(key, -1)
      // The best pair: `a` any colour, `b` one seen here, mixed `t` of the way from `a` to `b`.
      let bd = Infinity
      let pa = -1
      let pb = -1
      let pt = 0
      for (const b of seen) {
        const B = pal[b]
        for (let a = 0; a < pal.length; a++) {
          if (a === b) continue
          const A = pal[a]
          const d0 = B[0] - A[0]
          const d1 = B[1] - A[1]
          const d2 = B[2] - A[2]
          const len = d0 * d0 + d1 * d1 + d2 * d2
          if (!len) continue
          const t = Math.min(1, Math.max(0, ((rgb[0] - A[0]) * d0 + (rgb[1] - A[1]) * d1 + (rgb[2] - A[2]) * d2) / len))
          oklabInto(A[0] + t * d0, A[1] + t * d1, A[2] + t * d2, mixLab, 0)
          const e = d(mixLab, lab)
          if (e < bd) (bd = e), (pa = a), (pb = b), (pt = t)
        }
      }
      if (pa < 0 || labels[i] === pa || labels[i] === pb) continue
      let near = Infinity
      for (const p of labs) near = Math.min(near, d(lab, p))
      if (bd > MIX_FIT * near) continue
      out[i] = pt <= (seen.includes(pa) ? 0.5 : MIX_INK) ? pa : pb
      decided.set(key, out[i])
    }
  })
  labels.set(out)
}

export function* labelPalette(rgba: ArrayLike<number>, w: number, h: number, palette: string[], flat: boolean, { local = false, scale = 1 }: { local?: boolean; scale?: number } = {}) {
  const pal = palette.map(hexToRgb)
  const labs = pal.map(oklab)
  const pairs = flat ? pairsOf(pal, labs) : null
  const n = w * h
  const labels = new Int32Array(n)
  // Pixels sitting between two palette colours (anti-aliasing, JPEG ringing):
  // decided afterwards from their neighbours.
  const unsure = new Uint8Array(n)
  const cache = new Map<number, number>()
  // With `local`: 1 a pixel within MIX_FAR of its colour and nearer it than any other (a colour seen there), 2 a blend
  // read as a mix (`localMixes`), 0 the rest.
  const state = new Uint8Array(local ? n : 0)
  const transparent = pal.length
  const pixelLab: Rgb = [0, 0, 0]
  yield* spans(n, (from, to) => {
    // Neighbouring pixels are often the same colour: the last answer, before the cache.
    let lastKey = -1
    let lastHit = 0
    for (let i = from; i < to; i++) {
      const r = rgba[i * 4]
      const g = rgba[i * 4 + 1]
      const b = rgba[i * 4 + 2]
      if (rgba[i * 4 + 3] < 128) {
        labels[i] = transparent
        continue
      }
      const key = (r << 16) | (g << 8) | b
      let hit = key === lastKey ? lastHit : cache.get(key)
      if (hit === undefined) {
        oklabInto(r, g, b, pixelLab, 0)
        let best = 0
        let d1 = Infinity
        let d2 = Infinity
        for (let k = 0; k < labs.length; k++) {
          const p = labs[k]
          const d = hypot3(pixelLab[0] - p[0], pixelLab[1] - p[1], pixelLab[2] - p[2])
          if (d < d1) {
            d2 = d1
            d1 = d
            best = k
          } else if (d < d2) d2 = d
        }
        // Clearly nearer one colour than any other: sure. Otherwise between two.
        const between = d2 < Infinity && d1 > 0.4 * d2
        if (between && pairs && d1 > MIX_FAR) best = mixOf([r, g, b], pixelLab, pairs, labs, d1) ?? best
        hit = best | (between ? UNSURE : 0) | (between && d1 > MIX_FAR ? FAR : 0) | (d1 <= MIX_FAR ? NEAR : 0)
        cache.set(key, hit)
      }
      lastKey = key
      lastHit = hit
      labels[i] = hit & (UNSURE - 1)
      unsure[i] = hit & UNSURE ? 1 : 0
      if (local) state[i] = hit & FAR ? 2 : hit & NEAR && !(hit & UNSURE) ? 1 : 0
    }
  })
  if (local && pairs) yield* localMixes(rgba, w, h, pal, labs, labels, state, scale)
  // An unsure pixel takes the neighbouring label whose colour is nearest its own.
  const fixed = labels.slice()
  yield* rows(0, h, (y) => {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!unsure[i]) continue
      const lab = oklab([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]])
      let best = -1
      let bd = Infinity
      let kinds = 0
      let seen = -1
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (unsure[j]) continue
          const l = labels[j]
          if (l === transparent) continue
          if (l !== seen) (seen = l), kinds++
          if (l === best) continue
          const p = labs[l]
          const d = hypot3(lab[0] - p[0], lab[1] - p[1], lab[2] - p[2])
          if (d < bd) {
            bd = d
            best = l
          }
        }
      // Next to one colour only, it isn't an edge between two: it's a stroke
      // too thin to have sure pixels of its own (a 1.5 px grey letter on
      // white), and taking the paper's colour erased the text.
      if (flat && kinds === 1 && best !== labels[i]) continue
      if (best >= 0) fixed[i] = best
    }
  })
  const colors = [...palette.map((c) => c.toLowerCase()), '']
  const drawn = [...palette.map(() => true), false]
  return { labels: fixed, colors, drawn }
}

/** Line art's ink is label 0: close its gaps (gaps.ts), the joins becoming ink. Whether anything was joined. */
export function closeInkGaps(labels: Int32Array, w: number, h: number, scale?: number): boolean {
  const ink = new Uint8Array(w * h)
  for (let i = 0; i < ink.length; i++) ink[i] = labels[i] === 0 ? 1 : 0
  if (!closeGaps(ink, w, h, { scale })) return false
  for (let i = 0; i < ink.length; i++) if (ink[i]) labels[i] = 0
  return true
}

export function labelBinary(rgba: ArrayLike<number>, w: number, h: number, threshold: number | 'auto' | null) {
  const n = w * h
  const lum = new Uint8Array(n)
  const alpha = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    lum[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2])
    alpha[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0
  }
  const labels = new Int32Array(n)
  if (threshold !== null) {
    // A fixed 128 assumes black ink: a mid-blue line (luminance 122, JPEG
    // noise either side of it) came out in pieces. The image's own split
    // falls between the ink and the paper whatever their colours.
    const t = threshold === 'auto' ? autoThreshold(lum, alpha) : threshold
    for (let i = 0; i < n; i++) labels[i] = alpha[i] && lum[i] < t ? 0 : 1
  } else {
    // Ink is clearly darker than its surroundings (a window a sixteenth of the
    // image across) and on the dark side of the image's overall split, so
    // a smudge on blank paper doesn't count.
    const global = otsu(lum, alpha)
    const mean = boxMean(lum, w, h, Math.max(7, Math.round(Math.min(w, h) / 32)))
    for (let i = 0; i < n; i++) labels[i] = alpha[i] && lum[i] < mean[i] - 12 && lum[i] < global + 32 ? 0 : 1
  }
  return { labels, colors: ['#000000', ''], drawn: [true, false] }
}

/** Mean of a (2r+1)² window around each pixel, clipped at the edges, via an integral image. */
function boxMean(v: Uint8Array, w: number, h: number, r: number) {
  const W = w + 1
  const sum = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += v[y * w + x]
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w, x + r + 1)
      out[y * w + x] = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0))
    }
  }
  return out
}

/** Below this gap between the two sides' mean luminance, Otsu has split one population. */
const MIN_INK_CONTRAST = 40

/**
 * Otsu's split, unless it falls inside a single population: a blank page
 * photographed with some noise splits down its own middle, and half of it
 * would trace as ink. Then the fixed 128 it replaced.
 */
function autoThreshold(lum: Uint8Array, alpha: Uint8Array) {
  const t = otsu(lum, alpha)
  let dark = 0
  let darkSum = 0
  let light = 0
  let lightSum = 0
  for (let i = 0; i < lum.length; i++) {
    if (!alpha[i]) continue
    if (lum[i] < t) {
      dark++
      darkSum += lum[i]
    } else {
      light++
      lightSum += lum[i]
    }
  }
  return dark && light && lightSum / light - darkSum / dark >= MIN_INK_CONTRAST ? t : 128
}

/** Otsu's threshold over opaque pixels: the split that best separates two populations. */
export function otsu(lum: Uint8Array, alpha: Uint8Array) {
  const hist = new Array<number>(256).fill(0)
  let total = 0
  for (let i = 0; i < lum.length; i++)
    if (alpha[i]) {
      hist[lum[i]]++
      total++
    }
  let sum = 0
  for (let v = 0; v < 256; v++) sum += v * hist[v]
  let sumB = 0
  let wB = 0
  let best = 128
  let bestVar = -1
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > bestVar) {
      bestVar = between
      best = t + 1
    }
  }
  return best
}
