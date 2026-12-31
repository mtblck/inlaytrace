/**
 * The low-poly look (`preset: 'lowpoly'`): a photo or drawing as flat
 * triangles. Points are spread over the image, more of them along its edges
 * (where the brightness or the outline changes fastest) so the triangles' sides follow
 * them; the points are joined into Delaunay triangles, and each triangle is
 * filled with the average of the pixels it covers, snapped to a palette
 * (`colors` picked as Poster picks them, or your own `palette`). Triangles
 * of one color are one path. Nothing random: the same image and options
 * always give the same triangles.
 */
import type { InlayResult, InlayPath } from './inlay'
import { oklab, quantizePalette, type Rgb } from './palette'
import type { Pt } from './path'
import { delaunay, spreadPoints } from './stipple'

export type LowPolyOptions = {
  /** About how many triangles. Default 2000. */
  triangles?: number
  /** At most this many colors, picked from the image. Default 32. */
  colors?: number
  /** Fill with exactly these colors (lower-case #rrggbb) instead. */
  palette?: string[]
}

/** Each triangle is grown this far (px) from its middle, so the seams between two colors don't show the background. */
const GROW = 0.3
/** How much of an edge's pull every pixel has anyway, as a share of the average: flat areas still get some points. */
const FLOOR = 0.15

export function lowPoly(px: ArrayLike<number>, width: number, height: number, o: LowPolyOptions = {}): InlayResult {
  const w = width
  const h = height
  const total = Math.max(2, Math.round(o.triangles ?? 2000))
  const pts = points(px, w, h, total)
  const tris = delaunay(pts)
  const palette = o.palette?.length ? o.palette : quantizePalette(px, Math.max(1, Math.round(o.colors ?? 32)))
  const labs = palette.map((hex) => oklab(rgbOf(hex)))
  const parts = new Map<string, string[]>()
  for (const [a, b, c] of tris) {
    const A = pts[a]!
    const B = pts[b]!
    const C = pts[c]!
    const mean = meanOf(px, w, h, A, B, C)
    // Mostly see-through: the background a cut-out image left. Not filled.
    if (!mean || mean[3] < 128 || !palette.length) continue
    const lab = oklab([mean[0], mean[1], mean[2]])
    let best = 0
    let near = Infinity
    for (let k = 0; k < labs.length; k++) {
      const d = (labs[k]![0] - lab[0]) ** 2 + (labs[k]![1] - lab[1]) ** 2 + (labs[k]![2] - lab[2]) ** 2
      if (d < near) {
        near = d
        best = k
      }
    }
    const hex = palette[best]!
    let list = parts.get(hex)
    if (!list) parts.set(hex, (list = []))
    list.push(triangle(A, B, C, w, h))
  }
  // Larger colors first, so a file read in order paints the broad areas before the details.
  const paths: InlayPath[] = [...parts.entries()].sort((x, y) => y[1].length - x[1].length).map(([fill, d]) => ({ d: d.join(''), fill }))
  return { width: w, height: h, paths }
}

/**
 * The triangles' corners: the image's corners, points along its sides, and about
 * half `total` more inside, spread by how fast the image changes there.
 */
function points(px: ArrayLike<number>, width: number, height: number, total: number): Pt[] {
  // Measured on a copy at most 600 px across: the triangles are far bigger than its pixels.
  const f = Math.max(1, Math.ceil(Math.max(width, height) / 600))
  const w = Math.ceil(width / f)
  const h = Math.ceil(height / f)
  // Each pixel's brightness (by its opacity) and opacity, averaged f × f, then blurred a little so JPEG noise doesn't pull points.
  const v = new Float32Array(w * h)
  const al = new Float32Array(w * h)
  const n = new Float32Array(w * h)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const j = Math.floor(y / f) * w + Math.floor(x / f)
      const a = px[i + 3]! / 255
      v[j]! += (0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!) * a
      al[j]! += 255 * a
      n[j]! += 1
    }
  for (let j = 0; j < w * h; j++) {
    v[j]! /= n[j]! || 1
    al[j]! /= n[j]! || 1
  }
  const bv = blur(v, w, h)
  const ba = blur(al, w, h)
  const g = new Float32Array(w * h)
  let sum = 0
  const at = (m: Float32Array, xx: number, yy: number) => m[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))]!
  const sobel = (m: Float32Array, x: number, y: number) => {
    const gx = at(m, x + 1, y - 1) + 2 * at(m, x + 1, y) + at(m, x + 1, y + 1) - at(m, x - 1, y - 1) - 2 * at(m, x - 1, y) - at(m, x - 1, y + 1)
    const gy = at(m, x - 1, y + 1) + 2 * at(m, x, y + 1) + at(m, x + 1, y + 1) - at(m, x - 1, y - 1) - 2 * at(m, x, y - 1) - at(m, x + 1, y - 1)
    return Math.hypot(gx, gy)
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const e = sobel(bv, x, y) + sobel(ba, x, y)
      g[y * w + x] = e
      sum += e
    }
  const floor = (FLOOR * sum) / (w * h) || 1
  for (let i = 0; i < g.length; i++) g[i] = g[i]! + floor
  // A triangulation of n points with k on the hull has 2n - k - 2 triangles.
  const step = Math.max(2, Math.sqrt((width * height * 2) / total))
  const side: Pt[] = []
  const along = (len: number, to: (t: number) => Pt) => {
    const k = Math.max(1, Math.round(len / step))
    for (let i = 0; i < k; i++) side.push(to((i * len) / k))
  }
  along(width, (t) => ({ x: t, y: 0 }))
  along(height, (t) => ({ x: width, y: t }))
  along(width, (t) => ({ x: width - t, y: height }))
  along(height, (t) => ({ x: 0, y: height - t }))
  const inside = Math.max(1, Math.round((total + side.length + 2) / 2) - side.length)
  const spread = spreadPoints(g, w, h, inside).map((p) => ({ x: Math.min(width - 0.5, p.x * f), y: Math.min(height - 0.5, p.y * f) }))
  return [...side, ...spread]
}

/** A 5 × 5 box blur, edges held. */
function blur(m: Float32Array, w: number, h: number): Float32Array {
  const t = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  const R = 2
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let k = -R; k <= R; k++) s += m[y * w + Math.min(w - 1, Math.max(0, x + k))]!
      t[y * w + x] = s / (2 * R + 1)
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let k = -R; k <= R; k++) s += t[Math.min(h - 1, Math.max(0, y + k)) * w + x]!
      out[y * w + x] = s / (2 * R + 1)
    }
  return out
}

/** The average RGBA of the pixels whose middles a triangle covers; a sliver that covers none takes the pixel under its middle. */
function meanOf(px: ArrayLike<number>, w: number, h: number, A: Pt, B: Pt, C: Pt): [number, number, number, number] | null {
  const x0 = Math.max(0, Math.floor(Math.min(A.x, B.x, C.x)))
  const x1 = Math.min(w - 1, Math.ceil(Math.max(A.x, B.x, C.x)))
  const y0 = Math.max(0, Math.floor(Math.min(A.y, B.y, C.y)))
  const y1 = Math.min(h - 1, Math.ceil(Math.max(A.y, B.y, C.y)))
  const side = (P: Pt, Q: Pt, x: number, y: number) => (Q.x - P.x) * (y - P.y) - (Q.y - P.y) * (x - P.x)
  const s = Math.sign(side(A, B, C.x, C.y))
  let r = 0
  let g = 0
  let b = 0
  let a = 0
  let n = 0
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5
      const cy = y + 0.5
      if (side(A, B, cx, cy) * s < 0 || side(B, C, cx, cy) * s < 0 || side(C, A, cx, cy) * s < 0) continue
      const i = (y * w + x) * 4
      const al = px[i + 3]!
      // Colors by opacity, so a see-through edge doesn't darken toward black.
      r += px[i]! * al
      g += px[i + 1]! * al
      b += px[i + 2]! * al
      a += al
      n++
    }
  if (!n) {
    const x = Math.min(w - 1, Math.max(0, Math.floor((A.x + B.x + C.x) / 3)))
    const y = Math.min(h - 1, Math.max(0, Math.floor((A.y + B.y + C.y) / 3)))
    const i = (y * w + x) * 4
    return [px[i]!, px[i + 1]!, px[i + 2]!, px[i + 3]!]
  }
  return a ? [r / a, g / a, b / a, a / n] : [0, 0, 0, 0]
}

/** A triangle's path, grown by GROW from its middle and kept inside the image. */
function triangle(A: Pt, B: Pt, C: Pt, w: number, h: number): string {
  const mx = (A.x + B.x + C.x) / 3
  const my = (A.y + B.y + C.y) / 3
  const out = [A, B, C].map((p) => {
    const d = Math.hypot(p.x - mx, p.y - my) || 1
    const x = Math.min(w, Math.max(0, p.x + ((p.x - mx) / d) * GROW))
    const y = Math.min(h, Math.max(0, p.y + ((p.y - my) / d) * GROW))
    return `${num(x)} ${num(y)}`
  })
  return `M${out.join('L')}Z`
}

const num = (v: number) => String(Math.round(v * 100) / 100)
const rgbOf = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
