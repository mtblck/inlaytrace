/**
 * Regions: the 4-connected pieces of one label (`components`), each label's pixels, and the thin, long parts of
 * regions (`thinParts`), which the clean-up passes, the strokes and the fitting all read.
 */
import { finish } from './pause'

export const VOID = -1 // outside the image, transparent pixels, and line art's paper

/** The pixels among `all` labelled `l`, in order. */
export function labelled(all: Int32Array, labels: Int32Array, l: number) {
  let n = 0
  for (let k = 0; k < all.length; k++) if (labels[all[k]] === l) n++
  const out = new Int32Array(n)
  for (let k = 0, m = 0; k < all.length; k++) if (labels[all[k]] === l) out[m++] = all[k]
  return out
}

/** Each label's pixels, in order. */
export function pixelsOf(labels: Int32Array, nl: number) {
  const count = new Int32Array(nl)
  for (let i = 0; i < labels.length; i++) count[labels[i]]++
  const of = Array.from(count, (n) => new Int32Array(n))
  count.fill(0)
  for (let i = 0; i < labels.length; i++) of[labels[i]][count[labels[i]]++] = i
  return of
}

/** The pixels of `ink`, in order. */
export function pixelsIn(ink: Uint8Array): Int32Array {
  let m = 0
  for (let i = 0; i < ink.length; i++) m += ink[i]
  const out = new Int32Array(m)
  for (let i = 0, q = 0; q < m; i++) if (ink[i]) out[q++] = i
  return out
}

/**
 * 4-connected components of equal labels, numbered by their first pixels in raster order.
 * `keep` decides which labels count as regions; the rest are VOID.
 *
 * Joined run by run (the stretches of one label along each row) rather than pixel by pixel: a trace asks for the
 * regions dozens of times, and an image has far fewer runs than pixels.
 */
export function components(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean) {
  const n = w * h
  // Every run, in raster order, by where it starts: it ends where the next one does. The pixels are read once here,
  // and written once at the end; the rest goes by runs.
  let start = new Int32Array(Math.min(n, 4 * h + 1024) + 1)
  const rows = new Int32Array(h + 1)
  // Labels are small integers (palette indices), so `keep` is tabulated once.
  let maxLabel = 0
  let runs = 0
  for (let y = 0, i = 0; y < h; y++) {
    rows[y] = runs
    if (runs + w >= start.length) {
      const more = new Int32Array(Math.max(2 * start.length, runs + w + 1))
      more.set(start)
      start = more
    }
    // No label the first pixel can have, so it always starts a run (a label can be VOID).
    let last = ~labels[i]
    for (const stop = i + w; i < stop; i++) {
      const l = labels[i]
      if (l === last) continue
      last = l
      if (l > maxLabel) maxLabel = l
      start[runs++] = i
    }
  }
  rows[h] = runs
  start[runs] = n
  const keepLabel = new Uint8Array(maxLabel + 1)
  for (let l = 0; l <= maxLabel; l++) keepLabel[l] = keep(l) ? 1 : 0
  // The run each was joined to.
  const parent = new Int32Array(runs)
  const find = (i: number) => {
    let r = i
    while (parent[r] !== r) r = parent[r]
    while (parent[i] !== r) {
      const next = parent[i]
      parent[i] = r
      i = next
    }
    return r
  }
  // The row above's runs from `above` on.
  for (let y = 0; y < h; y++) {
    let above = y ? rows[y - 1] : 0
    const aboveEnd = y ? rows[y] : 0
    for (let run = rows[y]; run < rows[y + 1]; run++) {
      parent[run] = run
      const i = start[run]
      const l = labels[i]
      if (!keepLabel[l]) continue
      const j = start[run + 1]
      // The runs above that end where this one starts, or before, are done with: the next starts further along.
      while (above < aboveEnd && start[above + 1] + w <= i) above++
      for (let a = above; a < aboveEnd && start[a] + w < j; a++) {
        if (labels[start[a]] !== l) continue
        const p = find(a)
        const q = find(run)
        if (p < q) parent[q] = p
        else if (q < p) parent[p] = q
      }
    }
  }
  // Every parent is at or before its child (unions keep the smaller root), so a root is its component's first run,
  // and in raster order a run's parent already has its id: no second round of finds.
  const comp = new Int32Array(n)
  const compLabel: number[] = []
  const compArea: number[] = []
  const ids = new Int32Array(runs)
  for (let run = 0; run < runs; run++) {
    const from = start[run]
    const to = start[run + 1]
    const l = labels[from]
    let id = VOID
    if (keepLabel[l]) {
      const r = parent[run]
      if (r === run) {
        id = compLabel.length
        compLabel.push(l)
        compArea.push(0)
      } else id = ids[r]
      ids[run] = id
      compArea[id] += to - from
    }
    for (let i = from; i < to; i++) comp[i] = id
  }
  return { comp, compLabel, compArea }
}

/** A label raster's regions: each pixel's region (VOID outside them), and each region's label and area. */
export type Regions = ReturnType<typeof components> & {
  /** Each region's outline length, in pixel edges, once a pass has asked for it (specks.ts). */
  outline?: Int32Array
}

/**
 * The regions of a label raster, found when a pass asks for them and kept until the labels change (#361), so a pass
 * that changed nothing hands the next one the regions it found. Whatever writes the labels says so (`changed`):
 * the clean-up passes (passes.ts) do it for each pass that may have, and the passes that find regions again
 * between their own rounds (`mergeSpecks`, `mergeSlivers`) do it for each round that changed a label.
 */
export class RegionMap {
  private found: Regions | null = null
  private readonly find: () => Regions

  /** The regions of `labels`' `keep` labels (as `components`). */
  constructor(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean) {
    this.find = () => components(labels, w, h, keep)
  }

  /** The regions of the labels as they are now. Callers only read them. */
  get(): Regions {
    return (this.found ??= this.find())
  }

  /** The labels changed: the regions are found again when next asked for. */
  changed(): void {
    this.found = null
  }
}

/** A thin part is at least this many times as long as it is wide (strokes.ts, and `thinParts`'s other callers), so a dot stays a shape. */
const LINE_LENGTH = 3

/**
 * The thin, long parts of the `keep` labels' 4-connected regions, as a mask,
 * and their thick parts. A pixel is thick when it lies within a disc wider
 * than `widest` that fits inside its region (a solid area, a dot, a heading's
 * strokes); what remains of each region falls into parts, and a part is thin
 * when no wider than `widest` and at least LINE_LENGTH times as long as wide.
 * So an outline that runs into a solid area of the same ink is still a line.
 * Depths are in thirds of a pixel, by a 3-4 chamfer distance from the edge.
 */
export function thinParts(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean, widest: number) {
  return finish(thinPartSteps(labels, w, h, keep, widest))
}

/** `thinParts` as steps, pausing between its passes (see pause.ts). */
export function* thinPartSteps(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean, widest: number) {
  const n = w * h
  // Regions by label: the distances step diagonally too, so pixels of one
  // colour touching only at a corner count as one region here, which is close enough.
  const comp = new Int32Array(n)
  kept()
  yield
  const depth = chamfer(comp, w, h, 1)
  yield
  // A width of 2·depth/3 − 1: an edge pixel is 1 deep, a 3 px line's middle 2.
  const core = 1.5 * (widest + 1)
  const reach = new Int32Array(n)
  deep()
  chamfer(comp, w, h, -1, reach)
  yield
  return split()

  // The loops, in plain functions (see pause.ts).

  function kept() {
    for (let i = 0; i < n; i++) comp[i] = keep(labels[i]) ? labels[i] : VOID
  }

  function deep() {
    for (let i = 0; i < n; i++) if (comp[i] !== VOID && depth[i] > core) reach[i] = depth[i]
  }

  function split() {
    const thick = new Uint8Array(n)
    const rest = new Int32Array(n).fill(-1)
    for (let i = 0; i < n; i++) {
      if (comp[i] === VOID) continue
      if (reach[i] > 0) thick[i] = 1
      else rest[i] = labels[i]
    }
    const parts = components(rest, w, h, (l) => l >= 0)
    const deepest = new Int32Array(parts.compArea.length)
    for (let i = 0; i < n; i++) if (parts.comp[i] !== VOID && depth[i] > deepest[parts.comp[i]]) deepest[parts.comp[i]] = depth[i]
    const thinPart = deepest.map((d, id) => {
      const wide = (2 * d) / 3 - 1
      return wide <= widest && parts.compArea[id] >= LINE_LENGTH * wide ** 2 ? 1 : 0
    })
    const thin = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (parts.comp[i] !== VOID && thinPart[parts.comp[i]]) thin[i] = 1
    return { thin, thick }
  }
}

/**
 * A 3-4 chamfer pass over `comp`'s regions, two sweeps. With `sign` 1 it is
 * each pixel's distance in from its region's edge; with −1 it spreads `into`
 * outwards, falling by the distance, so each pixel gets the most any pixel
 * reaches it with (a disc of that radius round each start).
 */
export function chamfer(comp: Int32Array, w: number, h: number, sign: 1 | -1, into?: Int32Array) {
  const n = w * h
  const d = into ?? new Int32Array(n)
  if (!into)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        const c = comp[i]
        const edge = c === VOID || x === 0 || y === 0 || x === w - 1 || y === h - 1 || comp[i - 1] !== c || comp[i + 1] !== c || comp[i - w] !== c || comp[i + w] !== c
        d[i] = edge ? 3 : 1 << 30
      }
  // In from the edge: the least of each neighbour plus the step. Out from the
  // starts: the most of each neighbour less it, which is the same negated.
  const s = sign
  if (s < 0) for (let i = 0; i < n; i++) d[i] = -d[i]
  for (let y = 1; y < h - 1; y++)
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const c = comp[i]
      if (c === VOID) continue
      let v = d[i]
      if (comp[i - 1] === c && d[i - 1] + 3 < v) v = d[i - 1] + 3
      if (comp[i - w] === c && d[i - w] + 3 < v) v = d[i - w] + 3
      if (comp[i - w - 1] === c && d[i - w - 1] + 4 < v) v = d[i - w - 1] + 4
      if (comp[i - w + 1] === c && d[i - w + 1] + 4 < v) v = d[i - w + 1] + 4
      d[i] = v
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2, i = y * w + x; x > 0; x--, i--) {
      const c = comp[i]
      if (c === VOID) continue
      let v = d[i]
      if (comp[i + 1] === c && d[i + 1] + 3 < v) v = d[i + 1] + 3
      if (comp[i + w] === c && d[i + w] + 3 < v) v = d[i + w] + 3
      if (comp[i + w + 1] === c && d[i + w + 1] + 4 < v) v = d[i + w + 1] + 4
      if (comp[i + w - 1] === c && d[i + w - 1] + 4 < v) v = d[i + w - 1] + 4
      d[i] = v
    }
  if (s < 0) for (let i = 0; i < n; i++) d[i] = -d[i]
  return d
}
