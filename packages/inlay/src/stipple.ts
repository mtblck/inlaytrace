/**
 * Points spread by a density map, and the triangles between them: what the
 * low-poly look (lowpoly.ts) and the one-line plotter drawing (plotter.ts)
 * are built on. Both are plain arithmetic, no randomness: the same image and
 * options always give the same points.
 */
import type { Pt } from './path'

/**
 * About `count` points, more where `weight` is higher, spread evenly by
 * error diffusion (Floyd–Steinberg on the density, serpentine): each cell's
 * share of `count` adds up until it passes one half, and the rest moves on to
 * its neighbours, so points keep their distance without a random throw.
 * Thin densities leak their error off the edges before any cell fills, so the
 * weights are first summed into cells big enough to hold a fifth of a point
 * each on average, and the scale is then searched both ways for the count.
 * A cell holds one point at most, at its middle.
 */
export function spreadPoints(weight: Float32Array, w: number, h: number, count: number): Pt[] {
  let sum = 0
  for (let i = 0; i < weight.length; i++) sum += Math.max(0, weight[i]!)
  if (!(sum > 0) || count < 1) return []
  const c = Math.max(1, Math.floor(Math.sqrt((w * h * 0.2) / count)))
  const cw = Math.ceil(w / c)
  const ch = Math.ceil(h / c)
  const cells = new Float32Array(cw * ch)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[Math.floor(y / c) * cw + Math.floor(x / c)]! += Math.max(0, weight[y * w + x]!)
  // The cells' points, at their middles in the image's pixels.
  const at = (k: number) => diffuse(cells, cw, ch, k).map((p) => ({ x: Math.min(w, (p.x - 0.5) * c + c / 2), y: Math.min(h, (p.y - 0.5) * c + c / 2) }))
  let k = count / sum
  let best = at(k)
  // Bisected on the scale's logarithm: a few tries bring the count within a few percent.
  let lo = 0
  let hi = 0
  for (let tries = 0; tries < 8 && Math.abs(best.length - count) > count * 0.03; tries++) {
    if (best.length < count) lo = k
    else hi = k
    k = hi ? (lo ? Math.sqrt(lo * hi) : hi / 2) : k * 2
    const next = at(k)
    if (Math.abs(next.length - count) < Math.abs(best.length - count)) best = next
  }
  return best
}

function diffuse(weight: Float32Array, w: number, h: number, k: number): Pt[] {
  const e = new Float32Array(w * h)
  for (let i = 0; i < e.length; i++) e[i] = Math.min(1, Math.max(0, weight[i]!) * k)
  const out: Pt[] = []
  for (let y = 0; y < h; y++) {
    const back = y & 1
    for (let s = 0; s < w; s++) {
      const x = back ? w - 1 - s : s
      const i = y * w + x
      const v = e[i]!
      const on = v >= 0.5
      if (on) out.push({ x: x + 0.5, y: y + 0.5 })
      const err = v - (on ? 1 : 0)
      const dx = back ? -1 : 1
      if (x + dx >= 0 && x + dx < w) e[i + dx]! += (err * 7) / 16
      if (y + 1 < h) {
        if (x - dx >= 0 && x - dx < w) e[i + w - dx]! += (err * 3) / 16
        e[i + w]! += (err * 5) / 16
        if (x + dx >= 0 && x + dx < w) e[i + w + dx]! += err / 16
      }
    }
  }
  return out
}

/**
 * The Delaunay triangles of `pts` (Bowyer–Watson), as index triples, counter-clockwise on screen.
 * Give the hull's corners among the points (low-poly gives the image's corners and sides): the
 * triangle the points start inside is large but finite, so a few thin triangles at a hull of
 * scattered points can be missing.
 * The points are added left to right, so a triangle whose circle ends left of the next point is
 * done and left out of the search: about n·√n tests, not n². Repeated points are skipped.
 */
export function delaunay(pts: Pt[]): [number, number, number][] {
  const n = pts.length
  if (n < 3) return []
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const span = Math.max(maxX - minX, maxY - minY, 1) * 50
  const mx = (minX + maxX) / 2
  const my = (minY + maxY) / 2
  // The points, then a triangle far round them all, whose corners go at the end.
  const P = [...pts, { x: mx - span, y: my - span }, { x: mx + span, y: my - span }, { x: mx, y: my + span }]
  type Tri = { a: number; b: number; c: number; x: number; y: number; r2: number }
  const make = (a: number, b: number, c: number): Tri | null => {
    const A = P[a]!
    const B = P[b]!
    const C = P[c]!
    const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y))
    if (d === 0) return null
    const a2 = A.x * A.x + A.y * A.y
    const b2 = B.x * B.x + B.y * B.y
    const c2 = C.x * C.x + C.y * C.y
    const x = (a2 * (B.y - C.y) + b2 * (C.y - A.y) + c2 * (A.y - B.y)) / d
    const y = (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / d
    return { a, b, c, x, y, r2: (A.x - x) ** 2 + (A.y - y) ** 2 }
  }
  let open: Tri[] = [make(n, n + 1, n + 2)!]
  const done: Tri[] = []
  const order = pts.map((_, i) => i).sort((i, j) => pts[i]!.x - pts[j]!.x || pts[i]!.y - pts[j]!.y)
  let last = -1
  for (const i of order) {
    const p = P[i]!
    if (last >= 0 && P[last]!.x === p.x && P[last]!.y === p.y) continue
    last = i
    const keep: Tri[] = []
    const edges = new Map<number, [number, number]>()
    const key = (u: number, v: number) => (u < v ? u * (n + 3) + v : v * (n + 3) + u)
    const edge = (u: number, v: number) => {
      const k = key(u, v)
      if (edges.has(k)) edges.delete(k)
      else edges.set(k, [u, v])
    }
    for (const t of open) {
      const dx = p.x - t.x
      // Every later point is at least this far right: this triangle's circle can't hold one.
      if (dx > 0 && dx * dx > t.r2) {
        done.push(t)
        continue
      }
      if (dx * dx + (p.y - t.y) ** 2 < t.r2 * (1 - 1e-12)) {
        edge(t.a, t.b)
        edge(t.b, t.c)
        edge(t.c, t.a)
      } else keep.push(t)
    }
    for (const [u, v] of edges.values()) {
      const t = make(u, v, i)
      if (t) keep.push(t)
    }
    open = keep
  }
  const out: [number, number, number][] = []
  for (const t of [...done, ...open]) {
    if (t.a >= n || t.b >= n || t.c >= n) continue
    const A = P[t.a]!
    const B = P[t.b]!
    const C = P[t.c]!
    // Counter-clockwise with y down is a negative cross product.
    const cross = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x)
    if (cross === 0) continue
    out.push(cross < 0 ? [t.a, t.b, t.c] : [t.a, t.c, t.b])
  }
  return out
}
