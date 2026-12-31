/**
 * Outlines from a grid, for the 3D print card (make/print3d/model.ts): a
 * region is where a field is above zero, its edge is found between cell
 * centers by marching squares (so it runs smooth, not in steps), thinned to
 * the points that matter, and returned as polygons with their holes. Also the
 * signed distance to a region's edge, which the cookie cutter's wall and the
 * keychain's border are measured on.
 */
import type { Pt } from '../../lib/pathdata'

/**
 * One outline with the holes in it, in mm, y down as the drawing is. `exact` is the same before thinning:
 * thinning can, rarely, cross a hole over its outline where they run close, and then the exact rings are used.
 */
export type Polygon = { outer: Pt[]; holes: Pt[][]; exact?: { outer: Pt[]; holes: Pt[][] } }

/** A field over a w × h block of cells; above zero is inside. */
export type Field = { w: number; h: number; v: Float32Array }

export const ringArea = (r: Pt[]) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j].x - r[i].x) * (r[j].y + r[i].y)
  return a / 2
}

function inside(p: Pt, r: Pt[]) {
  let on = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]
    const b = r[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on
  }
  return on
}

/**
 * The edges where `f` crosses zero, as closed rings in cell coordinates (cell i's center is x = i).
 * Cells outside the block count as outside, so every ring closes. Every ring goes round its inside the
 * same way, so an outline and a hole wind opposite ways.
 */
export function marchingSquares(f: Field): Pt[][] {
  const { w, h, v } = f
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= h ? -1 : v[j * w + i])
  // Edge ids: the horizontal edge from (i, j) to (i + 1, j), and the vertical one from (i, j) to (i, j + 1), for i, j from -1.
  const W = w + 1
  const hEdge = (i: number, j: number) => (j + 1) * W + (i + 1)
  const vEdge = (i: number, j: number) => (h + 2) * W + (j + 1) * W + (i + 1)
  const next = new Map<number, number>()
  const point = new Map<number, Pt>()
  const cross = (id: number, x0: number, y0: number, a: number, x1: number, y1: number, b: number) => {
    if (!point.has(id)) {
      const t = a / (a - b)
      point.set(id, { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t })
    }
    return id
  }
  const crossings: { id: number; enter: boolean }[] = []
  for (let j = -1; j < h; j++)
    for (let i = -1; i < w; i++) {
      const tl = at(i, j)
      const tr = at(i + 1, j)
      const br = at(i + 1, j + 1)
      const bl = at(i, j + 1)
      const ins = (tl > 0 ? 1 : 0) | (tr > 0 ? 2 : 0) | (br > 0 ? 4 : 0) | (bl > 0 ? 8 : 0)
      if (ins === 0 || ins === 15) continue
      // Round the cell clockwise on screen: top, right, bottom, left; a crossing enters or leaves the inside.
      crossings.length = 0
      if (tl > 0 !== tr > 0) crossings.push({ id: cross(hEdge(i, j), i, j, tl, i + 1, j, tr), enter: tr > 0 })
      if (tr > 0 !== br > 0) crossings.push({ id: cross(vEdge(i + 1, j), i + 1, j, tr, i + 1, j + 1, br), enter: br > 0 })
      if (br > 0 !== bl > 0) crossings.push({ id: cross(hEdge(i, j + 1), i + 1, j + 1, br, i, j + 1, bl), enter: bl > 0 })
      if (bl > 0 !== tl > 0) crossings.push({ id: cross(vEdge(i, j), i, j + 1, bl, i, j, tl), enter: tl > 0 })
      const n = crossings.length
      // Each leaving crossing joins an entering one: the one before it (the inside run it closes), or, at a
      // saddle whose middle is inside, the one after it, so the two inside corners join through the middle.
      const joined = n === 4 && (tl + tr + br + bl) / 4 > 0
      for (let k = 0; k < n; k++) {
        if (crossings[k].enter) continue
        const to = crossings[(k + (joined ? 1 : n - 1)) % n]
        next.set(crossings[k].id, to.id)
      }
    }
  const rings: Pt[][] = []
  for (const start of next.keys()) {
    if (!point.has(start)) continue
    const ring: Pt[] = []
    let id: number | undefined = start
    while (id !== undefined && point.has(id)) {
      ring.push(point.get(id)!)
      point.delete(id)
      id = next.get(id)
    }
    if (ring.length >= 3) rings.push(ring)
  }
  return rings
}

/** The ring with only the points more than `tol` off the line through their neighbors (Douglas–Peucker, both halves). */
export function simplify(ring: Pt[], tol: number): Pt[] {
  const n = ring.length
  if (n <= 4) return ring
  let far = 0
  let best = -1
  for (let i = 1; i < n; i++) {
    const d = (ring[i].x - ring[0].x) ** 2 + (ring[i].y - ring[0].y) ** 2
    if (d > best) {
      best = d
      far = i
    }
  }
  const keep = new Uint8Array(n)
  keep[0] = keep[far] = 1
  const stack: [number, number][] = [
    [0, far],
    [far, n],
  ]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const p = ring[a]
    const q = ring[b % n]
    const dx = q.x - p.x
    const dy = q.y - p.y
    const len = Math.hypot(dx, dy) || 1
    let idx = -1
    let max = tol
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((ring[i].x - p.x) * dy - (ring[i].y - p.y) * dx) / len
      if (d > max) {
        max = d
        idx = i
      }
    }
    if (idx < 0) continue
    keep[idx] = 1
    stack.push([a, idx], [idx, b])
  }
  const out = ring.filter((_, i) => keep[i])
  return out.length >= 3 ? out : ring
}

/**
 * The region where `f` is above zero as polygons in mm: rings from marching squares, mapped by `toMm`,
 * thinned to `tol` mm, rings under `minArea` mm² dropped, and each hole put in the smallest outline round it.
 */
export function polygonsOf(f: Field, toMm: (p: Pt) => Pt, tol: number, minArea: number): Polygon[] {
  type Ring = { ring: Pt[]; exact: Pt[] }
  const outers: (Ring & { area: number; holes: Ring[] })[] = []
  const holes: Ring[] = []
  for (const found of marchingSquares(f)) {
    const exact = found.map(toMm)
    const a = ringArea(exact)
    if (Math.abs(a) < minArea) continue
    const ring = simplify(exact, tol)
    // marchingSquares winds outlines one way (positive here, y down) and holes the other.
    if (a > 0) outers.push({ ring, exact, area: a, holes: [] })
    else holes.push({ ring, exact })
  }
  outers.sort((p, q) => p.area - q.area)
  for (const hole of holes) {
    const p = hole.exact[0]
    const home = outers.find((o) => inside(p, o.exact))
    home?.holes.push(hole)
  }
  return outers.map((o) => ({ outer: o.ring, holes: o.holes.map((h) => h.ring), exact: { outer: o.exact, holes: o.holes.map((h) => h.exact) } }))
}

/** Squared distance to the nearest true cell along one line (Felzenszwalb and Huttenlocher's lower envelope). */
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
    d[q] = (q - v[k]) ** 2 + f[v[k]]
  }
}

/** For every cell, the distance in cells to the nearest cell where `on` is set (0 on one). */
export function distanceTo(on: Uint8Array, w: number, h: number): Float32Array {
  const BIG = 1e12
  const g = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) g[i] = on[i] ? 0 : BIG
  const n = Math.max(w, h)
  const f = new Float64Array(n)
  const d = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  for (let i = 0; i < w; i++) {
    for (let j = 0; j < h; j++) f[j] = g[j * w + i]
    edt1(f, h, d, v, z)
    for (let j = 0; j < h; j++) g[j * w + i] = d[j]
  }
  const out = new Float32Array(w * h)
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) f[i] = g[j * w + i]
    edt1(f, w, d, v, z)
    for (let i = 0; i < w; i++) out[j * w + i] = Math.sqrt(d[i])
  }
  return out
}

/** The signed distance in cells to the edge of `on`: below zero inside, above outside, zero half a cell out from the outer cells' centers. */
export function signedDistance(on: Uint8Array, w: number, h: number): Float32Array {
  const off = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) off[i] = on[i] ? 0 : 1
  const out = distanceTo(on, w, h)
  const inn = distanceTo(off, w, h)
  for (let i = 0; i < w * h; i++) out[i] = on[i] ? -(inn[i] - 0.5) : out[i] - 0.5
  return out
}

/** A 0/1 mask blurred over 3 × 3 cells less a half: above zero inside, with edges between cells. */
export function maskField(on: Uint8Array, w: number, h: number): Field {
  const v = new Float32Array(w * h)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let s = 0
      for (let dj = -1; dj <= 1; dj++) {
        const y = j + dj
        if (y < 0 || y >= h) continue
        for (let di = -1; di <= 1; di++) {
          const x = i + di
          if (x >= 0 && x < w) s += on[y * w + x]
        }
      }
      v[j * w + i] = s / 9 - 0.5
    }
  return { w, h, v }
}
