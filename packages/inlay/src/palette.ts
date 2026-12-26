/**
 * Palette extraction for flat artwork.
 *
 * VTracer's own quantizer averages each cluster, so a flat colour that borders
 * a lighter one drifts towards it: on the sample badge the gold sun (#e9a23b)
 * came out pale peach (#e9c38f) — wrong enough to break a brand colour. Flat
 * art has a property quantizers ignore: its real colours are sharp *peaks* in
 * the histogram, and everything between them (anti-aliasing, JPEG ringing) is
 * a thin spread of low-count shades. So instead of clustering, take the peaks:
 *
 *  1. Histogram at 5 bits per channel, keeping each bin's true mean colour.
 *  2. Weigh each bin by the pixels within half the distinct-colour distance of
 *     it (OKLab), so a colour spread over several bins counts in full.
 *  3. Walk bins from heaviest to lightest; accept a bin as a new colour only
 *     if it is perceptually distinct (OKLab distance) from every colour already
 *     accepted, and its weight is a meaningful share of the image. A smaller
 *     share (a decal, lettering) is still a colour if it isn't a blend of two
 *     colours already accepted (an anti-aliased edge between them).
 *  4. Stop at the requested count.
 *  5. Given the image's `width`, add close fills: flat colours step 3 found
 *     too near a picked one (neutral-grey bars beside a blue-grey cab).
 *  6. Then fill what's left of the count with pale tints:
 *     light flat colours (pixels that match their four neighbours) too close to a
 *     picked colour for step 3. A light-blue fill on white is 0.03 from it in
 *     OKLab and lies on the line from white to the blue ink, so step 3 calls
 *     it an edge between the two; but an edge is never flat, and a fill is.
 *
 * This is for logos and illustrations. Photos have no peaks (on a photo the
 * peaks raised mean error from 9.9 to 15.3), so they use `quantizePalette`.
 */
import { hypot3 } from './hypot'
import { finish, rows, spans, type Pauses } from './pause'
export type Rgb = [number, number, number]

/** `peakPalette`'s options. */
export type PeakOptions = { minDistance?: number; minShare?: number; minDetail?: number; width?: number; minTint?: number; minFlat?: number; scale?: number }

export function peakPalette(rgba: ArrayLike<number>, maxColors: number, options: PeakOptions = {}): string[] {
  return finish(peakPaletteSteps(rgba, maxColors, options))
}

/** `peakPalette` as steps, pausing every few rows of each pass over the image (see pause.ts). */
export function* peakPaletteSteps(
  rgba: ArrayLike<number>,
  maxColors: number,
  { minDistance = 0.07, minShare = 0.002, minDetail = 0.0005, width, minTint = 0.02, minFlat = 0.001, scale = 1 }: PeakOptions = {},
): Pauses<string[]> {
  const bins = histogram(rgba)
  yield* spans(rgba.length >> 2, (from, to) => {
    for (let p = from; p < to; p++) if (rgba[p * 4 + 3] >= 128) bins.add(p * 4)
  })
  const opaque = bins.total
  // A colour's weight is every pixel within half the distinct-colour distance
  // of it, not just its own bin. A flat colour is one bin either way, but a
  // photographed one (red lettering, a yellow decal) spreads over many bins
  // that are each too small: by its own bin alone the walk stopped at the
  // greys, and a photo of a grey ship with red and yellow details got 6
  // colours (black, white, greys and one blue) at any cap.
  const flat = width ? yield* flatBins(rgba, width) : null
  const reach = Math.max(1, Math.round(scale))
  const solid = width ? yield* solidBins(rgba, width, reach) : null
  const items = bins.keys.map((key) => {
    const rgb = bins.mean(key)
    return { n: bins.n[key], flat: flat?.n[key] ?? 0, solid: solid?.n[key] ?? 0, rgb, lab: oklab(rgb), weight: 0, flatWeight: 0, solidWeight: 0, peak: true }
  })
  yield
  weigh(items, minDistance / 2)
  yield

  // Only local peaks are candidates (no nearby bin has more pixels), so a flat
  // colour is its own bin, not a neighbour that borrowed its weight; heaviest first.
  const sorted = items.filter((it) => it.peak).sort((a, b) => b.weight - a.weight || b.n - a.n)
  // In an image enlarged 2× a blurred edge's band is two pixels of one shade, so some of it matches its
  // neighbours and counts as flat: there a colour is flat only where it is also solid, measured `reach` apart.
  // Without this, a poster enlarged 2× took three blends of its dark outline as colours, on 18,000 slivers.
  const flatAt = (it: (typeof items)[number]) => (solid && reach > 1 ? Math.min(it.flatWeight, it.solidWeight) : it.flatWeight)
  const picked: { lab: Rgb; rgb: Rgb }[] = []
  const later: typeof sorted = []
  const small: typeof sorted = []
  // Blends of two picked colors, left out as edges: a thin outline may be one only by its color (see apartBlends).
  const aside: typeof sorted = []
  for (const it of sorted) {
    // A colour that waits keeps its place under the cap: thin mid-grey rules, a blend of black and white, aren't crowded out by smaller colours.
    // Except by a solid fill, which takes the place of the last one waiting: enlarged 2×, a poster's
    // pale rain blends (4% solid) waited ahead of the girl's red dress (83% solid), and Logo's 8 cut the dress.
    const full = picked.length + later.length >= maxColors
    if (full && !(later.length && solid)) break
    // Only a fill that matters beside the blend it replaces: a speck doesn't push out 1 px grey rules.
    if (full && (it.solidWeight < LATER_SOLID * it.weight || it.weight < BUMP_WEIGHT * later[later.length - 1]!.weight)) continue
    const share = it.weight / opaque
    // Below minDetail the walk ends; a small solid color only waits for room left at the end (see SMALL_DETAIL).
    if (share < minDetail && picked.length > 0) {
      if (!solid || share < SMALL_DETAIL * minDetail) break
      if (it.solidWeight >= SMALL_SOLID * it.weight) small.push(it)
      continue
    }
    if (!picked.every((p) => distance(p.lab, it.lab) >= minDistance)) {
      // A pale fill this large is a colour of the drawing, whatever it sits beside: see MAJOR_TINT.
      if (flat && it.lab[0] >= TINT_LIGHTNESS && it.flatWeight >= MAJOR_TINT * opaque && picked.every((p) => distance(p.lab, it.lab) >= minTint)) {
        if (full) later.pop()
        picked.push({ lab: it.lab, rgb: it.rgb })
      }
      continue
    }
    // Below minShare a colour is a detail (a small decal, thin lettering): kept
    // only if it isn't a blend of two colours already picked, which is what
    // anti-aliased edges and JPEG ringing between them are made of. Given the
    // width, a blend that is almost never flat is an edge at any share: thin
    // blue outlines on white have so much edge that it outweighed minShare.
    // But a colour with a solid inside is a fill however small or noisy: a
    // poster's hair shading and a mouth, both on the line between their
    // neighbours, were dropped as edges and traced as the colours around them.
    const edge = (share < minShare || (flat !== null && share < EDGE_SHARE && flatAt(it) < EDGE_FLAT * it.weight)) && !(solid && it.solidWeight >= EDGE_SOLID * it.weight && standsApart(it.rgb, picked))
    const blend = isBlend(it.rgb, it.lab, picked, minDistance)
    if (edge && blend) {
      if (width && share >= minDetail) aside.push(it)
      continue
    }
    // A blend with little solid inside waits until the walk is done, so it
    // can't shut out a real fill near it: enlarged 2×, a poster's anti-aliased
    // white-to-blue rain was heavier than the girl's skin, 0.06 away, and her
    // face traced pale grey.
    if (solid && blend && share < EDGE_SHARE && it.solidWeight < LATER_SOLID * it.weight) {
      later.push(it)
      continue
    }
    if (full) later.pop()
    picked.push({ lab: it.lab, rgb: it.rgb })
  }
  for (const it of later) {
    if (picked.length >= maxColors) break
    if (picked.every((p) => distance(p.lab, it.lab) >= minDistance)) picked.push({ lab: it.lab, rgb: it.rgb })
  }
  // The flat pass skips the outer ring of pixels, so a small icon's share is measured inside it.
  const inner = width ? Math.min(opaque, Math.max(0, width - 2) * Math.max(0, rgba.length / 4 / width - 2)) : 0
  if (flat && flat.total >= FLAT_ART * inner && picked.length < maxColors)
    picked.push(...(yield* closeFills(flat, opaque, picked, maxColors - picked.length, minDistance / 2, Math.max(minShare, CLOSE_MIN_SHARE))))
  // And closer ones still, where each is a peak of its own (see CLOSER).
  if (flat && flat.total >= FLAT_ART * inner && picked.length < maxColors)
    picked.push(...(yield* closeFills(flat, opaque, picked, maxColors - picked.length, CLOSER, Math.max(minShare, CLOSE_MIN_SHARE), minDistance / 2)))
  // And small ones, with the same valley (see SMALL_SHARE).
  if (flat && flat.total >= FLAT_ART * inner && picked.length < maxColors)
    picked.push(...(yield* closeFills(flat, opaque, picked, maxColors - picked.length, minDistance / 2, SMALL_SHARE, minDistance / 2, true)))
  yield
  if (flat && picked.length < maxColors) picked.push(...flatTints(flat, opaque, picked, maxColors - picked.length, minTint, minFlat))
  // Then outlines in a color that only looks like a blend: see apartBlends.
  if (flat && width && aside.length && picked.length < maxColors && flat.total >= FLAT_ART * inner)
    picked.push(...apartBlends(rgba, width, reach, aside, picked, maxColors - picked.length, minDistance))
  // Last, in flat art, small solid colors of their own, judged against every color picked by now.
  if (flat && flat.total >= FLAT_ART * inner)
    for (const it of small) {
      if (picked.length >= maxColors) break
      if (picked.every((p) => distance(p.lab, it.lab) >= minDistance) && standsApart(it.rgb, picked) && !isBlend(it.rgb, it.lab, picked, minDistance)) picked.push({ lab: it.lab, rgb: it.rgb })
    }
  return picked.map((p) => toHex(p.rgb))
}

/**
 * A thin outline's color can lie on the way between two of the picked colors (a blue-gray rule is about halfway
 * from navy to a pale gray) and was left out as their anti-aliased edge, so the outline was traced in the colors
 * around it, or not at all (a cloud drawn in green on white with a 1.5 px blue-gray outline). But a blend is where
 * its two colors meet: here a color left out that way is picked, while there is room, when under APART_BESIDE of
 * its pixels have both colors it is a blend of (by the color each pixel is nearest, but its own) within two pixels
 * (`reach` at a time) of them. At most APART_TRIED
 * are measured, heaviest first. On that cloud, the outline's color had 6–12% of its pixels beside navy and the
 * case's gray; an anti-aliased edge has nearly all of them.
 */
function apartBlends(rgba: ArrayLike<number>, w: number, reach: number, aside: { rgb: Rgb; lab: Rgb }[], picked: { lab: Rgb; rgb: Rgb }[], room: number, minDistance: number) {
  const n = rgba.length >> 2
  const h = Math.floor(n / w)
  const labs = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    // Often the pixel before's color again.
    if (i > 0 && rgba[i * 4] === rgba[i * 4 - 4] && rgba[i * 4 + 1] === rgba[i * 4 - 3] && rgba[i * 4 + 2] === rgba[i * 4 - 2]) labs.copyWithin(i * 3, i * 3 - 3, i * 3)
    else oklabInto(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], labs, i * 3)
  }
  const near = (i: number, lab: Rgb) => hypot3(labs[i * 3] - lab[0], labs[i * 3 + 1] - lab[1], labs[i * 3 + 2] - lab[2]) < minDistance / 2
  // Each pixel's nearest picked color: a blend's two colors, noisy or not, are each nearest to themselves. Worked
  // out when a window asks for it: most pixels are near no color left aside.
  const nearest = new Int8Array(n).fill(-1)
  const nearestOf = (i: number) => {
    if (nearest[i] >= 0) return nearest[i]
    let best = Infinity
    let at = 0
    for (let k = 0; k < picked.length; k++) {
      const q = picked[k].lab
      const d = hypot3(labs[i * 3] - q[0], labs[i * 3 + 1] - q[1], labs[i * 3 + 2] - q[2])
      if (d < best) (best = d), (at = k)
    }
    return (nearest[i] = at)
  }
  const r = 2 * reach
  const out: { lab: Rgb; rgb: Rgb }[] = []
  for (const it of aside.slice(0, APART_TRIED)) {
    if (out.length >= room) break
    if (![...picked, ...out].every((p) => distance(p.lab, it.lab) >= minDistance) || !standsApart(it.rgb, [...picked, ...out])) continue
    const pairs = blendPairs(it.rgb, it.lab, picked, minDistance)
    let own = 0
    const beside = new Int32Array(pairs.length)
    // Read many times over by the windows below, so worked out once for each pixel.
    const like = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (near(i, it.lab)) like[i] = 1
    const seen = new Uint8Array(picked.length)
    for (let y = r; y < h - r; y++)
      for (let x = r; x < w - r; x++) {
        const i = y * w + x
        if (!like[i]) continue
        own++
        seen.fill(0)
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const j = i + dy * w + dx
            if (!like[j]) seen[nearestOf(j)] = 1
          }
        pairs.forEach(([a, b], k) => {
          if (seen[a] && seen[b]) beside[k]++
        })
      }
    if (own && beside.every((c) => c < APART_BESIDE * own)) out.push({ lab: it.lab, rgb: it.rgb })
  }
  return out
}
/** See apartBlends. */
const APART_BESIDE = 0.3
const APART_TRIED = 4

/** The pairs of picked colors (indexes) that `rgb` is a blend of, as `isBlend` judges one. */
function blendPairs(rgb: Rgb, lab: Rgb, picked: { rgb: Rgb }[], tolerance: number) {
  const pairs: [number, number][] = []
  for (let i = 0; i < picked.length; i++)
    for (let j = i + 1; j < picked.length; j++) if (isBlend(rgb, lab, [picked[i], picked[j]], tolerance)) pairs.push([i, j])
  return pairs
}

/**
 * Small details: in flat art, once the rest is picked and while there is room under the cap, a color under minDetail,
 * down to this share of it, is added when at least SMALL_SOLID of it is solid, it isn't a blend of two colors picked
 * and it stands minDistance and SOLID_APART from each. On a drawing two thirds white paper, a donut's purple
 * sprinkles (0.044% of the image, 0.46 solid) and a robot's red mouth (0.032%, 0.63) fell under minDetail and were
 * drawn pink; the blends and ringing at those shares there were 0 to 0.003 solid.
 */
const SMALL_DETAIL = 0.25
const SMALL_SOLID = 0.3

/** Below this share of flat pixels, a colour is an edge's, not a fill's. */
const EDGE_FLAT = 0.05
/**
 * But only below this share of the image: 1 px grey rules or a dithered fill
 * are never flat either, and at 8% of a logo they are a colour of their own.
 */
const EDGE_SHARE = 0.02

/**
 * A colour is a fill, not an edge, when at least this share of its pixels are
 * solid (see solidBins). On a screen-printed poster (noisy, half its pixels
 * flat) its anti-aliased edge blends measured 0 to 0.03 solid, its 1-3 px hair
 * shading band 0.31 and the mouth 0.69.
 */
const EDGE_SOLID = 0.15
/**
 * …and it is this far (0–255, all channels together) from every colour picked.
 * OKLab stretches near black: a smudge of #0b0000 on black, which nobody can
 * see, is 0.07 from it, and traced as a third colour of a black-and-white image.
 */
const SOLID_APART = 24
/** A solid fill takes a waiting blend's place under the cap only if it weighs at least this much of it (a red dress beside rain blends: 0.95). */
const BUMP_WEIGHT = 0.5
/** A blend with less solid than this is picked after the rest (the girl's skin was 0.87 solid, the rain's blend beside it 0.14). */
const LATER_SOLID = 0.5
/**
 * How near (OKLab) a solid pixel's four neighbours are to it: past print or
 * JPEG noise, short of an edge's step. In an image enlarged `scale` times the
 * neighbours are that many pixels away, one pixel of the image at its own
 * size: enlarging with a blur gives a faint 1 px line a smooth, flat crest,
 * solid by the pixel beside it (a dark ring left on a black-and-white image
 * traced as a third colour).
 */
const SOLID_STEP = 0.04
/** A slope's every step is at least this far (OKLab) the same way. */
const RAMP_STEP = 0.002

/**
 * Pixels binned at 5 bits per channel (a 15-bit key), with each bin's colour
 * sums for its true mean. Typed arrays, not a Map: with the flat pass this
 * took a third less time on a 2048 px logo. `keys`
 * lists the used bins in the order first seen, as a Map would iterate them.
 */
function histogram(rgba: ArrayLike<number>) {
  const n = new Uint32Array(32768)
  const sum = new Float64Array(32768 * 3)
  const keys: number[] = []
  const bins = {
    n,
    keys,
    total: 0,
    add(i: number) {
      const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)
      if (!n[key]++) keys.push(key)
      sum[key * 3] += rgba[i]
      sum[key * 3 + 1] += rgba[i + 1]
      sum[key * 3 + 2] += rgba[i + 2]
      bins.total++
    },
    mean: (key: number): Rgb => [sum[key * 3] / n[key], sum[key * 3 + 1] / n[key], sum[key * 3 + 2] / n[key]],
  }
  return bins
}
type Histogram = ReturnType<typeof histogram>

/**
 * The image's flat pixels, binned as peakPalette bins them. A pixel is flat
 * when its four neighbours are within 8 of it in every channel: inside a fill,
 * never on an anti-aliased edge or in JPEG ringing.
 */
function* flatBins(rgba: ArrayLike<number>, w: number): Pauses<Histogram> {
  const h = Math.floor(rgba.length / 4 / w)
  const bins = histogram(rgba)
  // Each neighbouring pair compared once: whether a pixel is near the one to
  // its right (bit 1) and below (bit 2), both opaque.
  const near = new Uint8Array(w * h)
  const close = (i: number, j: number) =>
    rgba[i + 3] >= 128 && rgba[j + 3] >= 128 && Math.abs(rgba[i] - rgba[j]) <= 8 && Math.abs(rgba[i + 1] - rgba[j + 1]) <= 8 && Math.abs(rgba[i + 2] - rgba[j + 2]) <= 8
  yield* rows(0, h, (y) => {
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      near[p] = (x < w - 1 && close(p * 4, p * 4 + 4) ? 1 : 0) | (y < h - 1 && close(p * 4, (p + w) * 4) ? 2 : 0)
    }
  })
  yield* rows(1, h - 1, (y) => {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x
      if ((near[p] & 3) === 3 && near[p - 1] & 1 && near[p - w] & 2) bins.add(p * 4)
    }
  })
  return bins
}

/**
 * The image's solid pixels, binned as peakPalette bins them: a pixel is solid
 * when its four neighbours (`reach` px away) are within SOLID_STEP of it in OKLab. That's
 * flatBins' test for noisy art: a print's grain or JPEG noise unflattens a
 * fill there (8 levels a channel), but a 1-2 px anti-aliased edge, a step of
 * a tenth or more from each side, is never solid.
 */
function* solidBins(rgba: ArrayLike<number>, w: number, reach: number): Pauses<Histogram> {
  const h = Math.floor(rgba.length / 4 / w)
  const lab = new Float32Array(w * h * 3)
  yield* spans(w * h, (from, to) => labsInto(rgba, lab, from, to))
  const bins = histogram(rgba)
  yield* rows(reach, h - reach, (y) => solidRow(rgba, lab, w, h, reach, y, bins))
  return bins
}

/** Each pixel's OKLab from `from` to `to`, into `lab`: a run of one color (most of flat art) is converted once. */
function labsInto(rgba: ArrayLike<number>, lab: Float32Array, from: number, to: number) {
  for (let p = from; p < to; p++) {
    const i = p * 4
    if (p > from && rgba[i] === rgba[i - 4] && rgba[i + 1] === rgba[i - 3] && rgba[i + 2] === rgba[i - 2]) lab.copyWithin(p * 3, p * 3 - 3, p * 3)
    else oklabInto(rgba[i], rgba[i + 1], rgba[i + 2], lab, p * 3)
  }
}

/** Row `y`'s solid pixels, into `bins` (see `solidBins`). A plain function (see pause.ts). */
function solidRow(rgba: ArrayLike<number>, lab: Float32Array, w: number, h: number, reach: number, y: number, bins: Histogram) {
  const step2 = SOLID_STEP * SOLID_STEP
  const near = (p: number, q: number) =>
    rgba[q * 4 + 3] >= 128 && (lab[p * 3] - lab[q * 3]) ** 2 + (lab[p * 3 + 1] - lab[q * 3 + 1]) ** 2 + (lab[p * 3 + 2] - lab[q * 3 + 2]) ** 2 <= step2
  const same = (q: number, r: number) => lab[q * 3] === lab[r * 3] && lab[q * 3 + 1] === lab[r * 3 + 1] && lab[q * 3 + 2] === lab[r * 3 + 2]
  for (let x = reach; x < w - reach; x++) {
    const p = y * w + x
    if (!(rgba[p * 4 + 3] >= 128 && near(p, p - reach) && near(p, p + reach) && near(p, p - reach * w) && near(p, p + reach * w))) continue
    // The same color either side both ways (inside a flat fill): no slope, so no ramp.
    if ((same(p + reach, p - reach) && same(p + reach * w, p - reach * w)) || !ramp(x, y)) bins.add(p * 4)
  }

  /**
   * On a slope: the colour keeps changing the same way over five samples (two each side, `reach` apart)
   * along whichever of x and y it changes more. That is the soft edge of a blurred image, whose bands
   * pass for solid by their neighbours alone; grain steps both ways (5 samples run one way 1 time in 60).
   */
  function ramp(x: number, y: number): boolean {
    const p = y * w + x
    const diff = (q: number, r: number, c: number) => lab[q * 3 + c] - lab[r * 3 + c]
    const span = (o: number) => diff(p + o, p - o, 0) ** 2 + diff(p + o, p - o, 1) ** 2 + diff(p + o, p - o, 2) ** 2
    const alongX = span(reach) >= span(reach * w)
    if (alongX ? x < 2 * reach || x >= w - 2 * reach : y < 2 * reach || y >= h - 2 * reach) return false
    const o = alongX ? reach : reach * w
    const d0 = diff(p + o, p - o, 0)
    const d1 = diff(p + o, p - o, 1)
    const d2 = diff(p + o, p - o, 2)
    const least = RAMP_STEP * hypot3(d0, d1, d2)
    for (let k = -2; k < 2; k++) {
      const a = p + k * o
      if (diff(a + o, a, 0) * d0 + diff(a + o, a, 1) * d1 + diff(a + o, a, 2) * d2 <= least) return false
    }
    return true
  }
}

/**
 * Each item's weight (the pixels of every bin within `radius` of it in OKLab)
 * and flat weight, and whether it is a local peak (no bin within
 * `radius` has more). A grid of `radius` cells keeps it near linear.
 */
function weigh<T extends { n: number; flat: number; lab: Rgb; weight: number; flatWeight: number; peak: boolean; solid?: number; solidWeight?: number }>(items: T[], radius: number) {
  radius = Math.max(radius, 1e-3) // a zero radius would make every grid cell infinite
  const cell = (v: number) => Math.floor(v / radius)
  // One number a cell: OKLab runs from -0.5 to 1 at the widest, so no cell is 2,000 from the middle.
  const key = (i: number, j: number, k: number) => ((i + 2048) * 4096 + j + 2048) * 4096 + k + 2048
  const grid = new Map<number, T[]>()
  for (const it of items) {
    const k = key(cell(it.lab[0]), cell(it.lab[1]), cell(it.lab[2]))
    const list = grid.get(k)
    if (list) list.push(it)
    else grid.set(k, [it])
  }
  for (const it of items) {
    const [cl, ca, cb] = it.lab.map(cell)
    for (let i = cl - 1; i <= cl + 1; i++)
      for (let j = ca - 1; j <= ca + 1; j++)
        for (let k = cb - 1; k <= cb + 1; k++)
          for (const o of grid.get(key(i, j, k)) ?? [])
            if (distance(o.lab, it.lab) <= radius) {
              it.weight += o.n
              it.flatWeight += o.flat
              if (it.solidWeight !== undefined) it.solidWeight += o.solid ?? 0
              if (o.n > it.n) it.peak = false
            }
  }
}

/**
 * Pale tints: flat colours at least `minTint` from every colour picked, each
 * flat over at least `minFlat` of the image, heaviest first. On a
 * sinking-ship illustration (blue outlines on white, the ship and moon filled
 * with pale blues) this found the three fills and nothing else.
 */
/**
 * Tints are pale (OKLab lightness): a photo's smooth sky or skin is flat too,
 * and its dark shades filled Illustration's 16 colours with near-copies that
 * doubled the SVG. The fills tints exist for are light washes behind ink.
 */
const TINT_LIGHTNESS = 0.85
/**
 * A tint with this share of the image flat takes its place in the walk, by
 * weight, instead of waiting for room left under the cap. A blue jay's
 * off-white belly (2.7% of the image, 0.05 from its cream page) waited behind
 * every detail: at 8 colours it traced as the page, and at 10 as the pale
 * blue that had just been added, which was by then the nearest.
 */
const MAJOR_TINT = 0.003

function flatTints(flat: Histogram, opaque: number, picked: { lab: Rgb }[], room: number, minTint: number, minFlat: number) {
  // As in the main walk, but over flat pixels only, and closer together.
  const items = flat.keys.map((key) => {
    const rgb = flat.mean(key)
    return { n: flat.n[key], flat: flat.n[key], rgb, lab: oklab(rgb), weight: 0, flatWeight: 0, peak: true }
  })
  weigh(items, minTint / 2)
  const out: { lab: Rgb; rgb: Rgb }[] = []
  const tint = (it: (typeof items)[number]) => it.peak && it.lab[0] >= TINT_LIGHTNESS && it.weight >= minFlat * opaque
  for (const it of items.filter(tint).sort((a, b) => b.weight - a.weight)) {
    if (out.length >= room) break
    if ([...picked, ...out].every((p) => distance(p.lab, it.lab) >= minTint)) out.push({ lab: it.lab, rgb: it.rgb })
  }
  return out
}

/**
 * Close fills are for flat art: at least this share of its pixels flat. The
 * truck logo is 0.92 flat, the score's shaded fixture 0.96; photos are 0.52 to
 * 0.73, and there they only added shades, which grew Illustration's SVG of
 * them by up to half.
 */
const FLAT_ART = 0.8

/**
 * Close fills: flat colours left out because they sit within `minDistance` of
 * a picked one. A truck logo's neutral-grey grille bars and tyre treads were
 * 0.057 from its blue-grey cab, so they traced as the cab, flecked with navy
 * where their shading fell nearer that. Only flat pixels count, so
 * anti-aliased edges and JPEG ringing can't raise a colour here, and only
 * while there's room under the cap: clean art, whose fills are all picked
 * already, leaves nothing over.
 *
 * Each round weighs the flat pixels still more than `radius` from every
 * colour picked, and takes the mean of the heaviest spot (the pixels within
 * `radius` of one bin) if it covers `minShare` of the image. A smooth ramp (a
 * photo's dark shading) is flat too, and its in-between shades would only
 * band it into near-copies, so a spot on the line through two picked colours
 * near it is passed over (see inRamp): the truck's grey lies off to the side
 * of the cab's blue-grey, not on from it.
 */
const RAMP_SPAN = 6
/** A floor on a close fill's share, whatever minShare is: at 0, JPEG noise inside fills would fill the cap. */
const CLOSE_MIN_SHARE = 0.001
const RAMP_TOLERANCE = 0.012
/** A spot on a ramp's line is a fill of its own if the flat pixels halfway to each end (within PEAK_REACH, OKLab) are under this share of its own. */
const VALLEY = 0.5
const PEAK_REACH = 0.015
/**
 * Closer fills: a second round of close fills at this radius (OKLab), each kept only if the flat pixels halfway to
 * the nearest colour picked are under VALLEY of either's own. A still life's light leaves (#8c9a35, 1.6% of it)
 * were 0.035 from its stems' green, just inside a close fill's reach, and traced in the stems' bluer green with
 * their shaded halves in blotches; a lighthouse's two reds are 0.02 apart. Noise inside one fill has no valley.
 */
const CLOSER = 0.02

/**
 * Small close fills: a third round at a close fill's radius for fills down to this share of the image, each kept
 * only with the same valley as a closer one. A still life's soil (#4b3b1d, 0.14% of it, half of that flat) is 0.067
 * from its darkest green, just inside the distinct-colour distance and under a close fill's share, and was drawn
 * dark green. Each also stands SOLID_APART from every colour picked: OKLab stretches near black, and a smudge of
 * #0b0000 left on a black and white image became its third ink (`npm run verify` thresholds an image and counts its inks).
 */
const SMALL_SHARE = 0.0005

function* closeFills(flat: Histogram, opaque: number, picked: { lab: Rgb; rgb: Rgb }[], room: number, radius: number, minShare: number, wider = 0, apart = false): Pauses<{ lab: Rgb; rgb: Rgb }[]> {
  // A closer round (see CLOSER) looks for ramps as far as the round before it did.
  const parted = wider > 0
  const bins = flat.keys.map((key) => {
    const rgb = flat.mean(key)
    return { key, n: flat.n[key], flat: 0, rgb, lab: oklab(rgb), weight: 0, flatWeight: 0, peak: true }
  })
  const out: { lab: Rgb; rgb: Rgb }[] = []
  const passed = new Set<number>()
  // Each round adds a colour or passes a spot over, so `left` shrinks every round.
  while (out.length < room) {
    yield
    const all = [...picked, ...out]
    // Pale ones are left to flatTints, which picks them closer still.
    const left = bins.filter((b) => !passed.has(b.key) && b.lab[0] < TINT_LIGHTNESS && all.every((p) => distance(p.lab, b.lab) > radius))
    for (const b of left) b.weight = 0
    weigh(left, radius)
    let best: (typeof bins)[number] | undefined
    for (const b of left) if (!best || b.weight > best.weight) best = b
    if (!best || best.weight < minShare * opaque) break
    const spot = left.filter((o) => distance(o.lab, best.lab) <= radius)
    const sum: Rgb = [0, 0, 0]
    let n = 0
    for (const o of spot) {
      for (let k = 0; k < 3; k++) sum[k] += o.rgb[k] * o.n
      n += o.n
    }
    const rgb: Rgb = [sum[0] / n, sum[1] / n, sum[2] / n]
    const lab = oklab(rgb)
    // The spot's mean can fall back inside a picked colour's reach (spots needn't be round), or be a ramp's shade.
    const ramp = inRamp(rgb, lab, all, RAMP_TOLERANCE, RAMP_SPAN * Math.max(radius, wider))
    // A ramp has every shade between its ends, about as much of each. A fill that only happens to lie on the line
    // between two others stands alone: halfway to either there is next to nothing. An olive leaf between a
    // light green and a dark green one (2% of a still life) was passed over as their ramp, and traced in
    // blotches of both.
    const flatAt = (c: Rgb, reach = PEAK_REACH) => {
      const at = oklab(c)
      let n = 0
      for (const b of bins) if (distance(b.lab, at) <= reach) n += b.n
      return n
    }
    const alone = ramp && ramp.every((end) => flatAt([0, 1, 2].map((k) => (end[k] + rgb[k]) / 2) as Rgb) < VALLEY * flatAt(rgb))
    // Closer than a close fill: only with a valley between it and the nearest colour picked, each end counted
    // within a quarter of the way to the other.
    let own = true
    if (parted) {
      let nearest = all[0]
      for (const p of all) if (distance(p.lab, lab) < distance(nearest.lab, lab)) nearest = p
      const reach = distance(nearest.lab, lab) / 4
      own = flatAt([0, 1, 2].map((k) => (nearest.rgb[k] + rgb[k]) / 2) as Rgb, reach) < VALLEY * Math.min(flatAt(rgb, reach), flatAt(nearest.rgb, reach))
    }
    // A small one stands as far from every colour picked as a solid detail must (see SOLID_APART).
    if (own && apart && !standsApart(rgb, all)) own = false
    if (!own || (ramp && !alone) || !all.every((p) => distance(p.lab, lab) > radius)) for (const o of spot) passed.add(o.key)
    else out.push({ rgb, lab })
  }
  return out
}

/**
 * Whether a colour lies on the line through two picked colours that are within
 * `span` of it and of each other (those two, or null), between them or up to their spacing beyond
 * either (a ramp runs on past its last peak), within `tolerance`. A gradient's
 * shades sit on that line almost exactly (0.002 on the score's shaded fixture);
 * the truck's grey was 0.021 off it.
 */
function inRamp(rgb: Rgb, lab: Rgb, picked: { rgb: Rgb; lab: Rgb }[], tolerance: number, span: number): [Rgb, Rgb] | null {
  const near = picked.filter((p) => distance(p.lab, lab) <= span)
  for (let i = 0; i < near.length; i++)
    for (let j = i + 1; j < near.length; j++) {
      const a = near[i].rgb
      const b = near[j].rgb
      // Only near pairs: lines between far colours pass near everything. The
      // truck's grey is 0.010 from the line between its cab and its orange trim.
      if (distance(near[i].lab, near[j].lab) > span) continue
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
      if (!len) continue
      const t = Math.min(2, Math.max(-1, ((rgb[0] - a[0]) * d[0] + (rgb[1] - a[1]) * d[1] + (rgb[2] - a[2]) * d[2]) / len))
      const mix: Rgb = [0, 1, 2].map((k) => Math.min(255, Math.max(0, a[k] + t * d[k]))) as Rgb
      if (distance(oklab(mix), lab) < tolerance) return [a, b]
    }
  return null
}

/** Whether a color stands SOLID_APART (0–255, all channels together) from every color picked. */
function standsApart(rgb: Rgb, picked: { rgb: Rgb }[]) {
  return picked.every((p) => hypot3(p.rgb[0] - rgb[0], p.rgb[1] - rgb[1], p.rgb[2] - rgb[2]) >= SOLID_APART)
}

/**
 * Whether a colour lies near the line between two picked colours, mixed as a
 * renderer mixes them (in sRGB): the nearest mix is within `tolerance` (OKLab).
 */
function isBlend(rgb: Rgb, lab: Rgb, picked: { rgb: Rgb }[], tolerance: number) {
  for (let i = 0; i < picked.length; i++)
    for (let j = i + 1; j < picked.length; j++) {
      const a = picked[i].rgb
      const b = picked[j].rgb
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
      if (!len) continue
      const t = Math.min(1, Math.max(0, ((rgb[0] - a[0]) * d[0] + (rgb[1] - a[1]) * d[1] + (rgb[2] - a[2]) * d[2]) / len))
      if (distance(oklab([a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2]]), lab) < tolerance) return true
    }
  return false
}

/** A dark line's middle is darker by this (0–255 lightness) than the picture this far (px, times `scale`) to both its sides. */
const INK_DEEP = 40
const INK_OUT = 2.5
/** A line ink stands this far (OKLab) from every color picked, and its pixels lie within INK_SAME of it. */
const INK_APART = 0.1
const INK_SAME = 0.06
/** It is the middle of this many px of line at least (times `scale`), and of this share of the picture. */
const INK_RUN = 120
const INK_SHARE = 0.0001
/** At most this many are added. */
const INK_MOST = 2

/**
 * The inks of thin drawn lines that the palette has no color for. A painted outline a pixel or two wide is too little
 * of a picture to be a peak of its own and has no solid inside, so a film poster's dark brown face lines were traced
 * in the nearest colors picked: navy on the mouth, the hair's brown beside the cheek, nothing where they were
 * faintest. Here the middles of dark lines are collected (each darker than the picture a few px to both its sides)
 * and the commonest color among those far from every color picked, when it runs long enough and isn't a blend of
 * two picked colors, is returned, to be added while there is room under the cap.
 */
export function lineInks(rgba: ArrayLike<number>, width: number, palette: string[], scale = 1): string[] {
  const n = Math.floor(rgba.length / 4)
  const height = Math.floor(n / width)
  const out = Math.max(2, Math.round(INK_OUT * scale))
  const lum = new Float32Array(n)
  for (let i = 0; i < n; i++) lum[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  const picked = palette.map((hex) => {
    const rgb = hexToRgb(hex)
    return { rgb, lab: oklab(rgb) }
  })
  // The middles: a lightness minimum across the line, well below both sides, in a color no picked color is near.
  const found: { rgb: Rgb; lab: Rgb }[] = []
  const steps = [1, width, width + 1, width - 1]
  for (let y = out; y < height - out; y++)
    for (let x = out; x < width - out; x++) {
      const i = y * width + x
      if (rgba[i * 4 + 3] < 128) continue
      const v = lum[i]
      let middle = false
      for (const step of steps) if (v <= lum[i - step] && v <= lum[i + step] && lum[i - out * step] - v >= INK_DEEP && lum[i + out * step] - v >= INK_DEEP) middle = true
      if (!middle) continue
      const rgb: Rgb = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]
      const lab = oklab(rgb)
      if (picked.every((p) => distance(p.lab, lab) >= INK_APART)) found.push({ rgb, lab })
    }
  const inks: string[] = []
  const least = Math.max(INK_RUN * scale, INK_SHARE * n)
  let left = found
  while (inks.length < INK_MOST && left.length >= least) {
    // The commonest color among them: the 4-bit bin with the most, then everything within INK_SAME of its mean.
    const bins = new Map<number, { n: number; sum: Rgb }>()
    for (const { rgb } of left) {
      const key = ((rgb[0] >> 4) << 8) | ((rgb[1] >> 4) << 4) | (rgb[2] >> 4)
      const bin = bins.get(key) ?? { n: 0, sum: [0, 0, 0] }
      bin.n++
      for (let c = 0; c < 3; c++) bin.sum[c] += rgb[c]
      bins.set(key, bin)
    }
    const top = [...bins.values()].reduce((a, b) => (b.n > a.n ? b : a))
    const center = oklab([top.sum[0] / top.n, top.sum[1] / top.n, top.sum[2] / top.n])
    const same = left.filter((f) => distance(f.lab, center) < INK_SAME)
    if (same.length < least) break
    const rgb: Rgb = [0, 0, 0]
    for (const f of same) for (let c = 0; c < 3; c++) rgb[c] += f.rgb[c] / same.length
    const lab = oklab(rgb)
    const all = [...picked, ...inks.map((hex) => ({ rgb: hexToRgb(hex), lab: oklab(hexToRgb(hex)) }))]
    if (all.every((p) => distance(p.lab, lab) >= INK_APART) && !isBlend(rgb, lab, all, INK_SAME)) inks.push(toHex(rgb))
    left = left.filter((f) => distance(f.lab, center) >= INK_SAME)
  }
  return inks
}

export function oklab([r, g, b]: Rgb): Rgb {
  const out: Rgb = [0, 0, 0]
  oklabInto(r, g, b, out, 0)
  return out
}

/**
 * `oklab`, written into `out` at `at` instead of returned: the per-pixel loops
 * call it hundreds of thousands of times a trace, and a fresh array for each
 * was a good part of its cost. Same arithmetic, so the same numbers.
 */
export function oklabInto(r: number, g: number, b: number, out: { [i: number]: number }, at: number) {
  // A pixel's color, not a mix of two: a trace converts the same ones over and over, one pass after another.
  if ((r & 255) === r && (g & 255) === g && (b & 255) === b) {
    const key = (r << 16) | (g << 8) | b
    const slot = (key ^ (key >> 9)) & (LAB_SLOTS - 1)
    if (LAB_KEYS[slot] !== key) {
      LAB_KEYS[slot] = key
      convert(r, g, b, LAB_KEPT, slot * 3)
    }
    out[at] = LAB_KEPT[slot * 3]
    out[at + 1] = LAB_KEPT[slot * 3 + 1]
    out[at + 2] = LAB_KEPT[slot * 3 + 2]
  } else convert(r, g, b, out, at)
}

/** The last color each slot held (-1: none yet) and its OKLab, for `oklabInto`: a fixed 2 MB. */
const LAB_SLOTS = 1 << 16
const LAB_KEYS = new Int32Array(LAB_SLOTS).fill(-1)
const LAB_KEPT = new Float64Array(LAB_SLOTS * 3)

function convert(r: number, g: number, b: number, out: { [i: number]: number }, at: number) {
  const lr = lin(r)
  const lg = lin(g)
  const lb = lin(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  out[at] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  out[at + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  out[at + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
}

const linear = (c: number) => {
  c /= 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/**
 * sRGB to linear light, from a table at 1/16 steps: labelling reads hundreds of
 * mixes per in-between colour (every pair of a 24-colour palette), and the
 * power was half its time. Interpolated, it is within 1e-7 of the formula.
 */
const LIN_STEPS = 16
const LIN = Float64Array.from({ length: 255 * LIN_STEPS + 2 }, (_, i) => linear(i / LIN_STEPS))
function lin(c: number) {
  if (!(c > 0)) return 0
  if (c >= 255) return linear(c)
  const x = c * LIN_STEPS
  const i = Math.floor(x)
  return LIN[i] + (LIN[i + 1] - LIN[i]) * (x - i)
}

/**
 * A photo's palette: `maxColors` colours that best summarise it, by k-means in
 * OKLab (so the clusters are perceptual, not RGB boxes).
 *
 * It clusters a 5-bit-per-channel histogram, each bin weighted by its pixel
 * count, rather than the pixels themselves: the same answer to within a bin,
 * at a fraction of the work. It's deterministic: the first centre is the most
 * common colour, and each next one is the colour farthest from those chosen,
 * weighted by how common it is (k-means++ without the dice), so a photo traces
 * the same way every time. Each colour returned is the true mean of the pixels
 * in its cluster, most common first. `maxColors` is rounded and taken as at
 * least 1 (so 0 or NaN gives one colour); fewer come back when the image has
 * fewer distinct colours, and none when every pixel is transparent.
 */
export function quantizePalette(rgba: ArrayLike<number>, maxColors: number, options: { iterations?: number } = {}): string[] {
  return finish(quantizePaletteSteps(rgba, maxColors, options))
}

/** `quantizePalette` as steps (see pause.ts). */
export function* quantizePaletteSteps(rgba: ArrayLike<number>, maxColors: number, { iterations = 16 }: { iterations?: number } = {}): Pauses<string[]> {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
  yield* spans(rgba.length >> 2, (from, to) => {
    for (let i = from * 4; i < to * 4; i += 4) {
      if (rgba[i + 3] < 128) continue
      const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)
      const bin = bins.get(key)
      if (bin) {
        bin.n++
        bin.r += rgba[i]
        bin.g += rgba[i + 1]
        bin.b += rgba[i + 2]
      } else bins.set(key, { n: 1, r: rgba[i], g: rgba[i + 1], b: rgba[i + 2] })
    }
  })
  const points = [...bins.values()]
    .sort((a, b) => b.n - a.n)
    .map((bin) => {
      const rgb: Rgb = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n]
      return { n: bin.n, rgb, lab: oklab(rgb) }
    })
  const k = Math.min(Number.isFinite(maxColors) ? Math.max(1, Math.round(maxColors)) : 1, points.length)
  if (!k) return []

  // Seeds: the most common colour, then repeatedly the farthest (count × distance²).
  const centres: Rgb[] = [points[0].lab]
  const nearest = points.map((p) => distance2(p.lab, centres[0]))
  while (centres.length < k) {
    yield
    let best = 0
    let bestScore = -1
    points.forEach((p, i) => {
      const score = p.n * nearest[i]
      if (score > bestScore) {
        bestScore = score
        best = i
      }
    })
    if (bestScore <= 0) break // fewer distinct colours than asked for
    centres.push(points[best].lab)
    points.forEach((p, i) => (nearest[i] = Math.min(nearest[i], distance2(p.lab, points[best].lab))))
  }

  // Lloyd iterations, weighted by count.
  const assign = new Int32Array(points.length)
  for (let it = 0; it < iterations; it++) {
    yield
    let moved = false
    points.forEach((p, i) => {
      let best = 0
      let bestD = Infinity
      centres.forEach((c, j) => {
        const d = distance2(p.lab, c)
        if (d < bestD) {
          bestD = d
          best = j
        }
      })
      if (assign[i] !== best || it === 0) moved = true
      assign[i] = best
    })
    const sums = centres.map(() => ({ n: 0, l: 0, a: 0, b: 0 }))
    points.forEach((p, i) => {
      const s = sums[assign[i]]
      s.n += p.n
      s.l += p.lab[0] * p.n
      s.a += p.lab[1] * p.n
      s.b += p.lab[2] * p.n
    })
    sums.forEach((s, j) => {
      if (s.n) centres[j] = [s.l / s.n, s.a / s.n, s.b / s.n]
    })
    if (!moved) break
  }

  // Report each cluster as the mean RGB of its pixels (a blend of the photo's colours, not a
  // drift towards a neighbour cluster).
  const out = centres.map(() => ({ n: 0, r: 0, g: 0, b: 0 }))
  points.forEach((p, i) => {
    const o = out[assign[i]]
    o.n += p.n
    o.r += p.rgb[0] * p.n
    o.g += p.rgb[1] * p.n
    o.b += p.rgb[2] * p.n
  })
  const hexes = out
    .filter((o) => o.n)
    .sort((a, b) => b.n - a.n)
    .map((o) => toHex([o.r / o.n, o.g / o.n, o.b / o.n]))
  return [...new Set(hexes)]
}

const distance2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

const distance = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])

export const toHex = (rgb: Rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

/**
 * Pixel art's palette: its colours exactly, most-used first. Pixel art has a
 * handful of deliberate colours, and a one-pixel eye matters as much as the
 * sky, so nothing is merged or dropped for being rare or close to another.
 * Beyond `maxColors` distinct colours (a photo picked as pixel art), the
 * rarest ones take their nearest kept colour when pixels are labelled.
 */
export function exactPalette(rgba: ArrayLike<number>, maxColors: number): string[] {
  return finish(exactPaletteSteps(rgba, maxColors))
}

/** `exactPalette` as steps (see pause.ts). */
export function* exactPaletteSteps(rgba: ArrayLike<number>, maxColors: number): Pauses<string[]> {
  const counts = new Map<number, number>()
  yield* spans(rgba.length >> 2, (from, to) => {
    for (let i = from * 4; i < to * 4; i += 4) {
      if (rgba[i + 3] < 128) continue
      const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  })
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, Math.max(1, maxColors))
    .map(([k]) => `#${k.toString(16).padStart(6, '0')}`)
}

const HEX6 = /^#[0-9a-f]{6}$/i
const HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i

/**
 * A color you give as '#rrggbb' or '#rgb' (any case), as '#rrggbb' in lower case: the form every trace compares and
 * writes colors in. Throws a clear Error for anything else ('red', 'rgb(…)', '#ffff', a number), instead of letting
 * it become NaN deep in a trace.
 */
export function normalizeHex(color: string): string {
  if (typeof color === 'string') {
    if (HEX6.test(color)) return color.toLowerCase()
    const m = HEX3.exec(color)
    if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase()
  }
  throw new Error(`Not a color: ${JSON.stringify(color)}. Use hex, as '#rrggbb' or '#rgb'.`)
}

/** '#rrggbb' (or '#rgb') as [r, g, b]. Throws for anything else (see `normalizeHex`). */
export const hexToRgb = (hex: string): Rgb => {
  const h = HEX6.test(hex) ? hex : normalizeHex(hex)
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
}
