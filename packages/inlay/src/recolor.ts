/**
 * Clean-up, by measured shade: a piece given the wrong one of two colors joins the region beside it of the same
 * shade (`joinSameShade`), and a shape whose shade lies off its palette color takes a color of its own (`ownShades`).
 */
import { hexToRgb, oklab, toHex, type Rgb } from './palette'
import { hypot3 } from './hypot'
import { finish, rows, type Pauses } from './pause'
import { components, RegionMap, VOID } from './regions'

/** A region's own shade is read from this many pixels or more. */
const SHADE_AREA = 16
/** A region is mislabelled when its shade lies this far (OKLab) from the palette color it was given. */
const SHADE_OFF = 0.025
/** Two regions are the same shade within this: under the closest two palette colors can be (`CLOSER` in palette.ts), so a ramp's bands stay apart. */
const SHADE_SAME = 0.02
/** Or within this, where both are mislabelled and each lies nearer the other's shade than its own color. */
const SHADE_BOTH = 0.03
/** And they share an edge at least this many pixels long. */
const SHADE_EDGE = 4

/**
 * A region drawn in a shade the palette lacks is labelled with the nearest colors, and noise decides which: one
 * length of it one color, the next another. A saucer's orange rim (#f08238, a strip 4 px wide and too small to be
 * picked) lay 0.045 from both a tan and a pink, and came out tan with a pink end; a thin branch between two greens
 * came out in pieces of both. The pixels say they are one thing: a region whose own shade (the mean of its inner
 * pixels) is SHADE_OFF or more from its color, and within SHADE_SAME of a larger region's beside it, joins that
 * region. Two pieces of it that are both mislabelled (the same rim's far end, 0.033 from a red and 0.025 from the
 * tan length beside it) agree less closely, each being a small sample: they join within SHADE_BOTH when each is
 * nearer the other's shade than its own color. Joined regions take the one of their colors that their shades lie
 * nearest, each weighed by its area (the red end was the larger piece, and tan the nearer color to both). A ramp's
 * bands each lie near their own color, so they stay. Flat art only. Whether any region joined another; `regions`
 * holds the drawn labels' regions as they are.
 */
export function joinSameShade(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], regions = new RegionMap(labels, w, h, (l) => drawn[l])): boolean {
  const n = w * h
  const { comp, compLabel, compArea } = regions.get()
  const nc = compLabel.length
  if (nc < 2) return false
  // Each region's shade: the mean of its pixels with no other region beside them, or of all of them where it is too thin to have enough.
  const inner = new Float64Array(nc * 3)
  const inners = new Int32Array(nc)
  const whole = new Float64Array(nc * 3)
  for (let i = 0; i < n; i++) {
    const c = comp[i]
    if (c === VOID || compArea[c] < SHADE_AREA) continue
    const r = rgba[i * 4]
    const g = rgba[i * 4 + 1]
    const b = rgba[i * 4 + 2]
    whole[c * 3] += r
    whole[c * 3 + 1] += g
    whole[c * 3 + 2] += b
    const x = i % w
    if (x === 0 || x === w - 1 || i < w || i >= n - w || comp[i - 1] !== c || comp[i + 1] !== c || comp[i - w] !== c || comp[i + w] !== c) continue
    inner[c * 3] += r
    inner[c * 3 + 1] += g
    inner[c * 3 + 2] += b
    inners[c]++
  }
  const shade: (Rgb | null)[] = []
  for (let c = 0; c < nc; c++) {
    if (compArea[c] < SHADE_AREA) shade.push(null)
    else if (inners[c] >= SHADE_AREA / 2) shade.push(oklab([inner[c * 3] / inners[c], inner[c * 3 + 1] / inners[c], inner[c * 3 + 2] / inners[c]]))
    else shade.push(oklab([whole[c * 3] / compArea[c], whole[c * 3 + 1] / compArea[c], whole[c * 3 + 2] / compArea[c]]))
  }
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  // The mislabelled ones: only their edges need counting.
  const off = new Uint8Array(nc)
  let any = false
  for (let c = 0; c < nc; c++) {
    const own = labs[compLabel[c]]
    const s = shade[c]
    if (own && s && dist(s, own) >= SHADE_OFF) off[c] = 1, (any = true)
  }
  if (!any) return false
  const edges = new Map<number, number>()
  const meet = (a: number, b: number) => {
    if (a === VOID || b === VOID || a === b || (!off[a] && !off[b])) return
    const key = a < b ? a * nc + b : b * nc + a
    edges.set(key, (edges.get(key) ?? 0) + 1)
  }
  for (let i = 0; i < n; i++) {
    if (i % w < w - 1) meet(comp[i], comp[i + 1])
    if (i + w < n) meet(comp[i], comp[i + w])
  }
  // Each mislabelled region to the larger one beside it that is nearest its shade.
  const into = new Int32Array(nc).fill(-1)
  const nearest = new Float64Array(nc).fill(Infinity)
  for (const [key, length] of edges) {
    if (length < SHADE_EDGE) continue
    const a = Math.floor(key / nc)
    const b = key % nc
    const small = compArea[a] <= compArea[b] ? a : b
    const large = small === a ? b : a
    const s = shade[small]
    const l = shade[large]
    if (!off[small] || !s || !l || compLabel[small] === compLabel[large]) continue
    const d = dist(s, l)
    const both = off[large] && d < SHADE_BOTH && d < dist(s, labs[compLabel[small]]!) && d < dist(l, labs[compLabel[large]]!)
    if ((d < SHADE_SAME || both) && d < nearest[small]) {
      nearest[small] = d
      into[small] = large
    }
  }
  // Joined regions are one group, in the one of its colors that its regions' shades lie nearest.
  const group = Array.from({ length: nc }, (_, c) => c)
  const root = (c: number) => {
    while (group[c] !== c) c = group[c]
    return c
  }
  for (let c = 0; c < nc; c++)
    if (into[c] >= 0) {
      const a = root(c)
      const b = root(into[c])
      if (a !== b) group[a] = b
    }
  const members = new Map<number, number[]>()
  for (let c = 0; c < nc; c++) {
    const r = root(c)
    if (r === c && into[c] < 0) continue
    const list = members.get(r)
    if (list) list.push(c)
    else members.set(r, [c])
  }
  const takes = new Map<number, number>()
  for (const [r, list] of members) {
    if (!list.includes(r)) list.push(r)
    let best = Infinity
    for (const m of list) {
      const lab = labs[compLabel[m]]
      if (!lab) continue
      let cost = 0
      for (const k of list) if (shade[k]) cost += compArea[k] * dist(shade[k]!, lab)
      if (cost < best) (best = cost), takes.set(r, compLabel[m])
    }
  }
  if (!takes.size) return false
  for (let i = 0; i < n; i++) {
    if (comp[i] === VOID) continue
    const to = takes.get(root(comp[i]))
    if (to !== undefined) labels[i] = to
  }
  return true
}

/** A region is measured where it is this deep: pixels with nothing but the region for 2 pixels around, clear of the blend at its edge. */
const OWN_DEEP = 2
/** And from this many such pixels: fewer, and their mean says little. */
const OWN_INNER = 24
/** A region whose measured shade lies this far (OKLab) from the color it was given is drawn in the wrong color. */
const OWN_OFF = 0.015
/** Regions whose measured shades lie within this of each other share one new color. */
const OWN_SAME = 0.02
/** A new color covers at least this share of the image: smaller, and it is a patch, not a shape's color. */
const OWN_SHARE = 0.001
/** A measured region is flat: its inner pixels stray no more than this (RGB, standard deviation over the three channels) from their mean. */
const OWN_SPREAD = 10
/** A region too thin to measure that deep is measured one pixel deep, from this many pixels, and only chooses between the colors there are. */
const OWN_THIN = 8

/**
 * Each shape in its own measured color. The palette is the histogram's peaks, and a shape whose shade has no peak of
 * its own is drawn in the nearest one: a still life's dark book cover (#204931) in its leaves' green (#2d4d29), the
 * leaves outside its window (#628155) in a bush's (#5b7d59), a tulip's shaded petal in the pot's orange, all near
 * enough to pass and all visibly off beside the original. Every region (4-connected, one label) that is flat
 * (OWN_SPREAD) is measured deep inside, clear of its edges' blends; those OWN_OFF or more from their color are grouped by
 * shade (OWN_SAME, largest first), and each group that covers OWN_SHARE of the image becomes a color, at most `most`
 * of them, largest first. Then every region of a color that some group left takes whichever is nearest its own shade,
 * the old color or one of those that came from it, so a leaf 0.014 off goes with its fellows 0.016 off, and a
 * piece too thin to measure deep goes by its pixels one deep. Regions of the labels `skip` names (gradients) and of
 * the pixels in `faint` are left alone. `mergedFrom` holds, for a pixel whose color you merged into another, the label it
 * had (-1 for the rest): regions are found and measured as they were before the merge, so a merged ink stays merged and
 * the shapes that had a color of their own keep it. Adds the new colors to `colors` and `drawn`, relabels in place and returns how
 * many it added.
 */
export function ownShades(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], most: number, skip?: (label: number) => boolean, faint?: Uint8Array | null, mergedFrom?: Int32Array | null): number {
  return finish(ownShadeSteps(labels, rgba, w, h, colors, drawn, most, skip, faint, mergedFrom))
}

/** `ownShades` as steps, pausing every row while it measures (see pause.ts). `regions` holds the drawn labels' regions as they are. */
export function* ownShadeSteps(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], most: number, skip?: (label: number) => boolean, faint?: Uint8Array | null, mergedFrom?: Int32Array | null, regions = new RegionMap(labels, w, h, (l) => drawn[l])): Pauses<number> {
  const n = w * h
  // Regions as they were before any merge of yours: a merged color's pixels are measured as the shapes they were, against the color they had.
  const { comp, compLabel: home, compArea } = mergedFrom ? components(labels.map((l, i) => (mergedFrom[i] >= 0 && !skip?.(l) ? mergedFrom[i] : l)), w, h, (l) => drawn[l]) : regions.get()
  const nc = home.length
  const left = new Uint8Array(nc)
  for (let c = 0; c < nc; c++) if (skip?.(home[c])) left[c] = 1
  if (faint) faintLeft(faint)
  const sum = new Float64Array(nc * 3)
  const sq = new Float64Array(nc)
  const inners = new Int32Array(nc)
  // One deep, for the regions too thin to have pixels OWN_DEEP deep.
  const thin = new Float64Array(nc * 3)
  const thins = new Int32Array(nc)
  yield* rows(1, h - 1, measureRow)
  return pick()

  // The loops, in plain functions (see pause.ts).

  function faintLeft(faint: Uint8Array) {
    for (let i = 0; i < n; i++) if (faint[i] && comp[i] !== VOID) left[comp[i]] = 1
  }

  function measureRow(y: number) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const c = comp[i]
      if (c === VOID || left[c] || compArea[c] < OWN_THIN || comp[i - 1] !== c || comp[i + 1] !== c || comp[i - w] !== c || comp[i + w] !== c) continue
      const r = rgba[i * 4]
      const g = rgba[i * 4 + 1]
      const b = rgba[i * 4 + 2]
      thin[c * 3] += r
      thin[c * 3 + 1] += g
      thin[c * 3 + 2] += b
      thins[c]++
      let deep = x >= OWN_DEEP && y >= OWN_DEEP && x < w - OWN_DEEP && y < h - OWN_DEEP
      for (let dy = -OWN_DEEP; deep && dy <= OWN_DEEP; dy++) for (let dx = -OWN_DEEP; deep && dx <= OWN_DEEP; dx++) if (comp[i + dy * w + dx] !== c) deep = false
      if (!deep) continue
      sum[c * 3] += r
      sum[c * 3 + 1] += g
      sum[c * 3 + 2] += b
      sq[c] += r * r + g * g + b * b
      inners[c]++
    }
  }

  /** The shades to add, and the regions that take them: how many colors it added. */
  function pick() {
    const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
    const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    const shade = (c: number): Rgb => [sum[c * 3] / inners[c], sum[c * 3 + 1] / inners[c], sum[c * 3 + 2] / inners[c]]
    type Group = { rgb: [number, number, number]; weight: number; area: number; members: number[] }
    const groups: Group[] = []
    const order: number[] = []
    for (let c = 0; c < nc; c++) if (inners[c] >= OWN_INNER) order.push(c)
    order.sort((a, b) => inners[b] - inners[a] || a - b)
    for (const c of order) {
      const rgb = shade(c)
      const lab = oklab(rgb)
      const own = labs[home[c]]
      if (!own || dist(lab, own) < OWN_OFF) continue
      if (Math.sqrt(Math.max(0, sq[c] / inners[c] - (rgb[0] * rgb[0] + rgb[1] * rgb[1] + rgb[2] * rgb[2]))) > OWN_SPREAD) continue
      let best: Group | null = null
      let near = OWN_SAME
      for (const g of groups) {
        const d = dist(lab, oklab([g.rgb[0] / g.weight, g.rgb[1] / g.weight, g.rgb[2] / g.weight]))
        if (d < near) (near = d), (best = g)
      }
      if (!best) groups.push((best = { rgb: [0, 0, 0], weight: 0, area: 0, members: [] }))
      for (let k = 0; k < 3; k++) best.rgb[k] += rgb[k] * inners[c]
      best.weight += inners[c]
      best.area += compArea[c]
      best.members.push(c)
    }
    const kept = groups
      .filter((g) => g.area >= OWN_SHARE * n)
      .sort((a, b) => b.area - a.area)
      .slice(0, Math.max(0, most))
    if (!kept.length) return 0
    const to = new Int32Array(nc).fill(-1)
    // The new colors that came from each old one.
    const children = new Map<number, Set<number>>()
    const before = colors.length
    for (const g of kept) {
      const hex = toHex([g.rgb[0] / g.weight, g.rgb[1] / g.weight, g.rgb[2] / g.weight])
      let l = colors.findIndex((c, k) => c === hex && drawn[k] && !skip?.(k))
      if (l < 0) {
        l = colors.push(hex) - 1
        drawn.push(true)
      }
      for (const c of g.members) {
        to[c] = l
        const set = children.get(home[c]) ?? new Set<number>()
        children.set(home[c], set)
        set.add(l)
      }
    }
    const newLabs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
    for (let c = 0; c < nc; c++) {
      const from = children.get(home[c])
      if (left[c] || to[c] >= 0 || !from) continue
      const deep = inners[c] >= OWN_INNER
      if (!deep && thins[c] < OWN_THIN) continue
      const lab = oklab(deep ? shade(c) : [thin[c * 3] / thins[c], thin[c * 3 + 1] / thins[c], thin[c * 3 + 2] / thins[c]])
      let best = dist(lab, newLabs[home[c]]!)
      for (const t of from) {
        const d = dist(lab, newLabs[t]!)
        if (d < best) (best = d), (to[c] = t)
      }
    }
    let moved = false
    for (let i = 0; i < n; i++)
      if (comp[i] !== VOID && to[comp[i]] >= 0 && labels[i] !== to[comp[i]]) (labels[i] = to[comp[i]]), (moved = true)
    // A shade can take a color the palette has already: no color added, but labels moved (#388 review).
    if (moved) regions.changed()
    return colors.length - before
  }
}
