/**
 * Which of a drawing's shapes are its background: filled, and showing across
 * at least 95% of the drawing's width and height. What shows is what a shape
 * paints that no opaque filled shape painted after it covers, not its written
 * outline: cut out, a shape is written whole under the shapes painted on it,
 * so the sky's path spans the frame when the ground is painted on it, though
 * only the top half of it shows. The same measure as inlaytrace's sticker
 * (packages/inlay/src/background.ts), so the art the backing is made for and
 * the art drawn on it agree; keep the two alike.
 */
import { parsePath, type Pt, type Subpath } from 'inlaytrace'

/** A shape showing across at least this share of the drawing's width and height is its background. */
export const BACKGROUND = 0.95
/** Rows sampled down the drawing. */
const ROWS = 256
/** A piece showing narrower than this, in px, doesn't count: where an edge shared with a shape on it was flattened a hair apart. */
const SLIVER = 0.5

export type BackgroundShape = { d: string; stroke?: number; opacity?: number }

/** The indices of `paths` (in paint order, bottom first) that are the drawing's background. */
export function backgroundsOf(paths: readonly BackgroundShape[], width: number, height: number): Set<number> {
  const out = new Set<number>()
  if (!(width > 0 && height > 0)) return out
  const subs = paths.map((p) => parsePath(p.d))
  // Only a shape whose outline spans the drawing can show across it.
  const candidates: number[] = []
  paths.forEach((p, i) => {
    if (p.stroke) return
    const b = boundsOf(subs[i]!)
    if (b && b.x1 - b.x0 >= BACKGROUND * width && b.y1 - b.y0 >= BACKGROUND * height) candidates.push(i)
  })
  if (!candidates.length) return out

  const step = height / ROWS
  const ys = Array.from({ length: ROWS }, (_, k) => (k + 0.5) * step)
  /** Each row's crossings by the shapes added so far: shape, x, winding. */
  const rows: number[][] = Array.from({ length: ROWS }, () => [])
  const cross = (i: number, into: number[][]) => {
    for (const s of subs[i]!) {
      const ring = flatten(s)
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k]!
        const b = ring[(k + 1) % ring.length]!
        if (a.y === b.y) continue
        const [p, q] = a.y < b.y ? [a, b] : [b, a]
        const from = Math.max(0, Math.ceil(p.y / step - 0.5))
        const to = Math.min(ROWS - 1, Math.ceil(q.y / step - 0.5) - 1)
        for (let r = from; r <= to; r++) into[r]!.push(i, p.x + ((ys[r]! - p.y) / (q.y - p.y)) * (q.x - p.x), a.y < b.y ? 1 : -1)
      }
    }
  }
  // From the top down: each candidate against every opaque filled shape painted after it.
  let added = paths.length
  for (let c = candidates.length - 1; c >= 0; c--) {
    const i = candidates[c]!
    for (; added > i + 1; ) {
      added--
      const p = paths[added]!
      if (!p.stroke && (p.opacity === undefined || p.opacity >= 1)) cross(added, rows)
    }
    const own: number[][] = Array.from({ length: ROWS }, () => [])
    cross(i, own)
    let x0 = Infinity
    let x1 = -Infinity
    let r0 = -1
    let r1 = -1
    for (let r = 0; r < ROWS; r++) {
      const mine = spans(own[r]!)
      if (!mine.length) continue
      for (const [a, b] of subtract(mine, union(spans(rows[r]!)))) {
        if (b - a < SLIVER) continue
        x0 = Math.min(x0, a)
        x1 = Math.max(x1, b)
        if (r0 < 0) r0 = r
        r1 = r
      }
    }
    if (r0 >= 0 && x1 - x0 >= BACKGROUND * width && (r1 - r0 + 1) * step >= BACKGROUND * height) out.add(i)
  }
  return out
}

/** A row's crossings (shape, x, winding) as the spans each shape fills, by the nonzero rule. */
function spans(row: number[]): [number, number][] {
  const xs: { i: number; x: number; d: number }[] = []
  for (let k = 0; k < row.length; k += 3) xs.push({ i: row[k]!, x: row[k + 1]!, d: row[k + 2]! })
  xs.sort((a, b) => a.i - b.i || a.x - b.x)
  const out: [number, number][] = []
  let wind = 0
  for (let k = 0; k < xs.length; k++) {
    if (k && xs[k]!.i !== xs[k - 1]!.i) wind = 0
    wind += xs[k]!.d
    const next = xs[k + 1]
    if (wind && next && next.i === xs[k]!.i && next.x > xs[k]!.x) out.push([xs[k]!.x, next.x])
  }
  return out
}

/** Spans merged where they meet or overlap, left to right. */
function union(s: [number, number][]): [number, number][] {
  s.sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const [a, b] of s) {
    const last = out[out.length - 1]
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/** What of `s` the merged spans `cover` leave. */
function subtract(s: [number, number][], cover: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  for (const [a0, b] of union(s)) {
    let a = a0
    for (const [c, d] of cover) {
      if (d <= a || c >= b) continue
      if (c > a) out.push([a, c])
      a = Math.max(a, d)
    }
    if (a < b) out.push([a, b])
  }
  return out
}

/** A subpath's nodes and handles' bounds (a curve stays inside them). */
function boundsOf(subs: Subpath[]) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of subs)
    for (const n of s.nodes)
      for (const q of [n, n.in, n.out]) {
        if (!q) continue
        x0 = Math.min(x0, q.x)
        y0 = Math.min(y0, q.y)
        x1 = Math.max(x1, q.x)
        y1 = Math.max(y1, q.y)
      }
  return x0 <= x1 ? { x0, y0, x1, y1 } : null
}

/** A subpath as a closed ring: each node, and along a curve a point every 2 px or so (by its control polygon). An open one is closed, as a fill closes it. */
function flatten(s: Subpath): Pt[] {
  const out: Pt[] = []
  const n = s.nodes.length
  for (let i = 0; i < n; i++) {
    const a = s.nodes[i]!
    out.push({ x: a.x, y: a.y })
    if (i === n - 1 && !s.closed) break
    const b = s.nodes[(i + 1) % n]!
    if (!a.out && !b.in) continue
    const c1 = a.out ?? a
    const c2 = b.in ?? b
    const len = Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(b.x - c2.x, b.y - c2.y)
    const k = Math.min(64, Math.max(1, Math.ceil(len / 2)))
    for (let j = 1; j < k; j++) {
      const t = j / k
      const u = 1 - t
      out.push({
        x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
        y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
      })
    }
  }
  return out
}
