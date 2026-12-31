/**
 * "Too thin to cut": the parts of a drawing's pieces narrower than a blade or
 * a laser can cut cleanly. A vinyl blade tears a sliver as it turns and it
 * won't weed; a laser burns away a part not much wider than its kerf, and
 * thin wood snaps.
 *
 * Each piece (a filled shape, as its own cut outline) is drawn into a bitmap
 * and opened by a disk as wide as the thinnest part allowed: whatever the
 * disk can't reach is thinner than that. A sharp point always loses a little
 * to the disk, so a thin bit counts only where it joins two wider parts (a
 * neck), stands alone (a whole thin piece), or is long enough to be a
 * strand of its own (about twice the width allowed).
 *
 * The distance transform is the one `packages/inlay/src/sticker.ts` uses,
 * copied: the package keeps it to itself.
 */
import { flatten } from '../lib/polyline'
import { parsePath, type Pt } from '../lib/pathdata'
import type { Drawable } from '../lib/vectorExport'
import { MOST_SPOTS } from './options'

/** A place on a thin part, in drawing px, to circle: a long part has one every few widths along it. */
export type ThinSpot = { x: number; y: number; r: number }

/** What the check found: how many thin parts, and the spots to circle on them. `coarse`: the drawing is too big for the width to be checked at all. */
export type ThinFound = { parts: number; spots: ThinSpot[]; coarse?: boolean }

/** Bitmap pixels, all pieces together, at most: the check's resolution drops on a big drawing to stay within it. */
const BUDGET = 2_000_000
/** Below this disk radius in cells, a bitmap can't tell a thin part from a wide one. */
const LEAST_DISK = 1.5
/** The disk's radius in bitmap pixels, at best. */
const DISK_PX = 3
/** A spot covers this many times the width allowed, so a long part is circled along its length, not in one big ring. */
const SPOT_SPAN = 3

/** Squared distance to the nearest 0 cell, along one line (Felzenszwalb and Huttenlocher's lower envelope). */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0
  v[0] = 0
  z[0] = -Infinity
  z[1] = Infinity
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k--
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = Infinity
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
  }
}

/** Each cell's squared distance to the nearest cell where `seed` is set. */
export function distance2(seed: Uint8Array, w: number, h: number): Float64Array {
  const BIG = 1e20
  const out = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = seed[i] ? 0 : BIG
  const m = Math.max(w, h)
  const f = new Float64Array(m)
  const d = new Float64Array(m)
  const v = new Int32Array(m)
  const z = new Float64Array(m + 1)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = out[y * w + x]
    edt1(f, h, d, v, z)
    for (let y = 0; y < h; y++) out[y * w + x] = d[y]
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = out[y * w + x]
    edt1(f, w, d, v, z)
    for (let x = 0; x < w; x++) out[y * w + x] = d[x]
  }
  return out
}

/** Rings filled by the nonzero rule into a `w` × `h` bitmap, a cell set where its center is inside. Points are in bitmap cells. */
export function fill(rings: Pt[][], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h)
  const xs: { x: number; dir: number }[] = []
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5
    xs.length = 0
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const a = r[i]
        const b = r[(i + 1) % r.length]
        if (a.y <= cy === b.y <= cy) continue
        xs.push({ x: a.x + ((cy - a.y) * (b.x - a.x)) / (b.y - a.y), dir: b.y > a.y ? 1 : -1 })
      }
    }
    xs.sort((p, q) => p.x - q.x)
    let wind = 0
    for (let i = 0; i + 1 < xs.length; i++) {
      wind += xs[i].dir
      if (!wind) continue
      // Inside between this crossing and the next: the cells whose centers lie there.
      const x0 = Math.max(0, Math.ceil(xs[i].x - 0.5))
      const x1 = Math.min(w - 1, Math.ceil(xs[i + 1].x - 0.5) - 1)
      for (let x = x0; x <= x1; x++) out[y * w + x] = 1
    }
  }
  return out
}

/** 4-connected components of the set cells: each cell's label (0 where unset, 1 up) and how many there are. */
function components(set: Uint8Array, w: number, h: number): { label: Int32Array; count: number } {
  const label = new Int32Array(w * h)
  const stack: number[] = []
  let count = 0
  for (let i = 0; i < w * h; i++) {
    if (!set[i] || label[i]) continue
    count++
    label[i] = count
    stack.push(i)
    while (stack.length) {
      const c = stack.pop()!
      const x = c % w
      const y = (c - x) / w
      const visit = (n: number) => {
        if (set[n] && !label[n]) {
          label[n] = count
          stack.push(n)
        }
      }
      if (x > 0) visit(c - 1)
      if (x < w - 1) visit(c + 1)
      if (y > 0) visit(c - w)
      if (y < h - 1) visit(c + w)
    }
  }
  return { label, count }
}

/** The thin parts of one piece's bitmap, as bitmap boxes. `r` is the disk's radius in cells. */
export function thinIn(inside: Uint8Array, w: number, h: number, r: number): { area: number; pixels: number[] }[] {
  const outside = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) outside[i] = inside[i] ? 0 : 1
  const toEdge = distance2(outside, w, h)
  const r2 = r * r
  const core = new Uint8Array(w * h)
  let any = false
  for (let i = 0; i < w * h; i++) {
    if (!inside[i] || toEdge[i] <= r2) continue
    core[i] = 1
    any = true
  }
  const opened = new Uint8Array(w * h)
  if (any) {
    const toCore = distance2(core, w, h)
    for (let i = 0; i < w * h; i++) opened[i] = inside[i] && toCore[i] <= r2 ? 1 : 0
  }
  const thin = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) thin[i] = inside[i] && !opened[i] ? 1 : 0
  const cores = components(opened, w, h)
  const bits = components(thin, w, h)
  const boxes = Array.from({ length: bits.count + 1 }, () => ({ area: 0, pixels: [] as number[], touches: new Set<number>() }))
  for (let i = 0; i < w * h; i++) {
    const b = bits.label[i]
    if (!b) continue
    const x = i % w
    const y = (i - x) / w
    const box = boxes[b]
    box.area++
    box.pixels.push(i)
    if (x > 0 && cores.label[i - 1]) box.touches.add(cores.label[i - 1])
    if (x < w - 1 && cores.label[i + 1]) box.touches.add(cores.label[i + 1])
    if (y > 0 && cores.label[i - w]) box.touches.add(cores.label[i - w])
    if (y < h - 1 && cores.label[i + w]) box.touches.add(cores.label[i + w])
  }
  // A strand: as much area as a part half the width allowed and twice as long.
  const strand = Math.max(4, r2)
  return boxes.slice(1).filter((b) => b.area > 1 && (b.touches.size !== 1 || b.area >= 4 * strand))
}

/**
 * The drawing's parts thinner than `least` (drawing px), each counted once
 * and circled along its length, the shapes checked one by one (the strokes,
 * being lines, are not).
 */
export function thinParts(drawing: Drawable, least: number): ThinFound {
  const found: ThinFound = { parts: 0, spots: [] }
  if (!(least > 0)) return found
  const pieces = drawing.paths
    .filter((p) => p.stroke == null)
    .map((p) => parsePath(p.d).filter((s) => s.closed && s.nodes.length > 2).map((s) => flatten(s)))
    .filter((rings) => rings.length)
    .map((rings) => {
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (const r of rings)
        for (const p of r) {
          x0 = Math.min(x0, p.x)
          y0 = Math.min(y0, p.y)
          x1 = Math.max(x1, p.x)
          y1 = Math.max(y1, p.y)
        }
      return { rings, x0: x0 - least, y0: y0 - least, x1: x1 + least, y1: y1 + least }
    })
  const area = pieces.reduce((a, p) => a + (p.x1 - p.x0) * (p.y1 - p.y0), 0)
  if (!area) return found
  // Cells per drawing px: the disk DISK_PX cells across its radius, or what the budget allows.
  const k = Math.min((2 * DISK_PX) / least, Math.sqrt(BUDGET / area))
  const r = (least / 2) * k
  if (r < LEAST_DISK) return { ...found, coarse: true }
  const span = SPOT_SPAN * least * k
  for (const p of pieces) {
    const w = Math.max(1, Math.ceil((p.x1 - p.x0) * k))
    const h = Math.max(1, Math.ceil((p.y1 - p.y0) * k))
    const rings = p.rings.map((ring) => ring.map((q) => ({ x: (q.x - p.x0) * k, y: (q.y - p.y0) * k })))
    for (const part of thinIn(fill(rings, w, h), w, h, r)) {
      found.parts++
      // One spot for each stretch of the part a few widths long: the middle of its cells there.
      const at = new Map<string, { x: number; y: number; n: number }>()
      for (const i of part.pixels) {
        const x = (i % w) + 0.5
        const y = Math.floor(i / w) + 0.5
        const key = `${Math.floor(x / span)},${Math.floor(y / span)}`
        const c = at.get(key) ?? { x: 0, y: 0, n: 0 }
        c.x += x
        c.y += y
        c.n++
        at.set(key, c)
      }
      for (const c of at.values()) found.spots.push({ x: p.x0 + c.x / c.n / k, y: p.y0 + c.y / c.n / k, r: (span / 2 / k) * 1.2 })
      if (found.parts >= MOST_SPOTS) return found
    }
  }
  return found
}
