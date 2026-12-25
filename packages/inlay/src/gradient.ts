/**
 * Gradient fills for softly shaded regions.
 *
 * A palette splits a smooth shade into bands of flat tints, each traced as
 * its own shape. Here the bands are found again and put back together: two
 * neighbouring regions whose boundary is soft (the image barely changes
 * across it, though their colours differ) are one shaded region, and if a
 * linear or radial gradient explains its colours much better than one flat
 * colour, and no worse than the bands did, it becomes one shape with that
 * gradient.
 *
 * The fits are closed-form least squares in sRGB, which is what SVG
 * interpolates in:
 *  - linear: each channel as a plane in x and y; the planes' dominant
 *    direction is the gradient's axis.
 *  - radial: the colour's main component as a + bx + cy + d(x² + y²), whose
 *    vertex is the centre, refined as a + k·r by Gauss–Newton.
 * Along the axis (or the radius), each channel is then piecewise linear
 * between a few stops, as few as fit, placed where the colour turns.
 */
import { hypot2, hypot3 } from './hypot'
import { hexToRgb, oklab, toHex, type Rgb } from './palette'
import { findRoot } from './bulk'
import { finish, rows, spans, type Pauses } from './pause'

export type GradientStop = { offset: number; color: string }
/** Coordinates in the trace's pixels (gradientUnits="userSpaceOnUse"). */
export type Gradient =
  | { type: 'linear'; x1: number; y1: number; x2: number; y2: number; stops: GradientStop[]; transform?: GradientTransform }
  | { type: 'radial'; cx: number; cy: number; r: number; stops: GradientStop[]; transform?: GradientTransform }
/**
 * SVG's `gradientTransform="matrix(a b c d e f)"`: from the gradient's own space to the trace's pixels.
 * The tracer sets it on an oval radial gradient (a shadow under something), which is a circle of
 * radius `r` about (`cx`, `cy`) squashed across its long axis.
 */
export type GradientTransform = [number, number, number, number, number, number]

/** A boundary is soft when the image changes by less than this share of its two colours' difference across it. */
const SOFT = 0.4
/**
 * …and by less than this (RGB levels), however far apart the colors: a ramp's neighboring bands are close, so its
 * steps are small. A green stem ending on a tan shelf, 130 apart, was allowed a step of 52, which a JPEG's blur across
 * the stem's 6 px end stays under: the two were fitted as one shade and the stem faded to brown.
 */
const SOFT_MOST = 24
/** …or by less than this (RGB levels), however alike the colours: JPEG noise alone moves a pixel about this much. */
const SOFT_NOISE = 10
/** Pixels either side of a crack whose step is measured: three pixels apart, so anti-aliasing counts as a hard edge. */
const SPAN = 1
/** …or when this share of its cracks are soft one by one: tried in turn, the widest groups first (see `shadings`). Past 1, the mean alone. */
const SHARES = [0.3, 0.6, 2]
/** A region is flat, not a band of a shade, when fewer than `OFF_SHARE` of its pixels are more than `OFF` (RGB levels) from its color. Measured: flat 0.01 to 0.03, bands 0.47 and up. */
const OFF = 12
const OFF_SHARE = 0.2
/** Most times a group is fitted again without the bands its gradient drew worse than their own colour. */
const LEFT_OUT = 4
/** …and the most of the group's pixels those bands may be, in all. */
const LEFT_SHARE = 0.2
/** A soft boundary needs at least this many cracks, so a few pixels touching don't join two regions. */
const SOFT_MIN = 6
/** Smallest shaded region (pixels) worth a gradient. */
const MIN_AREA = 64
/** One flat colour must be at least this far off (RMS, RGB levels) for a gradient to be worth it. */
const FLAT_MIN = 6
/** The gradient must at least halve the flat colour's error… */
const GAIN = 0.5
/** …and come within this of the bands' own error. */
const BANDS_SLACK = 1.1
/**
 * …and stay this close to the image (RMS, RGB levels). Soft shading fits to
 * within noise; a fit this far off is smearing distinct shapes together (a
 * face and the hair beside it on a painted poster, whose palette is far off
 * both, so the bands' error is no guide).
 */
const MAX_RMS = 20
/** A band with at least this many sampled pixels must be drawn no worse by the gradient than by its own colour. */
const BAND_MIN = 16
/** A radial fit replaces the linear one only when this much closer. */
const RADIAL_GAIN = 0.8
/** An oval fit replaces the round one only when this much closer… */
const OVAL_GAIN = 0.8
/** …and its short axis is at most this share of its long one, and at least that (longer is a linear shade from a line). */
const OVAL_MIN = 0.87
const OVAL_MAX = 0.12
/** …and its long radius at most this many times the pixels' RMS distance from their middle (a filled oval's is about 2). */
const OVAL_REACH = 3
/** A group of this many sampled pixels is first fitted on one in `PROBE` of them, and dropped if that is this far past the limits. */
const PROBE_MIN = 1200
const PROBE = 4
const PROBE_SLACK = 1.3
/** Pixels an oval is searched for on, at most. */
const OVAL_SAMPLE = 800
/** Pixels a shade is fitted on, at most. */
const SAMPLE = 4000
/** Weight of the tie between neighbouring stops: next to nothing beside a pixel's weight of 1. */
const TIE = 1e-3
/** The search for a stop's place: pixels binned this finely along the gradient… */
const BINS = 64
/** …stops moved by steps down to this, never closer together than `STOP_GAP`… */
const STOP_STEP = 0.01
const STOP_GAP = 0.2
/** …and kept only if the binned error (sum of squares) falls below this share of the even stops'. */
const STOP_GAIN = 0.8
/** Most stops along a gradient. */
const MAX_STOPS = 5

export type Shading = { comps: number[]; gradient: Gradient; mean: string }

/**
 * Groups of regions that are one soft shade, each with the gradient that
 * draws it. `comp` is each pixel's region (negative: none), `colorOf` each
 * region's flat colour.
 */
export function shadings(rgba: ArrayLike<number>, w: number, h: number, comp: Int32Array, regions: number, colorOf: (id: number) => Rgb): Shading[] {
  return finish(shadingSteps(rgba, w, h, comp, regions, colorOf))
}

/** `shadings` as steps, pausing every few rows and after each group it fits (see pause.ts). */
export function* shadingSteps(rgba: ArrayLike<number>, w: number, h: number, comp: Int32Array, regions: number, colorOf: (id: number) => Rgb): Pauses<Shading[]> {
  const rgb = (i: number): Rgb => [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]
  const d3 = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const colors = Array.from({ length: regions }, (_, id) => colorOf(id))
  const softStep = (a: number, b: number) => Math.max(Math.min(SOFT * d3(colors[a], colors[b]), SOFT_MOST), SOFT_NOISE)
  const { step, count, soft } = yield* steps(rgba, w, h, comp, regions, (a, b) => softStep(a, b))
  // Two readings of "soft": the boundary's mean step, and a share of its cracks one by one. The mean is thrown
  // by cracks that run along the shade's rim or a letter's (two bands meeting in a notch at the edge step all
  // the way to the background there), which cut a pill's gradient in three; the count is thrown by a
  // soft-edged shape lying on the shade (a highlight). So the widest groups are tried first, and what no
  // gradient draws falls back to narrower ones, down to the groups the mean alone makes.
  const links = (share: number, open: (id: number) => boolean = () => true) => {
    const parent = Array.from({ length: regions }, (_, i) => i)
    const find = (i: number) => findRoot(parent, i)
    for (const [key, n] of count) {
      const a = Math.floor(key / regions)
      const b = key % regions
      if (n < SOFT_MIN || !open(a) || !open(b)) continue
      if (step.get(key)! >= n * softStep(a, b) && (soft.get(key) ?? 0) < share * n) continue
      parent[find(a)] = find(b)
    }
    return find
  }
  const out: Shading[] = []
  const failed = new Set<string>()
  const dropped = new Uint8Array(regions)
  /** Fits each group of `find` among the regions `open`; the regions a gradient draws. */
  function* fit(find: (i: number) => number, open: (id: number) => boolean): Pauses<Set<number>> {
    const done = new Set<number>()
    const groups = new Map<number, number[]>()
    for (let id = 0; id < regions; id++) {
      if (!open(id)) continue
      const r = find(id)
      const g = groups.get(r)
      if (g) g.push(id)
      else groups.set(r, [id])
    }

    // Each group's inner pixels, in one pass: its rim is anti-aliased against its neighbours.
    const root = new Int32Array(regions)
    // The same regions as a grouping before this one made, which no gradient drew, are not fitted again.
    const fresh = new Set<number>()
    for (const [r, members] of groups) {
      const key = members.join(',')
      if (members.length < 2 || failed.has(key)) continue
      failed.add(key)
      fresh.add(r)
    }
    if (!fresh.size) return done
    for (let id = 0; id < regions; id++) root[id] = open(id) && fresh.has(find(id)) ? find(id) : -1
    // Lists of pixel indices, one per group, in one typed array (#370): a 3200 px photo has millions.
    // Counted first, then filled; each group's list, and the order the groups come in, are first-pixel order.
    const rootAt = (i: number) => (comp[i] >= 0 ? root[comp[i]] : -1)
    // A neighbor in the same region (most are) is in the same group without looking its group up.
    const sameGroup = (j: number, c: number, r: number) => comp[j] === c || (comp[j] >= 0 && root[comp[j]] === r)
    const isInner = (i: number, r: number) => {
      const c = comp[i]
      return r >= 0 && sameGroup(i - 1, c, r) && sameGroup(i + 1, c, r) && sameGroup(i - w, c, r) && sameGroup(i + w, c, r)
    }
    const size = new Int32Array(regions)
    const order: number[] = []
    yield* rows(1, h - 1, (y) => {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const r = rootAt(i)
        if (!isInner(i, r)) continue
        if (!size[r]++) order.push(r)
      }
    })
    const start = new Int32Array(regions + 1)
    for (let r = 0; r < regions; r++) start[r + 1] = start[r] + size[r]
    const lists = new Int32Array(start[regions])
    const at = start.slice(0, regions)
    yield* rows(1, h - 1, (y) => {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const r = rootAt(i)
        if (isInner(i, r)) lists[at[r]++] = i
      }
    })
    for (const r of order) {
      fitGroup(r, lists.subarray(start[r], start[r + 1]))
      yield
    }
    return done

    /** Fits group `r` on its inner pixels `all`, adding to `out` and `done` what a gradient draws. */
    function fitGroup(r: number, all: Int32Array) {
      if (all.length < MIN_AREA) return
      // A large shade is fitted on an even sample of its pixels. A band the gradient draws worse than its own
      // flat colour is something lying on the shade (the shadow under a ball on a shaded tile): it is left out,
      // and the rest fitted again.
      let members = groups.get(r)!
      let pixels = all
      let left = 0
      for (let round = 0; round <= LEFT_OUT && members.length > 1 && pixels.length >= MIN_AREA; round++) {
        const stride = Math.max(1, Math.floor(pixels.length / SAMPLE))
        const xs: number[] = []
        const ys: number[] = []
        const cs: Rgb[] = []
        const bands: Rgb[] = []
        const ids: number[] = []
        for (let k = 0; k < pixels.length; k += stride) {
          const i = pixels[k]
          xs.push((i % w) + 0.5)
          ys.push(Math.floor(i / w) + 0.5)
          cs.push(rgb(i))
          bands.push(colors[comp[i]])
          ids.push(comp[i])
        }
        const n = cs.length
        const mean = [0, 1, 2].map((k) => cs.reduce((s, c) => s + c[k], 0) / n) as Rgb
        const rms = (f: (j: number) => Rgb) => Math.sqrt(cs.reduce((s, c, j) => s + d3(c, f(j)) ** 2, 0) / n)
        const flat = rms(() => mean)
        if (flat < FLAT_MIN) break
        // Leaves out the bands this gradient draws worse than their own colour, if they are a small part of the group.
        const leaveOut = (worse: Set<number>, among: number[]) => {
          left += among.reduce((t, id) => t + (worse.has(id) ? 1 : 0), 0) / among.length
          if (left > LEFT_SHARE) return false
          members = members.filter((id) => !worse.has(id))
          // In place, by a mask over the regions: a Set looked up per pixel took seconds on a 3200 px photo.
          for (const id of worse) dropped[id] = 1
          let kept = 0
          for (let k = 0; k < pixels.length; k++) if (!dropped[comp[pixels[k]]]) pixels[kept++] = pixels[k]
          for (const id of worse) dropped[id] = 0
          pixels = pixels.subarray(0, kept)
          return true
        }
        // Most groups in a photo are no gradient at all, and a quarter of the pixels says so at a quarter of the cost.
        if (n >= PROBE_MIN) {
          const few = <T,>(list: T[]) => list.filter((_, j) => j % PROBE === 0)
          const rough = fitShading(few(xs), few(ys), few(cs))
          if (!rough) break
          const worse = worseBands(rough.gradient, few(xs), few(ys), few(cs), few(bands), few(ids))
          if (worse.size) {
            if (leaveOut(worse, few(ids))) continue
            break
          }
          if (rough.rms > PROBE_SLACK * Math.min(MAX_RMS, GAIN * flat)) break
        }
        const g = fitShading(xs, ys, cs)
        if (!g) break
        const banded = rms((j) => bands[j])
        const worse = worseBands(g.gradient, xs, ys, cs, bands, ids)
        if (worse.size) {
          if (leaveOut(worse, ids)) continue
          break
        }
        if (g.rms > MAX_RMS || g.rms > GAIN * flat || g.rms > BANDS_SLACK * banded) break
        out.push({ comps: [...members], gradient: g.gradient, mean: '' })
        for (const id of members) done.add(id)
        break
      }
    }
  }
  const taken = new Uint8Array(regions)
  for (const share of SHARES) {
    const find = links(share)
    const drawn = yield* fit(find, (id) => !taken[id])
    for (const id of drawn) taken[id] = 1
  }
  // A fade with no edge of its own (a shadow on the page, a lamp's glow) is softly joined to what it fades
  // into, and no gradient draws a whole page. So what is left is grouped again without the flat regions:
  // those with nearly all their pixels at their own color, which a band of a shade never has.
  const off = new Float64Array(regions)
  const size = new Float64Array(regions)
  yield* spans(w * h, (from, to) => {
    for (let i = from; i < to; i++) {
      const id = comp[i]
      if (id < 0 || taken[id]) continue
      if (dist2(rgb(i), colors[id]) > OFF ** 2) off[id]++
      size[id]++
    }
  })
  const shadedRegion = (id: number) => !taken[id] && off[id] >= OFF_SHARE * size[id]
  for (const share of SHARES) {
    const find = links(share, shadedRegion)
    const drawn = yield* fit(find, shadedRegion)
    for (const id of drawn) taken[id] = 1
  }

  // A neighbour the gradient draws at least as well as its own flat colour
  // joins it: a band whose edge with the shade was too short or too noisy to
  // read as soft, or a speck of a lighter tint on the shade's anti-aliased rim.
  // A flat neighbour (its own colour within FLAT_MIN) only if a speck: a flat
  // shape in a shade's colours is still a shape.
  const shadeOf = new Int32Array(regions).fill(-1)
  out.forEach((s, k) => s.comps.forEach((id) => (shadeOf[id] = k)))
  const near = new Map<number, Set<number>>()
  for (const key of count.keys()) {
    const a = Math.floor(key / regions)
    const b = key % regions
    for (const [x, y] of [
      [a, b],
      [b, a],
    ])
      if (shadeOf[x] >= 0 && shadeOf[y] < 0) {
        const set = near.get(y)
        if (set) set.add(shadeOf[x])
        else near.set(y, new Set([shadeOf[x]]))
      }
  }
  if (near.size) {
    const ramps = out.map((s) => ramp(s.gradient))
    const flatErr = new Float64Array(regions)
    const area = new Float64Array(regions)
    const gradErr = new Map<number, Float64Array>()
    for (const id of near.keys()) gradErr.set(id, new Float64Array(out.length))
    yield* spans(w * h, (from, to) => {
      for (let i = from; i < to; i++) {
        const id = comp[i]
        const errs = id >= 0 ? gradErr.get(id) : undefined
        if (!errs) continue
        const c = rgb(i)
        area[id]++
        flatErr[id] += dist2(c, colors[id])
        for (const k of near.get(id)!) errs[k] += dist2(c, ramps[k]((i % w) + 0.5, Math.floor(i / w) + 0.5))
      }
    })
    for (const [id, ks] of near) {
      const errs = gradErr.get(id)!
      const k = [...ks].reduce((a, b) => (errs[b] < errs[a] ? b : a))
      const flat = flatErr[id] < FLAT_MIN ** 2 * area[id]
      if (errs[k] <= flatErr[id] && (!flat || area[id] < MIN_AREA)) {
        out[k].comps.push(id)
        shadeOf[id] = k
      }
    }
  }
  // Each shade's flat colour, for whatever can't draw a gradient: the average of all its pixels.
  const sums = out.map(() => [0, 0, 0, 0])
  yield* spans(w * h, (from, to) => {
    for (let i = from; i < to; i++) {
      const k = comp[i] >= 0 ? shadeOf[comp[i]] : -1
      if (k < 0) continue
      const s = sums[k]
      s[0] += rgba[i * 4]
      s[1] += rgba[i * 4 + 1]
      s[2] += rgba[i * 4 + 2]
      s[3]++
    }
  })
  out.forEach((s, k) => (s.mean = toHex([sums[k][0] / sums[k][3], sums[k][1] / sums[k][3], sums[k][2] / sums[k][3]])))
  return out
}

/**
 * Per pair of touching regions (key `min * regions + max`): how many cracks
 * they share, and the image's summed step across them, measured between the
 * pixels SPAN either side of each crack.
 */
function* steps(rgba: ArrayLike<number>, w: number, h: number, comp: Int32Array, regions: number, limit?: (a: number, b: number) => number) {
  // Each two regions' sums at one place in the lists, in the order they are met; a boundary's cracks come in runs.
  const at = new Map<number, number>()
  const keys: number[] = []
  const stepSum: number[] = []
  const counts: number[] = []
  const softs: number[] = []
  let lastKey = -1
  let k = 0
  const crack = (a: number, b: number, before: number, after: number) => {
    const ca = comp[a]
    const cb = comp[b]
    if (ca < 0 || cb < 0 || ca === cb) return
    const key = Math.min(ca, cb) * regions + Math.max(ca, cb)
    if (key !== lastKey) {
      lastKey = key
      const known = at.get(key)
      if (known === undefined) {
        k = keys.length
        at.set(key, k)
        keys.push(key)
        stepSum.push(0)
        counts.push(0)
        softs.push(0)
      } else k = known
    }
    const p = before * 4
    const q = after * 4
    const s = hypot3(rgba[p] - rgba[q], rgba[p + 1] - rgba[q + 1], rgba[p + 2] - rgba[q + 2])
    stepSum[k] += s
    counts[k]++
    // Faint cracks also step little between the two pixels themselves: a line thinner than SPAN steps there, not across.
    if (limit && Math.max(s, hypot3(rgba[a * 4] - rgba[b * 4], rgba[a * 4 + 1] - rgba[b * 4 + 1], rgba[a * 4 + 2] - rgba[b * 4 + 2])) < limit(ca, cb)) softs[k]++
  }
  yield* rows(0, h, (y) => {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (x + 1 < w) crack(i, i + 1, y * w + Math.max(0, x - SPAN), y * w + Math.min(w - 1, x + 1 + SPAN))
      if (y + 1 < h) crack(i, i + w, Math.max(0, y - SPAN) * w + x, Math.min(h - 1, y + 1 + SPAN) * w + x)
    }
  })
  const list = (of: number[]) => new Map(keys.map((key, n) => [key, of[n]]))
  return { step: list(stepSum), count: list(counts), soft: list(softs) }
}

/** Colours this close (OKLab) are one colour's faint shading when the image passes softly from one to the other. */
const FAINT = 0.07
/** …and the shades a faint run joins stay within this of each other. */
const FAINT_SPREAD = 0.1
/** A faint boundary is softer than a soft one: the image steps by less than this share of the two colours' difference, with no floor for noise. */
const FAINT_SOFT = 0.4
/** …across at least this share of their boundary: the rest can run beside an edge (a halo along a shape's outline). */
const FAINT_SHARE = 0.5

/**
 * Faint shading: neighbouring regions in close colours (within FAINT in
 * OKLab) that the image passes between without an edge, as a palette bands a
 * barely-there gradient in a background. Each run of them becomes one region
 * in its commonest colour. Returned as each region's new colour index, or -1.
 *
 * Unlike `shadings`, a boundary is faint only when its step is a small share
 * of the colours' difference itself: a pale fill on white is as close in
 * colour, and its edge steps by about the whole difference.
 */
export function faintShades(rgba: ArrayLike<number>, w: number, h: number, comp: Int32Array, regions: number, labelOf: (id: number) => number, rgbs: (Rgb | null)[], areaOf: (id: number) => number, skip: (id: number) => boolean): Int32Array {
  return finish(faintShadeSteps(rgba, w, h, comp, regions, labelOf, rgbs, areaOf, skip))
}

/** `faintShades` as steps, pausing every row while it reads the boundaries (see pause.ts). */
export function* faintShadeSteps(rgba: ArrayLike<number>, w: number, h: number, comp: Int32Array, regions: number, labelOf: (id: number) => number, rgbs: (Rgb | null)[], areaOf: (id: number) => number, skip: (id: number) => boolean): Pauses<Int32Array> {
  const into = new Int32Array(regions).fill(-1)
  const labs = rgbs.map((c) => (c ? oklab(c) : null))
  const parent = Array.from({ length: regions }, (_, i) => i)
  const find = (i: number) => findRoot(parent, i)
  const d = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const close = (a: number, b: number) => {
    const la = labelOf(a)
    const lb = labelOf(b)
    return la !== lb && !!labs[la] && !!labs[lb] && !skip(a) && !skip(b) && d(labs[la]!, labs[lb]!) <= FAINT
  }
  const { count, soft } = yield* steps(rgba, w, h, comp, regions, (a, b) => (close(a, b) ? FAINT_SOFT * d(rgbs[labelOf(a)]!, rgbs[labelOf(b)]!) : -1))
  yield
  return join()

  /** The faint boundaries' regions joined, and each run of them to its commonest colour. A plain function (see pause.ts). */
  function join() {
    for (const [key, n] of count) {
      const a = Math.floor(key / regions)
      const b = key % regions
      const k = soft.get(key) ?? 0
      if (k < SOFT_MIN || k < FAINT_SHARE * n) continue
      parent[find(a)] = find(b)
    }
    const groups = new Map<number, number[]>()
    for (let id = 0; id < regions; id++) {
      const r = find(id)
      const g = groups.get(r)
      if (g) g.push(id)
      else groups.set(r, [id])
    }
    for (const ids of groups.values()) {
      if (ids.length < 2) continue
      const shades = [...new Set(ids.map(labelOf))]
      if (shades.length < 2) continue
      if (spread(shades.map((l) => rgbs[l]!)) > FAINT_SPREAD) continue
      const area = new Map<number, number>()
      for (const id of ids) area.set(labelOf(id), (area.get(labelOf(id)) ?? 0) + areaOf(id))
      const main = [...area].reduce((a, b) => (b[1] > a[1] ? b : a))[0]
      for (const id of ids) into[id] = main
    }
    return into
  }
}

/** The widest OKLab distance between any two of these colours. */
function spread(rgbs: Rgb[]) {
  const labs = [...new Map(rgbs.map((c) => [toHex(c), c])).values()].map(oklab)
  let most = 0
  for (const a of labs) for (const b of labs) most = Math.max(most, hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2]))
  return most
}

/** A gradient's colour at a point. */
export const colorAt = (g: Gradient, x: number, y: number): Rgb => ramp(g)(x, y)

/**
 * The band of the shade this gradient draws worst against the band's own flat
 * colour, if any is drawn worse (past `BANDS_SLACK`); none, an empty set. A
 * gradient that suits the whole on average can still paint one member (a
 * shirt's fold shadow, a strand of hair) the wrong colour.
 */
function worseBands(g: Gradient, xs: number[], ys: number[], cs: Rgb[], bands: Rgb[], ids: number[]): Set<number> {
  const at = ramp(g)
  const err = new Map<number, [number, number, number]>()
  cs.forEach((c, j) => {
    const e = err.get(ids[j]) ?? [0, 0, 0]
    e[0] += dist2(c, at(xs[j], ys[j]))
    e[1] += dist2(c, bands[j])
    e[2]++
    err.set(ids[j], e)
  })
  // The worst of them only: it may be what threw the fit off the others.
  let worst = -1
  let most = BANDS_SLACK ** 2
  for (const [id, [grad, band, n]] of err)
    if (n >= BAND_MIN && grad > most * band) {
      worst = id
      most = grad / band
    }
  return new Set(worst < 0 ? [] : [worst])
}

/** A gradient as a function of the point, its stops parsed once. */
function ramp(g: Gradient): (x: number, y: number) => Rgb {
  const offsets = g.stops.map((s) => s.offset)
  const colors = g.stops.map((s) => hexToRgb(s.color))
  const last = colors.length - 1
  const dx = g.type === 'linear' ? g.x2 - g.x1 : 0
  const dy = g.type === 'linear' ? g.y2 - g.y1 : 0
  const len2 = dx * dx + dy * dy || 1
  // Back from the trace's pixels to the gradient's own space.
  const m = g.transform
  const det = m ? m[0] * m[3] - m[1] * m[2] : 1
  const back = m && Math.abs(det) > 1e-12 ? [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det] : null
  return (px, py) => {
    const x = back ? back[0] * (px - m![4]) + back[2] * (py - m![5]) : px
    const y = back ? back[1] * (px - m![4]) + back[3] * (py - m![5]) : py
    const t = g.type === 'linear' ? ((x - g.x1) * dx + (y - g.y1) * dy) / len2 : hypot2(x - g.cx, y - g.cy) / g.r
    if (t <= offsets[0]) return colors[0]
    for (let k = 1; k <= last; k++)
      if (t <= offsets[k]) {
        const a = colors[k - 1]
        const b = colors[k]
        const f = (t - offsets[k - 1]) / (offsets[k] - offsets[k - 1] || 1)
        return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])]
      }
    return colors[last]
  }
}

/** The better of a linear and a radial gradient through these pixels, with its RMS error. */
export function fitShading(xs: number[], ys: number[], cs: Rgb[]): { gradient: Gradient; rms: number } | null {
  const lin = fitLinear(xs, ys, cs)
  const circle = fitRadial(xs, ys, cs)
  const oval = fitOval(xs, ys, cs)
  const rad = oval && (!circle || oval.rms < OVAL_GAIN * circle.rms) ? oval : circle
  if (rad && (!lin || rad.rms < RADIAL_GAIN * lin.rms)) return rad
  return lin
}

function fitLinear(xs: number[], ys: number[], cs: Rgb[]) {
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  // Planes through the mean: each channel's slope in x and y.
  let sxx = 0
  let sxy = 0
  let syy = 0
  const sx = [0, 0, 0]
  const sy = [0, 0, 0]
  const cm = [0, 1, 2].map((k) => cs.reduce((s, c) => s + c[k], 0) / n)
  for (let j = 0; j < n; j++) {
    const dx = xs[j] - mx
    const dy = ys[j] - my
    sxx += dx * dx
    sxy += dx * dy
    syy += dy * dy
    for (let k = 0; k < 3; k++) {
      sx[k] += dx * (cs[j][k] - cm[k])
      sy[k] += dy * (cs[j][k] - cm[k])
    }
  }
  const det = sxx * syy - sxy * sxy
  if (!(det > 0)) return null
  const gx = sx.map((_, k) => (syy * sx[k] - sxy * sy[k]) / det)
  const gy = sx.map((_, k) => (sxx * sy[k] - sxy * sx[k]) / det)
  // The direction the colour changes most along: the top eigenvector of G Gᵀ.
  const a = gx.reduce((s, v) => s + v * v, 0)
  const b = gx.reduce((s, v, k) => s + v * gy[k], 0)
  const c = gy.reduce((s, v) => s + v * v, 0)
  const theta = 0.5 * Math.atan2(2 * b, a - c)
  const ux = Math.cos(theta)
  const uy = Math.sin(theta)
  const t = xs.map((x, j) => (x - mx) * ux + (ys[j] - my) * uy)
  const ramp = fitRamp(t, cs)
  if (!ramp) return null
  const { t0, t1, stops, rms } = ramp
  const gradient: Gradient = { type: 'linear', x1: mx + t0 * ux, y1: my + t0 * uy, x2: mx + t1 * ux, y2: my + t1 * uy, stops }
  return { gradient, rms }
}

function fitRadial(xs: number[], ys: number[], cs: Rgb[]) {
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  const scale = Math.sqrt(xs.reduce((s, x, j) => s + (x - mx) ** 2 + (ys[j] - my) ** 2, 0) / n) || 1
  // One number per pixel: its colour along the colours' main axis.
  const cm = [0, 1, 2].map((k) => cs.reduce((s, c) => s + c[k], 0) / n)
  const axis = mainAxis(cs, cm)
  const s = cs.map((c) => (c[0] - cm[0]) * axis[0] + (c[1] - cm[1]) * axis[1] + (c[2] - cm[2]) * axis[2])
  // s = a + bx + cy + d(x² + y²), in scaled coordinates about the mean.
  const rows = xs.map((x, j) => {
    const u = (x - mx) / scale
    const v = (ys[j] - my) / scale
    return [1, u, v, u * u + v * v]
  })
  const q = leastSquares(rows, s)
  if (!q || Math.abs(q[3]) < 1e-9) return null
  let cx = -q[1] / (2 * q[3])
  let cy = -q[2] / (2 * q[3])
  // A centre far outside the region is a linear shade, bent.
  if (hypot2(cx, cy) > 3) return null
  // Refine: s = a + k·r, where r is the distance from (cx, cy).
  let a = 0
  let k = 0
  for (let it = 0; it < 8; it++) {
    const r = rows.map(([, u, v]) => hypot2(u - cx, v - cy))
    const ak = leastSquares(
      r.map((ri) => [1, ri]),
      s,
    )
    if (!ak) return null
    ;[a, k] = ak
    const jac = rows.map(([, u, v], j) => {
      const ri = Math.max(r[j], 1e-6)
      return [1, r[j], (-k * (u - cx)) / ri, (-k * (v - cy)) / ri]
    })
    const res = s.map((sj, j) => sj - (a + k * r[j]))
    const delta = leastSquares(jac, res)
    if (!delta) break
    cx += delta[2]
    cy += delta[3]
    if (hypot2(delta[2], delta[3]) < 1e-4) break
  }
  if (hypot2(cx, cy) > 3) return null
  const px = mx + cx * scale
  const py = my + cy * scale
  const r = xs.map((x, j) => hypot2(x - px, ys[j] - py))
  const ramp = fitRamp(r, cs, 0)
  if (!ramp || ramp.t1 <= 0) return null
  const gradient: Gradient = { type: 'radial', cx: px, cy: py, r: ramp.t1, stops: ramp.stops.map((st) => ({ ...st, offset: round((ramp.t0 + st.offset * (ramp.t1 - ramp.t0)) / ramp.t1, 3) })) }
  return { gradient, rms: ramp.rms }
}

/**
 * An oval radial gradient: the colour's main component as a + σ·√(A·du² + 2B·du·dv + C·dv²) about a centre,
 * started from the quadratic that fits it and refined by Gauss–Newton. Null when no oval fits, or when it
 * is as good as round (a circle says it in fewer numbers) or so long that it is a linear shade from a line.
 */
function fitOval(xs: number[], ys: number[], cs: Rgb[]) {
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  const scale = Math.sqrt(xs.reduce((s, x, j) => s + (x - mx) ** 2 + (ys[j] - my) ** 2, 0) / n) || 1
  const cm = [0, 1, 2].map((k) => cs.reduce((s, c) => s + c[k], 0) / n)
  const axis = mainAxis(cs, cm)
  const all = cs.map((c) => (c[0] - cm[0]) * axis[0] + (c[1] - cm[1]) * axis[1] + (c[2] - cm[2]) * axis[2])
  // The oval itself is found on a thinner sample (the search is the costly part); its stops on every pixel.
  const thin = Math.max(1, Math.ceil(n / OVAL_SAMPLE))
  const pick = <T,>(list: T[]) => (thin > 1 ? list.filter((_, j) => j % thin === 0) : list)
  const us = pick(xs).map((x) => (x - mx) / scale)
  const vs = pick(ys).map((y) => (y - my) / scale)
  const s = pick(all)
  // s ≈ a + bu + cv + du² + euv + fv²: an oval bowl has its lowest (or highest) point at the centre.
  const q = leastSquares(
    us.map((u, j) => [1, u, vs[j], u * u, u * vs[j], vs[j] * vs[j]]),
    s,
  )
  if (!q) return null
  const bowl = 4 * q[3] * q[5] - q[4] * q[4]
  if (bowl <= 1e-12) return null
  let cx = (q[4] * q[2] - 2 * q[5] * q[1]) / bowl
  let cy = (q[4] * q[1] - 2 * q[3] * q[2]) / bowl
  if (hypot2(cx, cy) > 3) return null
  const up = q[3] + q[5] > 0 ? 1 : -1
  const size = (up * (q[3] + q[5])) / 2
  let A = (up * q[3]) / size
  let B = (up * q[4]) / 2 / size
  let C = (up * q[5]) / size
  const rho = (cx: number, cy: number, A: number, B: number, C: number) => us.map((u, j) => Math.sqrt(Math.max(A * (u - cx) ** 2 + 2 * B * (u - cx) * (vs[j] - cy) + C * (vs[j] - cy) ** 2, 1e-12)))
  const first = leastSquares(
    rho(cx, cy, A, B, C).map((r) => [1, r]),
    s,
  )
  if (!first || Math.abs(first[1]) < 1e-9) return null
  let a = first[0]
  const sign = Math.sign(first[1])
  A *= first[1] ** 2
  B *= first[1] ** 2
  C *= first[1] ** 2
  const sse = (a: number, r: number[]) => s.reduce((t, sj, j) => t + (sj - a - sign * r[j]) ** 2, 0)
  let r = rho(cx, cy, A, B, C)
  let err = sse(a, r)
  for (let it = 0; it < 12; it++) {
    const jac = us.map((u, j) => {
      const du = u - cx
      const dv = vs[j] - cy
      const k = sign / r[j]
      return [1, -k * (A * du + B * dv), -k * (B * du + C * dv), (k * du * du) / 2, k * du * dv, (k * dv * dv) / 2]
    })
    const delta = leastSquares(
      jac,
      s.map((sj, j) => sj - a - sign * r[j]),
    )
    if (!delta) break
    // The full step, or half of it and half again, while it is an oval still and no worse.
    let step = 1
    let moved = false
    for (let half = 0; half < 5 && !moved; half++, step /= 2) {
      const [a2, cx2, cy2, A2, B2, C2] = [a, cx, cy, A, B, C].map((v, i) => v + step * delta[i])
      if (A2 <= 0 || C2 <= 0 || A2 * C2 - B2 * B2 <= 0) continue
      const r2 = rho(cx2, cy2, A2, B2, C2)
      const err2 = sse(a2, r2)
      if (err2 > err) continue
      moved = err - err2 > 1e-9 * err
      ;[a, cx, cy, A, B, C, r, err] = [a2, cx2, cy2, A2, B2, C2, r2, err2]
    }
    if (!moved) break
  }
  if (hypot2(cx, cy) > 3) return null
  // The oval's axes: √(A du² + 2B du dv + C dv²) grows slowest along the long one.
  const spread = hypot2((A - C) / 2, B)
  const slow = (A + C) / 2 - spread
  const fast = (A + C) / 2 + spread
  if (slow <= 0) return null
  const squash = Math.sqrt(slow / fast)
  if (squash > OVAL_MIN || squash < OVAL_MAX) return null
  const along = Math.atan2(2 * B, A - C) / 2 + Math.PI / 2
  const ramp = fitRamp(
    xs.map((x, j) => {
      const du = (x - mx) / scale - cx
      const dv = (ys[j] - my) / scale - cy
      return Math.sqrt(Math.max(A * du * du + 2 * B * du * dv + C * dv * dv, 0))
    }),
    cs,
    0,
  )
  if (!ramp || ramp.t1 <= 0) return null
  // An oval far larger than what it shades is a soft edge between two flat areas, drawn with stops.
  if (ramp.t1 / Math.sqrt(slow) > OVAL_REACH) return null
  const px = mx + cx * scale
  const py = my + cy * scale
  const cos = Math.cos(along)
  const sin = Math.sin(along)
  // A turn to the long axis, the squash across it, and the turn back, about the centre.
  const m00 = cos * cos + sin * sin * squash
  const m01 = cos * sin * (1 - squash)
  const m11 = sin * sin + cos * cos * squash
  const gradient: Gradient = {
    type: 'radial',
    cx: px,
    cy: py,
    r: (ramp.t1 / Math.sqrt(slow)) * scale,
    stops: ramp.stops.map((st) => ({ ...st, offset: round((ramp.t0 + st.offset * (ramp.t1 - ramp.t0)) / ramp.t1, 3) })),
    transform: [m00, m01, m01, m11, px - m00 * px - m01 * py, py - m01 * px - m11 * py].map((v) => round(v, 5) + 0) as GradientTransform,
  }
  return { gradient, rms: ramp.rms }
}

/**
 * Colour as a function of t: piecewise linear between stops from the least t
 * to the greatest, as few as come within a level of the most. The stops start
 * evenly spaced, and those between the ends then move to where the colour
 * turns (a brand gradient's stops are rarely even, and a turn between two
 * stops is drawn a little wrong on both sides of it).
 * Offsets run 0–1 over [t0, t1]. With `from`, t0 is at least that.
 */
function fitRamp(t: number[], cs: Rgb[], from = -Infinity) {
  let t0 = Infinity
  let t1 = -Infinity
  for (const tj of t) {
    if (tj < t0) t0 = tj
    if (tj > t1) t1 = tj
  }
  t0 = Math.max(from, t0)
  if (!(t1 > t0)) return null
  const us = t.map((tj) => Math.min(1, Math.max(0, (tj - t0) / (t1 - t0))))
  // The same pixels in bins along t: how many stops, and where, is settled on those, and the pixels are fitted once.
  const bins = Array.from({ length: BINS }, () => [0, 0, 0, 0, 0])
  us.forEach((u, j) => {
    const bin = bins[Math.min(BINS - 1, Math.floor(u * BINS))]
    bin[0]++
    bin[1] += u
    for (let k = 0; k < 3; k++) bin[2 + k] += cs[j][k]
  })
  const filled = bins.filter((bin) => bin[0] > 0)
  const binU = filled.map((bin) => bin[1] / bin[0])
  const binC = filled.map((bin) => [bin[2] / bin[0], bin[3] / bin[0], bin[4] / bin[0]] as Rgb)
  const binW = filled.map((bin) => Math.sqrt(bin[0]))
  /** The stops' colours at these offsets, by least squares, and how far off the pixels they leave it (sum of squares). */
  const solve = (offsets: number[], u: number[], c: Rgb[], weight?: number[]) => {
    const m = offsets.length
    // Hat functions: each pixel is a mix of the two stops around it.
    const hats = u.map((uj) => {
      let i = 0
      while (i < m - 2 && uj > offsets[i + 1]) i++
      const f = Math.min(1, Math.max(0, (uj - offsets[i]) / (offsets[i + 1] - offsets[i])))
      const row = new Array<number>(m).fill(0)
      row[i] = 1 - f
      row[i + 1] = f
      return row
    })
    const wt = (j: number) => (weight ? weight[j] : 1)
    // A light tie between neighbouring stops, so a stop no pixel reaches takes its neighbours' colour.
    const ties = Array.from({ length: m - 1 }, (_, i) => {
      const row = new Array<number>(m).fill(0)
      row[i] = TIE
      row[i + 1] = -TIE
      return row
    })
    const rows = weight ? hats.map((row, j) => row.map((v) => v * weight[j])) : hats
    const chans = leastSquaresEach(
      [...rows, ...ties],
      [0, 1, 2].map((k) => [...c.map((cj, j) => cj[k] * wt(j)), ...ties.map(() => 0)]),
    )
    if (!chans) return null
    let sum = 0
    hats.forEach((row, j) => {
      for (let k = 0; k < 3; k++) sum += (wt(j) * (clamp(row.reduce((t, v, i) => t + v * chans[k]![i], 0)) - c[j][k])) ** 2
    })
    return { colors: Array.from({ length: m }, (_, i) => [0, 1, 2].map((k) => clamp(chans[k]![i])) as Rgb), sum }
  }
  // What the bins leave out: how far each pixel is from its own bin's colour.
  let within = 0
  for (const c of cs) within += c[0] ** 2 + c[1] ** 2 + c[2] ** 2
  for (const bin of filled) within -= (bin[2] ** 2 + bin[3] ** 2 + bin[4] ** 2) / bin[0]
  const fits: { offsets: number[]; rms: number }[] = []
  for (let m = 2; m <= MAX_STOPS; m++) {
    let offsets = Array.from({ length: m }, (_, i) => i / (m - 1))
    const even = solve(offsets, binU, binC, binW)?.sum
    if (even === undefined) continue
    let least = even
    // Each inner stop in turn, moved by a step that halves, kept where the pixels are drawn better.
    let at = offsets
    for (let step = 0.5 / (m - 1); m > 2 && step >= STOP_STEP; step /= 2)
      for (let i = 1; i < m - 1; i++)
        for (const to of [at[i] - step, at[i] + step]) {
          if (to < at[i - 1] + STOP_GAP || to > at[i + 1] - STOP_GAP) continue
          const moved = at.map((o, k) => (k === i ? to : o))
          const sum = solve(moved, binU, binC, binW)?.sum ?? Infinity
          if (sum < least) {
            least = sum
            at = moved
          }
        }
    if (least < STOP_GAIN * even) offsets = at
    else least = even
    fits.push({ offsets, rms: Math.sqrt(Math.max(0, least + within) / t.length) })
  }
  if (!fits.length) return null
  const least = Math.min(...fits.map((f) => f.rms))
  const { offsets } = fits.find((f) => f.rms <= least + 1)!
  const fit = solve(offsets, us, cs)
  if (!fit) return null
  return { t0, t1, stops: fit.colors.map((c, i) => ({ offset: round(offsets[i], 3), color: toHex(c) })), rms: Math.sqrt(fit.sum / t.length) }
}

/** The main axis of a set of colours (power iteration on their covariance). */
function mainAxis(cs: Rgb[], cm: number[]): number[] {
  const cov = [0, 1, 2].map(() => [0, 0, 0])
  for (const c of cs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i][j] += (c[i] - cm[i]) * (c[j] - cm[j])
  // Starting from the axis of the channel that varies most: [1, 1, 1] is orthogonal to a pure change of hue.
  let v = [0, 1, 2].map((i) => cov[i][i])
  v = cov[v.indexOf(Math.max(...v))].slice()
  for (let it = 0; it < 30; it++) {
    const next = cov.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2])
    const len = Math.hypot(...next) || 1
    v = next.map((x) => x / len)
  }
  return v
}

/** Least squares through the normal equations (small systems only). */
function leastSquares(rows: number[][], y: number[]): number[] | null {
  return leastSquaresEach(rows, [y])?.[0] ?? null
}

/**
 * `leastSquares` for several right-hand sides with the same rows (a ramp's three channels): the normal matrix is
 * built and reduced once, and each side comes out with exactly the numbers it would alone.
 */
function leastSquaresEach(rows: number[][], ys: number[][]): number[][] | null {
  const m = rows[0]?.length ?? 0
  const end = m + ys.length
  const A = Array.from({ length: m }, () => new Array<number>(end).fill(0))
  rows.forEach((row, j) => {
    for (let a = 0; a < m; a++) {
      if (!row[a]) continue
      for (let b = 0; b < m; b++) A[a][b] += row[a] * row[b]
      for (let k = 0; k < ys.length; k++) A[a][m + k] += row[a] * ys[k][j]
    }
  })
  for (let c = 0; c < m; c++) {
    let p = c
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    if (Math.abs(A[p][c]) < 1e-12) return null
    ;[A[c], A[p]] = [A[p], A[c]]
    for (let r = 0; r < m; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      for (let k = c; k < end; k++) A[r][k] -= f * A[c][k]
    }
  }
  return ys.map((_, k) => A.map((row, i) => row[m + k] / row[i]))
}

const clamp = (v: number) => Math.max(0, Math.min(255, v))
const dist2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places
