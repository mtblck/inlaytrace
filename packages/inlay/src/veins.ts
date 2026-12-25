/** Clean-up after the regions are found: a faint stroke inside a flat shape, which the labels gave to the shape (`faintStrokes`). */
import { hexToRgb, oklab, oklabInto, toHex, type Rgb } from './palette'
import { regionWidthSteps } from './skeleton'
import { hypot3 } from './hypot'
import { finish, rows, spans, type Pauses } from './pause'
import { chamfer, components, RegionMap, VOID } from './regions'

/** A region smaller than this has no shade to measure a faint stroke against. */
const VEIN_REGION = 400
/** A region's shade is read from pixels this deep in it (chamfer units, 3 to a pixel). */
const VEIN_SHADE = 9
/** A faint stroke's pixels lie this deep in the region (chamfer units): nearer the edge, a JPEG's ringing looks the same. */
const VEIN_IN = 6
/** A pixel this far off its region's shade (OKLab) may be a faint stroke's. */
const VEIN_OFF = 0.02
/** A stroke's ridge is this far off the shade, and its pixels at least `VEIN_HALF` of the strongest within `VEIN_NEAR` pixels. */
const VEIN_SURE = 0.035
const VEIN_HALF = 0.5
const VEIN_NEAR = 3
/** A faint stroke: no wider than this, at least this long and `VEIN_SLIM` times its width. */
const VEIN_WIDEST = 5
const VEIN_LONG = 10
const VEIN_SLIM = 4
/** It reaches this deep into the region (chamfer units), is this far off the shade at its strongest, and this share of it is `VEIN_SURE` off. */
const VEIN_DEEP = 12
const VEIN_PEAK = 0.04
const VEIN_STRONG = 0.3
/** This share of the ring `VEIN_RING` pixels round it lies in its own region: a band along the region's edge is the edge's blur, not a stroke. */
const VEIN_RING = 4
const VEIN_INSIDE = 0.7
/** A stroke takes a palette color this close (OKLab) to what it measures. */
const VEIN_SAME = 0.03
/** It carries on a thin shape (one no deeper than `VEIN_THIN` chamfer units within `VEIN_REACH` pixels of it) whose color lies the way it is off the shade. */
const VEIN_THIN = 9
const VEIN_REACH = 3
/** A faint stroke's color lies off the shade toward a color found within `VEIN_AROUND` pixels of it, this closely (cosine). */
const VEIN_WAY = 0.85
const VEIN_AROUND = 10
/** Carrying on in that stronger color it is narrower: the pixels this share of the strongest beside them. */
const VEIN_RIDGE = 0.6
/** A free-standing faint stroke is no wider than `VEIN_ALONE` pixels, and stops this deep in its region (chamfer units). */
const VEIN_ALONE = 3.5
const VEIN_EDGE = 12

/**
 * A faint thin stroke inside a flat shape (a vein's far end, a stem seen through a pot) is labelled as the
 * shape: its color is nearer the shape's than any other in the palette. Each region's shade is the median of
 * its inner pixels; a thin ridge of pixels off that shade, well inside the region, becomes a shape of its own.
 * Where it carries on a thin shape whose color lies the same way off the shade (the vein it is the end of), it
 * takes that color, narrowed to its ridge; else the color it measures. Returns how many strokes it found.
 */
export function faintStrokes(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], skip?: (label: number) => boolean, faint?: Uint8Array | null): number {
  return finish(faintStrokeSteps(labels, rgba, w, h, colors, drawn, skip, faint))
}

/** `faintStrokes` as steps, pausing between its passes over the image (see pause.ts). `regions` holds the drawn labels' regions as they are. */
export function* faintStrokeSteps(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], skip?: (label: number) => boolean, faint?: Uint8Array | null, regions = new RegionMap(labels, w, h, (l) => drawn[l])): Pauses<number> {
  const n = w * h
  const { comp, compLabel, compArea } = regions.get()
  yield
  const nc = compLabel.length
  const depth = chamfer(comp, w, h, 1)
  yield
  const shade = shadesOf()
  if (!shade.size) return 0
  yield
  const at = new Float64Array(3)
  const off = new Float32Array(n)
  let any = false
  yield* spans(n, (from, to) => {
    if (offBetween(from, to)) any = true
  })
  if (!any) return 0
  // A ridge keeps its width at half its height, and the halo round it goes.
  const mask = new Int32Array(n)
  yield* rows(VEIN_NEAR, h - VEIN_NEAR, ridgeRow)
  const pieces = components(mask, w, h, (v) => v === 1)
  const np = pieces.compArea.length
  if (!np) return 0
  yield
  const { pixels, deep } = gather()
  if (!deep.length) return 0
  // Only the pieces deep and strong enough are thinned to measure: thinning is local to each 8-connected group of the
  // mask's pixels, so thinning just their groups measures them as thinning the whole mask did, at a fraction of the cost.
  const { width, length } = yield* regionWidthSteps(around(deep), w, h, pieces.comp, np)
  const kept = measure()
  if (!kept.length) return 0
  const labs = colors.map((c, l) => (c && drawn[l] && !skip?.(l) ? oklab(hexToRgb(c)) : null))
  const to = new Int32Array(n).fill(-1)
  const piece = new Int32Array(n).fill(-1)
  let found = 0
  for (const c of kept) {
    strokeOf(c)
    yield
  }
  trim()
  yield
  yield* rows(0, h - 1, joinCorners)
  return relabel() ? found : 0

  // The loops, in plain functions (see pause.ts).

  /** Each region's shade: the median of its deep pixels, a channel at a time (a mean would be pulled by the strokes). */
  function shadesOf() {
    const left = new Uint8Array(nc)
    for (let c = 0; c < nc; c++) if (compArea[c] < VEIN_REGION || skip?.(compLabel[c])) left[c] = 1
    if (faint) for (let i = 0; i < n; i++) if (faint[i] && comp[i] !== VOID) left[comp[i]] = 1
    const hist = new Map<number, Int32Array>()
    for (let i = 0; i < n; i++) {
      const c = comp[i]
      if (c === VOID || left[c] || depth[i] < VEIN_SHADE) continue
      let hh = hist.get(c)
      if (!hh) hist.set(c, (hh = new Int32Array(768)))
      hh[rgba[i * 4]]++
      hh[256 + rgba[i * 4 + 1]]++
      hh[512 + rgba[i * 4 + 2]]++
    }
    const shade = new Map<number, Rgb>()
    for (const [c, hh] of hist) {
      let total = 0
      for (let v = 0; v < 256; v++) total += hh[v]
      if (total < 100) continue
      const median = (from: number) => {
        let run = 0
        for (let v = 0; v < 256; v++) {
          run += hh[from + v]
          if (run * 2 >= total) return v
        }
        return 255
      }
      shade.set(c, oklab([median(0), median(256), median(512)]))
    }
    return shade
  }

  /** Each pixel's distance from its region's shade, from `from` to `to`: whether any is a sure stroke's. */
  function offBetween(from: number, to: number) {
    let strong = false
    for (let i = from; i < to; i++) {
      const sh = comp[i] === VOID || depth[i] < VEIN_IN ? undefined : shade.get(comp[i])
      if (!sh) continue
      oklabInto(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], at, 0)
      off[i] = hypot3(at[0] - sh[0], at[1] - sh[1], at[2] - sh[2])
      if (off[i] >= VEIN_SURE) strong = true
    }
    return strong
  }

  function ridgeRow(y: number) {
    for (let x = VEIN_NEAR; x < w - VEIN_NEAR; x++) {
      const i = y * w + x
      if (off[i] < VEIN_OFF) continue
      let top = 0
      for (let dy = -VEIN_NEAR; dy <= VEIN_NEAR; dy++)
        for (let dx = -VEIN_NEAR; dx <= VEIN_NEAR; dx++) {
          const j = i + dy * w + dx
          if (comp[j] === comp[i] && off[j] > top) top = off[j]
        }
      if (top >= VEIN_SURE && off[i] >= VEIN_HALF * top) mask[i] = 1
    }
  }

  /** Each piece's pixels, and the pieces that reach deep into their region and are strong enough. */
  function gather() {
    const deepest = new Int32Array(np)
    const peak = new Float32Array(np)
    const strong = new Int32Array(np)
    const pixels: number[][] = Array.from({ length: np }, () => [])
    for (let i = 0; i < n; i++) {
      const c = pieces.comp[i]
      if (c === VOID) continue
      pixels[c].push(i)
      if (depth[i] > deepest[c]) deepest[c] = depth[i]
      if (off[i] > peak[c]) peak[c] = off[i]
      if (off[i] >= VEIN_SURE) strong[c]++
    }
    const deep: number[] = []
    for (let c = 0; c < np; c++) if (deepest[c] >= VEIN_DEEP && peak[c] >= VEIN_PEAK && strong[c] >= VEIN_STRONG * pieces.compArea[c]) deep.push(c)
    return { pixels, deep }
  }

  /** The mask's pixels 8-connected to those of pieces `some`. */
  function around(some: number[]) {
    const ink = new Uint8Array(n)
    const stack: number[] = []
    for (const c of some)
      for (const i of pixels[c]) {
        ink[i] = 1
        stack.push(i)
      }
    while (stack.length) {
      const i = stack.pop()!
      const x = i % w
      for (let dy = -w; dy <= w; dy += w)
        for (let dx = x > 0 ? -1 : 0; dx <= (x < w - 1 ? 1 : 0); dx++) {
          const j = i + dy + dx
          if (j >= 0 && j < n && mask[j] && !ink[j]) {
            ink[j] = 1
            stack.push(j)
          }
        }
    }
    return ink
  }

  /** Of the pieces `deep`, those that are long, thin and inside their region. */
  function measure() {
    const stamp = new Int32Array(n)
    const kept: number[] = []
    for (const c of deep) {
      if (!(width[c] > 0 && width[c] <= VEIN_WIDEST && length[c] >= Math.max(VEIN_LONG, VEIN_SLIM * width[c]))) continue
      let ring = 0
      let inside = 0
      for (const i of pixels[c]) {
        const x = i % w
        const y = (i / w) | 0
        for (let dy = -VEIN_RING; dy <= VEIN_RING; dy++)
          for (let dx = -VEIN_RING; dx <= VEIN_RING; dx++) {
            const xx = x + dx
            const yy = y + dy
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            const j = yy * w + xx
            if (pieces.comp[j] === c || stamp[j] === c + 1) continue
            stamp[j] = c + 1
            ring++
            if (comp[j] === comp[i] && depth[j] >= VEIN_IN) inside++
          }
      }
      if (inside >= VEIN_INSIDE * ring) kept.push(c)
    }
    return kept
  }

  /** Stroke `c`'s color, and its pixels in `to` (and in `piece`, standing alone). */
  function strokeOf(c: number) {
    const host = comp[pixels[c][0]]
    const sh = shade.get(host)!
    // Its color: the mean of its stronger half.
    let mean = 0
    for (const i of pixels[c]) mean += off[i]
    mean /= pixels[c].length
    const sum = [0, 0, 0]
    let count = 0
    for (const i of pixels[c]) {
      if (off[i] < mean) continue
      sum[0] += rgba[i * 4]
      sum[1] += rgba[i * 4 + 1]
      sum[2] += rgba[i * 4 + 2]
      count++
    }
    if (!count) return
    const rgb: Rgb = [sum[0] / count, sum[1] / count, sum[2] / count]
    const lab = oklab(rgb)
    const way = [lab[0] - sh[0], lab[1] - sh[1], lab[2] - sh[2]]
    const far = hypot3(way[0], way[1], way[2])
    // The thin shapes it reaches: how near, and how deep they are beside it.
    const beside = new Map<number, [number, number]>()
    const look = VEIN_AROUND
    for (const i of pixels[c]) {
      const x = i % w
      const y = (i / w) | 0
      for (let dy = -look; dy <= look; dy++)
        for (let dx = -look; dx <= look; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          const j = yy * w + xx
          if (comp[j] === VOID || comp[j] === host) continue
          let e = beside.get(comp[j])
          if (!e) beside.set(comp[j], (e = [look + 1, 0]))
          const reach = Math.max(Math.abs(dx), Math.abs(dy))
          e[0] = Math.min(e[0], reach)
          if (reach <= 2 * VEIN_REACH) e[1] = Math.max(e[1], depth[j])
        }
    }
    let label = -1
    let carries = false
    let blend = false
    let best = VEIN_WAY
    for (const [other, [reach, deep]] of beside) {
      const q = labs[compLabel[other]]
      if (!q) continue
      const u = [q[0] - sh[0], q[1] - sh[1], q[2] - sh[2]]
      const size = hypot3(u[0], u[1], u[2])
      const cos = (u[0] * way[0] + u[1] * way[1] + u[2] * way[2]) / (size * far || 1)
      if (cos < VEIN_WAY || size <= far) continue
      blend = true
      if (reach <= VEIN_REACH && deep <= VEIN_THIN && cos >= best) (best = cos), (label = compLabel[other]), (carries = true)
    }
    // A faint stroke is a color of the picture's, thinned by the shape it crosses. Off the shade toward no color near it, it is a JPEG's ringing.
    if (!blend) return
    // Standing alone, a broad faint band is a soft smear (a stem seen through a pot), and a flat patch of it reads as a blotch.
    if (!carries && width[c] > VEIN_ALONE) return
    found++
    if (label < 0) {
      let nearest = VEIN_SAME
      for (let l = 0; l < labs.length; l++) {
        const q = labs[l]
        if (!q) continue
        const d = hypot3(lab[0] - q[0], lab[1] - q[1], lab[2] - q[2])
        if (d < nearest) (nearest = d), (label = l)
      }
    }
    if (label < 0) {
      label = colors.push(toHex(rgb)) - 1
      drawn.push(true)
      labs.push(lab)
    }
    for (const i of pixels[c]) {
      if (carries) {
        const x = i % w
        const y = (i / w) | 0
        let top = 0
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx
            const yy = y + dy
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            const j = yy * w + xx
            if (pieces.comp[j] === c && off[j] > top) top = off[j]
          }
        if (off[i] < VEIN_RIDGE * top) continue
      } else {
        if (depth[i] < VEIN_EDGE) continue
        piece[i] = c
      }
      to[i] = label
    }
  }

  /** What the trimming cut off a free-standing stroke goes: only its largest part stays. */
  function trim() {
    const parts = components(piece, w, h, (v) => v >= 0)
    const largest = new Int32Array(np).fill(-1)
    for (let q = 0; q < parts.compArea.length; q++) {
      const c = parts.compLabel[q]
      if (largest[c] < 0 || parts.compArea[q] > parts.compArea[largest[c]]) largest[c] = q
    }
    for (let i = 0; i < n; i++) if (piece[i] >= 0 && parts.comp[i] !== largest[piece[i]]) to[i] = -1
  }

  /**
   * A stroke's pixels that touch only at a corner are joined through the stronger of the two pixels between
   * them, or a diagonal stroke would be a row of single pixels.
   */
  function joinCorners(y: number) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x
      if (to[i] < 0 && to[i + 1] < 0) continue
      for (const [a, b, c, d] of [
        [i, i + w + 1, i + 1, i + w],
        [i + 1, i + w, i, i + w + 1],
      ]) {
        if (to[a] < 0 || to[b] !== to[a] || to[c] >= 0 || to[d] >= 0) continue
        const [first, second] = off[c] >= off[d] ? [c, d] : [d, c]
        to[comp[first] === comp[a] || comp[first] === comp[b] ? first : second] = to[a]
      }
    }
  }

  /** The strokes' pixels relabelled: how many changed. */
  function relabel() {
    let changed = 0
    for (let i = 0; i < n; i++)
      if (to[i] >= 0 && to[i] !== labels[i]) {
        labels[i] = to[i]
        changed++
      }
    return changed
  }
}
