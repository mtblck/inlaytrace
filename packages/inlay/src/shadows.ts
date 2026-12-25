/**
 * A small patch named for the wrong color.
 *
 * Where a shape runs into shadow beside a dark one (a gum behind a tooth, under a black outline), a JPEG leaves a
 * few pixels between the two colors, and the palette calls them the dark one. Cut off from the dark shape by
 * the edge of a third, they are a region of their own: a dark wedge in the corner of the lighter shape. Taken
 * together, though, its pixels are nearer that shape's color than the one they were given: the patch is the
 * shape's own, dimmed. So a small region between two shapes or more whose pixels, on average, are clearly nearer the color of a shape
 * beside it than their label's takes that shape's label.
 */
import { hypot3 } from './hypot'
import type { Rgb } from './palette'
import { RegionMap } from './regions'

/** A patch is at most this many pixels (at 1x). */
const PATCH_AREA = 16
/** Its pixels' mean color is at most this share as far from the neighbor's color as from its own, */
const PATCH_NEARER = 0.8
/** and its own color at least this far (RGB) from the mean: a patch that is its color is no mistake. */
const PATCH_OFF = 40
/** The neighbor lies along at least this share of its outline. */
const PATCH_BESIDE = 0.25

/** Relabels each such patch (see above); returns whether any label changed. `rgbs`: each label's color, null where it has none. */
export function ownPatches(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbs: (Rgb | null)[], scale = 1, pieces = new RegionMap(labels, w, h, () => true)): boolean {
  const k = Math.max(1, scale)
  const { comp, compLabel, compArea } = pieces.get()
  const count = compArea.length
  const small = (a: number) => compArea[a] <= PATCH_AREA * k * k && !!rgbs[compLabel[a]]
  const sums = new Map<number, { r: number; g: number; b: number; edge: number; beside: Map<number, number> }>()
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const a = comp[i]
      if (!small(a)) continue
      let m = sums.get(a)
      if (!m) sums.set(a, (m = { r: 0, g: 0, b: 0, edge: 0, beside: new Map() }))
      m.r += rgba[i * 4]
      m.g += rgba[i * 4 + 1]
      m.b += rgba[i * 4 + 2]
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
          m.edge++
          continue
        }
        const b = comp[ny * w + nx]
        if (b === a) continue
        m.edge++
        m.beside.set(compLabel[b], (m.beside.get(compLabel[b]) ?? 0) + 1)
      }
    }
  const to = new Int32Array(count).fill(-1)
  let any = false
  for (const [a, m] of sums) {
    const n = compArea[a]
    const mean: Rgb = [m.r / n, m.g / n, m.b / n]
    const far = (c: Rgb) => hypot3(mean[0] - c[0], mean[1] - c[1], mean[2] - c[2])
    const own = far(rgbs[compLabel[a]]!)
    if (own < PATCH_OFF) continue
    // Wedged between two shapes or more: a mark inside one shape (an eye on a face) is drawn there, however dim.
    if ([...m.beside.values()].filter((along) => along >= PATCH_BESIDE * m.edge).length < 2) continue
    let best = -1
    let least = PATCH_NEARER * own
    for (const [label, along] of m.beside) {
      const c = rgbs[label]
      if (!c || along < PATCH_BESIDE * m.edge) continue
      const d = far(c)
      if (d < least) (least = d), (best = label)
    }
    if (best < 0) continue
    to[a] = best
    any = true
  }
  if (any) for (let i = 0; i < labels.length; i++) if (to[comp[i]] >= 0) labels[i] = to[comp[i]]
  return any
}

/** A faded end is at most this wide (px at 1x, twice its area over its outline), and so is the line it ends, */
const FADE_WIDE = 2.5
/** at most this many pixels (at 1x), and no larger than the line. */
const FADE_AREA = 40
/** The line is at least this much darker (luminance) than the end's pixels, and what lies along its sides this much lighter. */
const FADE_STEP = 40
/** Its pixels' mean is at least this far (RGB) from the color it was named for: an end that is its color is drawn so. */
const FADE_OFF = 20
/** …and a blend of the line's color and its side's: on the way from one to the other, give or take this share. */
const FADE_BLEND = 1.15
/** It meets the line along at most this share of its outline. */
const FADE_END = 0.3
/** A side counts from this share of its outline. */
const FADE_SIDE = 0.1

const lum = (c: ArrayLike<number>) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]

/**
 * The faded end of a drawn line.
 *
 * A brushed outline thins and pales toward its end (the ring round an eye, dark on top, runs out down its side), and
 * there a JPEG leaves a blend of the ink and the paler shape beside it. The palette names that blend for whatever
 * mid-tone is nearest (a hair's brown), so the line ends early and a short stroke of another color carries on from it.
 * A slim region that carries on end to end from a slim darker one, with only lighter shapes along its sides, whose pixels are no
 * longer the color it was named for but a blend of the line's and its side's, is the line: it takes its label.
 */
export function fadedEnds(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbs: (Rgb | null)[], scale = 1, pieces = new RegionMap(labels, w, h, () => true)): boolean {
  const k = Math.max(1, scale)
  const { comp, compLabel, compArea } = pieces.get()
  const count = compArea.length
  const edge = new Int32Array(count)
  const sums = new Map<number, { r: number; g: number; b: number; beside: Map<number, number> }>()
  const small = (a: number) => compArea[a] <= FADE_AREA * k * k && !!rgbs[compLabel[a]]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const a = comp[i]
      let m: { r: number; g: number; b: number; beside: Map<number, number> } | undefined
      if (small(a)) {
        m = sums.get(a)
        if (!m) sums.set(a, (m = { r: 0, g: 0, b: 0, beside: new Map() }))
        m.r += rgba[i * 4]
        m.g += rgba[i * 4 + 1]
        m.b += rgba[i * 4 + 2]
      }
      for (let side = 0; side < 4; side++) {
        const b = side === 0 ? (x + 1 < w ? comp[i + 1] : -1) : side === 1 ? (x > 0 ? comp[i - 1] : -1) : side === 2 ? (y + 1 < h ? comp[i + w] : -1) : y > 0 ? comp[i - w] : -1
        if (b === a) continue
        edge[a]++
        if (m && b >= 0) m.beside.set(b, (m.beside.get(b) ?? 0) + 1)
      }
    }
  const slim = (a: number) => (2 * compArea[a]) / edge[a] <= FADE_WIDE * k
  const far = (p: ArrayLike<number>, q: ArrayLike<number>) => hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  const to = new Int32Array(count).fill(-1)
  let any = false
  for (const [a, m] of sums) {
    if (!slim(a)) continue
    const n = compArea[a]
    const mean: Rgb = [m.r / n, m.g / n, m.b / n]
    if (far(mean, rgbs[compLabel[a]]!) < FADE_OFF) continue
    let line = -1
    let side = -1
    let sides = true
    for (const [b, along] of m.beside) {
      const c = rgbs[compLabel[b]]
      if (c && lum(c) <= lum(mean) - FADE_STEP && slim(b) && compArea[b] >= n && (line < 0 || along > m.beside.get(line)!)) line = b
    }
    // End on: a strip lying along the line is its soft edge or a shadow under it, not more of its length.
    if (line < 0 || m.beside.get(line)! > FADE_END * edge[a]) continue
    for (const [b, along] of m.beside) {
      if (b === line || along < FADE_SIDE * edge[a]) continue
      const c = rgbs[compLabel[b]]
      if (!c || lum(c) < lum(mean) + FADE_STEP) sides = false
      else if (side < 0 || along > m.beside.get(side)!) side = b
    }
    if (!sides || side < 0) continue
    const ink = rgbs[compLabel[line]]!
    const pale = rgbs[compLabel[side]]!
    if (far(mean, ink) + far(mean, pale) > FADE_BLEND * far(ink, pale)) continue
    to[a] = compLabel[line]
    any = true
  }
  if (any) for (let i = 0; i < labels.length; i++) if (to[comp[i]] >= 0) labels[i] = to[comp[i]]
  return any
}
