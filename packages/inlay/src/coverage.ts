/**
 * Coverage: what the pixels round a small shape say of it. One between two flat colors is a measurement, the share of
 * it the shape covers. `sharesOf` reads those shares, and `cover` works out the same for a polygon, exactly, so the
 * two can be compared (drawn.ts).
 */
import { type Rgb } from './palette'
import { type Pt } from './path'
import { hypot3 } from './hypot'
import { type Chain } from './chains'
import { VOID } from './regions'

/** Two colors nearer than this (RGB) say too little of the share between them. */
const CONTRAST = 48
/** Pixels read round the shape. */
const MARGIN = 2
/** The least part of the pixels along the edge that must be the two colors' alone. */
const KNOWN = 0.75
/**
 * How much of a pixel enlarging a picture spreads into the one each side: smoothly, as a canvas does up to 2× (Fine
 * detail), and with a blur of half the factor too, as the app does past it for a small image. Measured on small shapes
 * of known size (docs/design-notes.md, #147).
 */
const BLUR = 0.125
const BLUR_SMALL = 0.22
const BLURRED_FROM = 2
/** Rounds of taking that spread back out. */
const SHARPEN = 6

/** The share of each pixel round a loop that its shape covers (`want`), and how much each pixel says (`weight`, 0 where another shape is in it), in a window at (x0, y0). In blocks of `block` px. */
export type Shares = { x0: number; y0: number; w: number; h: number; want: Float64Array; weight: Float64Array; known: number; block: number }

/**
 * Reads `Shares` for a closed chain between two flat colors, or null where the pixels don't say enough. A picture
 * enlarged `scale` times before tracing says no more than it did, spread over more pixels, so there a "pixel" is a
 * block of that many a side: about one of the picture's own.
 */
export function sharesOf(c: Chain, comp: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbOf: (id: number) => Rgb, lossy: boolean, scale = 1): Shares | null {
  const block = Math.max(1, Math.round(scale))
  const pts = block > 1 ? c.pts.map((p) => ({ x: p.x / block, y: p.y / block })) : c.pts
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  let area = 0
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k]
    const q = pts[(k + 1) % pts.length]
    area += p.x * q.y - q.x * p.y
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  // Walking with the inside on the right (screen coordinates, y down) is a positive area.
  const inside = area > 0 ? c.right : c.left
  const outside = area > 0 ? c.left : c.right
  if (inside === VOID || outside === VOID) return null
  const A = rgbOf(inside)
  const B = rgbOf(outside)
  const d: Rgb = [A[0] - B[0], A[1] - B[1], A[2] - B[2]]
  const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  if (len2 < CONTRAST * CONTRAST) return null
  const dLum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2]
  // A JPEG keeps color at half resolution: its blends are read from brightness or not at all.
  if (lossy && Math.abs(dLum) < CONTRAST) return null
  x0 = Math.floor(x0) - MARGIN
  y0 = Math.floor(y0) - MARGIN
  const W = Math.ceil(x1) + MARGIN - x0
  const H = Math.ceil(y1) + MARGIN - y0
  // How much of each pixel lies inside the loop: another shape's hole in it still counts as inside.
  const filled = cover(pts, x0, y0, W, H).map(Math.abs)
  const want = new Float64Array(W * H)
  const weight = new Float64Array(W * H)
  // Which of the two sides a pixel holds: 1 the inside, 2 the outside, 4 something else.
  const holds = new Uint8Array(W * H)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++)
      for (let v = 0; v < block; v++)
        for (let u = 0; u < block; u++) {
          const x = (x0 + i) * block + u
          const y = (y0 + j) * block + v
          const id = x < 0 || y < 0 || x >= w || y >= h ? VOID : comp[y * w + x]
          holds[j * W + i] |= id === inside ? 1 : id === outside ? 2 : 4
        }
  let edge = 0
  let known = 0
  // Pixels between the two colors: an enlarged picture has them all along its edges.
  let soft = 0
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const n = j * W + i
      const isIn = filled[n] > 0.5
      want[n] = isIn ? 1 : 0
      let near = false
      let other = false
      for (let m = Math.max(0, j - 1); m <= Math.min(H - 1, j + 1); m++)
        for (let l = Math.max(0, i - 1); l <= Math.min(W - 1, i + 1); l++) {
          const f = filled[m * W + l]
          if (holds[m * W + l] & 4) other = true
          if (f > 0.5 !== isIn || (f > 0.01 && f < 0.99)) near = true
        }
      if (!near) {
        weight[n] = holds[n] === (isIn ? 1 : 2) ? 1 : 0
        continue
      }
      edge++
      if (other) continue
      const p = [0, 0, 0]
      for (let v = 0; v < block; v++)
        for (let u = 0; u < block; u++) {
          const k = (((y0 + j) * block + v) * w + (x0 + i) * block + u) * 4
          for (let e = 0; e < 3; e++) p[e] += (rgba[k + e] - B[e]) / (block * block)
          const l = ((rgba[k] - B[0]) * d[0] + (rgba[k + 1] - B[1]) * d[1] + (rgba[k + 2] - B[2]) * d[2]) / len2
          if (l > 0.1 && l < 0.9) soft++
        }
      let t = (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / len2
      if (!lossy && hypot3(p[0] - t * d[0], p[1] - t * d[1], p[2] - t * d[2]) > Math.sqrt(len2) / 4) continue
      if (lossy) t = (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / dLum
      want[n] = Math.min(1, Math.max(0, t))
      weight[n] = 1
      known++
    }
  if (!edge || known < KNOWN * edge) return null
  // Enlarged with hard steps, a block's share is the steps', and says nothing of the shape.
  if (block > 1 && soft < known) return null
  return { x0, y0, w: W, h: H, want: block > 1 ? sharper(want, W, H, scale > BLURRED_FROM ? BLUR_SMALL : BLUR) : want, weight, known, block }
}

/** Shares as they were before the picture was enlarged, which spread each pixel into its neighbors: what, spread again, gives these. */
function sharper(seen: Float64Array, W: number, H: number, by: number): Float64Array {
  const out = Float64Array.from(seen)
  const across = new Float64Array(W * H)
  for (let round = 0; round < SHARPEN; round++) {
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) across[j * W + i] = (1 - 2 * by) * out[j * W + i] + by * (out[j * W + Math.max(0, i - 1)] + out[j * W + Math.min(W - 1, i + 1)])
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const spread = (1 - 2 * by) * across[j * W + i] + by * (across[Math.max(0, j - 1) * W + i] + across[Math.min(H - 1, j + 1) * W + i])
        out[j * W + i] = Math.min(1, Math.max(0, out[j * W + i] + seen[j * W + i] - spread))
      }
  }
  return out
}

let sums = new Float64Array(0)
const roomFor = (n: number) => {
  if (sums.length < n) sums = new Float64Array(n)
}
/** Adds one side of a polygon to the running sums of a window's rows (row stride W + 2), `by` times. */
function side(acc: Float64Array, a: Pt, b: Pt, by: number, x0: number, y0: number, W: number, H: number) {
  if (a.y === b.y) return
  const dir = a.y < b.y ? by : -by
  const p = a.y < b.y ? a : b
  const q = a.y < b.y ? b : a
  const slope = (q.x - p.x) / (q.y - p.y)
  const top = Math.max(p.y - y0, 0)
  const bottom = Math.min(q.y - y0, H)
  for (let j = Math.floor(top); j < bottom; j++) {
    const ya = Math.max(top, j)
    const dy = Math.min(bottom, j + 1) - ya
    if (dy <= 0) continue
    let xa = p.x - x0 + (ya + y0 - p.y) * slope
    let xb = xa + dy * slope
    if (xa > xb) {
      const swap = xa
      xa = xb
      xb = swap
    }
    xa = Math.min(W, Math.max(0, xa))
    xb = Math.min(W, Math.max(0, xb))
    const s = dir * dy
    const i0 = Math.floor(xa)
    const row = j * (W + 2)
    if (xb <= i0 + 1) {
      const mid = (xa + xb) / 2 - i0
      acc[row + i0] += s * (1 - mid)
      acc[row + i0 + 1] += s * mid
      continue
    }
    // Slanting over several pixels: each takes the change in what lies right of the side.
    const per = s / (xb - xa)
    let before = 0.5 * per * (i0 + 1 - xa) ** 2
    acc[row + i0] += before
    const i1 = Math.ceil(xb)
    for (let i = i0 + 1; i < i1; i++) {
      const r = Math.min(xb, i + 1)
      const c = per * (i - xa) + per * (r - i) * (i + 1 - (i + r) / 2)
      acc[row + i] += c - before
      before = c
    }
    acc[row + i1] += s - before
  }
}

/** The share of each pixel of a window that a closed polygon covers, exactly; negative for one turning the other way. */
export function cover(poly: Pt[], x0: number, y0: number, W: number, H: number, into = new Float64Array(W * H)): Float64Array {
  const R = W + 2
  roomFor(R * H)
  sums.fill(0, 0, R * H)
  for (let k = 0; k < poly.length; k++) side(sums, poly[k], poly[(k + 1) % poly.length], 1, x0, y0, W, H)
  for (let j = 0; j < H; j++) {
    let run = 0
    for (let i = 0; i < W; i++) into[j * W + i] = run += sums[j * R + i]
  }
  return into
}

/** How a window's coverage changes from one polygon to another of as many points: the first row changed and the one past the last. */
export function change(from: Pt[], to: Pt[], s: Shares, by: number, into: Float64Array): [number, number] {
  const { x0, y0, w: W, h: H } = s
  const n = from.length
  let lo = Infinity
  let hi = -Infinity
  const moved = (k: number) => from[k].x !== to[k].x || from[k].y !== to[k].y
  for (let k = 0; k < n; k++) {
    const l = (k + 1) % n
    if (!moved(k) && !moved(l)) continue
    lo = Math.min(lo, from[k].y, from[l].y, to[k].y, to[l].y)
    hi = Math.max(hi, from[k].y, from[l].y, to[k].y, to[l].y)
  }
  const r0 = Math.max(0, Math.floor(lo - y0))
  const r1 = Math.min(H, Math.ceil(hi - y0))
  if (!(r0 < r1)) return [0, 0]
  const R = W + 2
  roomFor(R * H)
  sums.fill(0, r0 * R, r1 * R)
  for (let k = 0; k < n; k++) {
    const l = (k + 1) % n
    if (!moved(k) && !moved(l)) continue
    side(sums, to[k], to[l], by, x0, y0, W, H)
    side(sums, from[k], from[l], -by, x0, y0, W, H)
  }
  for (let j = r0; j < r1; j++) {
    let run = 0
    for (let i = 0; i < W; i++) into[j * W + i] = run += sums[j * R + i]
  }
  return [r0, r1]
}

/** The squared difference between a shape's coverage and the image's, in px². */
export function errorOf(got: Float64Array, s: Shares) {
  let e = 0
  for (let i = 0; i < got.length; i++) e += s.weight[i] * (got[i] - s.want[i]) ** 2
  return e
}
