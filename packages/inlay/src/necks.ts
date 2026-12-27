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
import { RegionMap } from './regions'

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

export function splitNecks(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], pieces = new RegionMap(labels, w, h, () => true)): boolean {
  const n = w * h
  const { comp, compArea } = pieces.get()
  // Each region is looked at once, from its first pixel: the regions are numbered in that order.
  let next = 0
  const listed = new Uint8Array(n)
  const owner = new Int32Array(n).fill(-1)
  const rgb = colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null))
  let changed = false
  const STEPS = [1, -1, w, -w]
  const AROUND = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  const inside = (i: number, d: number) => !((d === 1 && i % w === w - 1) || (d === -1 && i % w === 0) || (d === w && i >= n - w) || (d === -w && i < w))
  for (let start = 0; start < n; start++) {
    if (comp[start] !== next) continue
    const id = next++
    const label = labels[start]
    const own = rgb[label]
    const len = compArea[id]
    if (!own || len > NECK_MOST || len < 2 * NECK_LOBE) continue
    // Its pixels, spreading out from the first.
    const region = [start]
    listed[start] = 1
    for (let q = 0; q < region.length; q++)
      for (const d of STEPS) {
        const j = region[q] + d
        if (inside(region[q], d) && comp[j] === id && !listed[j]) {
          listed[j] = 1
          region.push(j)
        }
      }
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
      for (const j of members) if (j % w > 0 && j % w < w - 1 && AROUND.every((d) => mine.has(j + d))) deep++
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
    let grow: number[] = region.filter((i) => owner[i] >= 0)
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
  if (changed) pieces.changed()
  const parted = partCorners(labels, rgba, w, h, rgb, pieces)
  if (parted) pieces.changed()
  const closed = closeRings(labels, w, h, drawn, pieces)
  if (closed) pieces.changed()
  return closed || parted || changed
}

/**
 * Two small shapes of one color that touch only at a corner, across a gap: a 2 × 2 block with the shapes' color on
 * one diagonal and the gap's on the other. Their outlines meet at that point, which makes it a junction of four
 * edges, and neither shape is a closed outline any more (so neither is fitted whole: see `smallPolygon` in fitPolygon.ts).
 * Of the two corner pixels, the one nearer the gap's color takes it.
 */
function partCorners(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, rgb: (number[] | null)[], pieces: RegionMap): boolean {
  // Each pixel's region (4-connected), and each region's size: copies, kept up as pixels move.
  const found = pieces.get()
  let region = found.comp
  const size = found.compArea.slice()
  // How far a pixel lies from color a toward color b, 0 to 1.
  const toward = (i: number, a: number[], b: number[]) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1
    return ((rgba[i * 4] - a[0]) * d[0] + (rgba[i * 4 + 1] - a[1]) * d[1] + (rgba[i * 4 + 2] - a[2]) * d[2]) / dd
  }
  let changed = false
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x
      if (labels[i] !== labels[i + w + 1] || labels[i + 1] !== labels[i + w]) continue
      for (let pair = 0; pair < 2; pair++) {
        const p = pair ? i + 1 : i
        const q = pair ? i + w : i + w + 1
        const r = pair ? i : i + 1
        const t = pair ? i + w + 1 : i + w
        const shape = labels[p]
        const gap = labels[r]
        if (labels[q] !== shape || labels[t] !== gap || gap === shape || region[p] === region[q]) continue
        if (region[r] !== region[t] || size[region[p]] > NECK_MOST || size[region[q]] > NECK_MOST) continue
        const own = rgb[shape]
        const out = rgb[gap]
        if (!own || !out || Math.abs(out[0] - own[0]) + Math.abs(out[1] - own[1]) + Math.abs(out[2] - own[2]) < NECK_CONTRAST) continue
        const k = toward(p, own, out) >= toward(q, own, out) ? p : q
        // Not the last pixels of a shape.
        if (size[region[k]] < 2 * NECK_LOBE) continue
        if (!changed) region = region.slice()
        labels[k] = gap
        size[region[k]]--
        region[k] = region[r]
        changed = true
      }
    }
  return changed
}

/** A grid touching this many shapes of one color is a tray between them (a keyboard's, between its keys). */
const RING_SHAPES = 8
/** It is thin: area over half its outline, in pixels. */
const RING_WIDE = 3
/** The share of a shape's outline the tray has to hold; the rest, against one other region, is closed. */
const RING_HELD = 0.6
/** A shape this many pixels or smaller is looked at. */
const RING_MOST = 400

/**
 * A small shape set in a tray (a key in a keyboard's) that touches the color outside the tray along a short stretch,
 * where the JPEG thinned the tray's rim to nothing. Its outline is then two edges, against the tray and the outside,
 * and neither is a closed outline (so the shape is not fitted whole: see `smallPolygon` in fitPolygon.ts), which draws it
 * as a blob. The pixels of the outside region along that stretch take the tray's color: the rim, closed again.
 */
function closeRings(labels: Int32Array, w: number, h: number, drawn: boolean[], pieces: RegionMap): boolean {
  const n = w * h
  const { comp, compLabel, compArea } = pieces.get()
  const count = compArea.length
  const edge = new Float64Array(count)
  for (let i = 0; i < n; i++) {
    const x = i % w
    if (x + 1 < w && comp[i + 1] !== comp[i]) { edge[comp[i]]++; edge[comp[i + 1]]++ }
    if (i + w < n && comp[i + w] !== comp[i]) { edge[comp[i]]++; edge[comp[i + w]]++ }
  }
  // Trays: thin regions touching many shapes of one color.
  const shapesOf = new Map<number, Map<number, Set<number>>>()
  const note = (t: number, s: number) => {
    if (compArea[s] > RING_MOST) return
    let byLabel = shapesOf.get(t)
    if (!byLabel) shapesOf.set(t, (byLabel = new Map()))
    let set = byLabel.get(compLabel[s])
    if (!set) byLabel.set(compLabel[s], (set = new Set()))
    set.add(s)
  }
  for (let i = 0; i < n; i++) {
    const x = i % w
    if (x + 1 < w && comp[i + 1] !== comp[i]) { note(comp[i], comp[i + 1]); note(comp[i + 1], comp[i]) }
    if (i + w < n && comp[i + w] !== comp[i]) { note(comp[i], comp[i + w]); note(comp[i + w], comp[i]) }
  }
  const tray = new Map<number, number>() // tray component → the shapes' label
  for (const [t, byLabel] of shapesOf) {
    if (!drawn[compLabel[t]] || (2 * compArea[t]) / edge[t] > RING_WIDE) continue
    for (const [l, set] of byLabel) if (l !== compLabel[t] && set.size >= RING_SHAPES) tray.set(t, l)
  }
  if (!tray.size) return false
  // Each small shape of a tray's label: who holds its outline.
  const held = new Map<number, Map<number, number[]>>()
  const add = (s: number, i: number) => {
    let by = held.get(s)
    if (!by) held.set(s, (by = new Map()))
    let px = by.get(comp[i])
    if (!px) by.set(comp[i], (px = []))
    px.push(i)
  }
  const corner = new Map<number, number[]>()
  const labelsOfTrays = new Set(tray.values())
  for (let i = 0; i < n; i++) {
    const s = comp[i]
    if (compArea[s] > RING_MOST || !labelsOfTrays.has(compLabel[s])) continue
    const x = i % w
    if (x > 0 && comp[i - 1] !== s) add(s, i - 1)
    if (x + 1 < w && comp[i + 1] !== s) add(s, i + 1)
    if (i >= w && comp[i - w] !== s) add(s, i - w)
    if (i + w < n && comp[i + w] !== s) add(s, i + w)
    for (const j of [x > 0 ? i - w - 1 : -1, x + 1 < w ? i - w + 1 : -1, x > 0 ? i + w - 1 : -1, x + 1 < w ? i + w + 1 : -1])
      if (j >= 0 && j < n && comp[j] !== s) {
        let list = corner.get(s)
        if (!list) corner.set(s, (list = []))
        list.push(j)
      }
  }
  let changed = false
  for (const [s, by] of held) {
    if (by.size === 1) {
      // Held all round by the tray, but touching the outside at a corner.
      const [t] = by.keys()
      if (tray.get(t) !== compLabel[s]) continue
      for (const i of corner.get(s) ?? [])
        if (comp[i] !== t && labels[i] !== compLabel[s] && labels[i] !== compLabel[t]) {
          labels[i] = compLabel[t]
          changed = true
        }
      continue
    }
    if (by.size !== 2) continue
    const [[a, pa], [b, pb]] = [...by]
    const total = pa.length + pb.length
    const [t, out, px] = tray.get(a) === compLabel[s] ? [a, b, pb] : tray.get(b) === compLabel[s] ? [b, a, pa] : [-1, -1, pa]
    if (t < 0 || compLabel[out] === compLabel[s] || px.length > (1 - RING_HELD) * total) continue
    for (const i of px) labels[i] = compLabel[t]
    // And where the outside only touches the shape at a corner: four regions meeting at a point would still split its outline.
    for (const i of corner.get(s) ?? []) if (comp[i] === out) labels[i] = compLabel[t]
    changed = true
  }
  return changed
}
