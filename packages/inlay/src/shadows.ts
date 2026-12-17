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
import type { Rgb } from './palette'
import { components } from './regions'

/** A patch is at most this many pixels (at 1x). */
const PATCH_AREA = 16
/** Its pixels' mean color is at most this share as far from the neighbor's color as from its own, */
const PATCH_NEARER = 0.8
/** and its own color at least this far (RGB) from the mean: a patch that is its color is no mistake. */
const PATCH_OFF = 40
/** The neighbor lies along at least this share of its outline. */
const PATCH_BESIDE = 0.25

/** Relabels each such patch (see above); returns whether any label changed. `rgbs`: each label's color, null where it has none. */
export function ownPatches(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbs: (Rgb | null)[], scale = 1): boolean {
  const k = Math.max(1, scale)
  const { comp, compLabel, compArea } = components(labels, w, h, () => true)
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
    const far = (c: Rgb) => Math.hypot(mean[0] - c[0], mean[1] - c[1], mean[2] - c[2])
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
