/**
 * Small shapes joined by a gap too thin to label.
 *
 * Keys on a drawn keyboard are parted by gaps a pixel wide. A JPEG softens such a gap until, here and there, its
 * pixels are nearer the keys' color than the gap's, and two keys come out as one region joined by a neck, which
 * no fit can draw as two keys. But the gap is still in the pixels: lighter (or darker) toward the color around
 * them than the keys' own pixels are. So, for each small region:
 *
 *  1. Its pixels that lie at least NECK_TOWARD of the way from its color to the color around it are set aside.
 *  2. If what is left falls into two or more lobes of NECK_LOBE pixels or more, each with a few pixels inside it
 *     all round (NECK_DEEP; a line has none), the region was two shapes. Each
 *     lobe grows back over the pixels set aside, and where two lobes meet, those pixels take the color around
 *     them: the gap, drawn again.
 *
 * A shape's own soft edge is set aside too, but taking it away splits nothing. A thin part of a shape drawn in
 * the shape's color (a stem between two leaves) has no pixels toward the color around it, so it stays.
 */
import { hexToRgb } from './palette'

/** A region this many pixels or smaller is looked at. */
const NECK_MOST = 900
/** How far, from 0 at the region's color to 1 at the color around it, a pixel lies to be part of a gap. */
const NECK_TOWARD = 0.3
/** The fewest pixels a lobe has to count as a shape of its own. */
const NECK_LOBE = 12
/** And this many of them a pixel deep inside it all round: a hairline, split where a JPEG lightened it, has none. */
const NECK_DEEP = 4
/** The most pixels a cut may take, as a share of the region: a neck, not half the shape. */
const NECK_CUT = 0.15
/** Two colors closer than this (summed over RGB) part nothing worth reading. */
const NECK_CONTRAST = 120

export function splitNecks(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[]): boolean {
  const n = w * h
  const seen = new Uint8Array(n)
  const owner = new Int32Array(n).fill(-1)
  const queue = new Int32Array(n)
  const rgb = colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null))
  let changed = false
  const STEPS = [1, -1, w, -w]
  const AROUND = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  const inside = (i: number, d: number) => !((d === 1 && i % w === w - 1) || (d === -1 && i % w === 0) || (d === w && i >= n - w) || (d === -w && i < w))
  for (let start = 0; start < n; start++) {
    if (seen[start]) continue
    const label = labels[start]
    // The region: flood its label, 4-connected.
    let len = 0
    queue[len++] = start
    seen[start] = 1
    for (let q = 0; q < len; q++) {
      const i = queue[q]
      for (const d of STEPS)
        if (inside(i, d) && !seen[i + d] && labels[i + d] === label) {
          seen[i + d] = 1
          queue[len++] = i + d
        }
    }
    const own = rgb[label]
    if (!own || len > NECK_MOST || len < 2 * NECK_LOBE) continue
    const region = queue.slice(0, len)
    // The color around it: the label it borders most.
    const border = new Map<number, number>()
    for (const i of region) for (const d of STEPS) if (inside(i, d) && labels[i + d] !== label) border.set(labels[i + d], (border.get(labels[i + d]) ?? 0) + 1)
    let around = -1
    let most = 0
    for (const [l, k] of border) if (k > most) [most, around] = [k, l]
    const out = around >= 0 ? rgb[around] : null
    if (!out) continue
    const span = [out[0] - own[0], out[1] - own[1], out[2] - own[2]]
    const span2 = span[0] ** 2 + span[1] ** 2 + span[2] ** 2
    if (Math.abs(span[0]) + Math.abs(span[1]) + Math.abs(span[2]) < NECK_CONTRAST) continue
    // 1. Set aside the pixels toward the color around it; the rest falls into lobes.
    const gap = new Set<number>()
    for (const i of region) {
      const t = ((rgba[i * 4] - own[0]) * span[0] + (rgba[i * 4 + 1] - own[1]) * span[1] + (rgba[i * 4 + 2] - own[2]) * span[2]) / span2
      if (t >= NECK_TOWARD) gap.add(i)
    }
    if (!gap.size) continue
    let lobes = 0
    const lobeOf = new Map<number, number>()
    let big = 0
    for (const i of region) {
      if (gap.has(i) || lobeOf.has(i)) continue
      const members = [i]
      lobeOf.set(i, lobes)
      for (let q = 0; q < members.length; q++)
        for (const d of STEPS) {
          const j = members[q] + d
          if (inside(members[q], d) && labels[j] === label && !gap.has(j) && !lobeOf.has(j)) {
            lobeOf.set(j, lobes)
            members.push(j)
          }
        }
      // A lobe is a shape, not a stretch of line: some of it lies a pixel deep inside it all round.
      const mine = new Set(members)
      let deep = 0
      for (const j of members) if (AROUND.every((d) => mine.has(j + d))) deep++
      if (members.length >= NECK_LOBE && deep >= NECK_DEEP) {
        big++
        for (const j of members) owner[j] = lobes
      }
      lobes++
    }
    if (big < 2) {
      for (const i of region) owner[i] = -1
      continue
    }
    // 2. The big lobes grow back over the rest of the region, all at once; where two meet is the cut.
    let grow: number[] = Array.from(region).filter((i) => owner[i] >= 0)
    while (grow.length) {
      const next: number[] = []
      for (const i of grow)
        for (const d of STEPS) {
          const j = i + d
          if (inside(i, d) && labels[j] === label && owner[j] < 0) {
            owner[j] = owner[i]
            next.push(j)
          }
        }
      grow = next
    }
    const cut: number[] = []
    for (const i of gap)
      for (const d of STEPS)
        if (inside(i, d) && labels[i + d] === label && owner[i + d] >= 0 && owner[i + d] !== owner[i]) {
          cut.push(i)
          break
        }
    if (cut.length && cut.length <= NECK_CUT * len) {
      for (const i of cut) labels[i] = around
      changed = true
    }
    for (const i of region) owner[i] = -1
  }
  return changed
}
