/**
 * Edges between pixels: a chain's points read from the anti-aliasing either side of it (`edgePoints`), and the
 * exact pixel staircase where they aren't (`staircase`).
 */
import { type Cubic } from './fit'
import { type Rgb } from './palette'
import { type Pt } from './path'
import { hypot3 } from './hypot'
import { VOID } from './regions'
import { type Chain } from './chains'

/** How far into the ink's pixels, from the darkest, its own level is read. */
const INK_LEVEL = 0.1

/**
 * The brightness of line art's ink and of its paper. The paper's is the median
 * of its pixels. The ink's is nearer its darkest: in a stroke a few pixels wide
 * most ink pixels are part paper already, and their median made a 90% pixel
 * read as full ink.
 */
export function inkLevels(rgba: ArrayLike<number>, labels: Int32Array): [number, number] {
  const counts = [new Uint32Array(256), new Uint32Array(256)]
  for (let i = 0; i < labels.length; i++)
    if (rgba[i * 4 + 3] >= 128) counts[labels[i] === 0 ? 0 : 1][Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2])]++
  const level = (of: Uint32Array, share: number) => {
    let total = 0
    for (const v of of) total += v
    let seen = 0
    for (let k = 0; k < 256; k++) if ((seen += of[k]) >= share * total && seen > 0) return k
    return 255
  }
  return [level(counts[0], INK_LEVEL), level(counts[1], 0.5)]
}

/** How far (px) an edge point may move off its pixel crack… */
const SUBPIXEL = 0.35
/** …and in a lossy image, whose blend is spread over a few pixels and read from that many each side of the crack. */
const LOSSY_SUBPIXEL = 0.5
const LOSSY_REACH = 3
/** There a pixel within this much (per channel) of its colour is solid: JPEG's noise is well past `SOLID`. */
const LOSSY_SOLID = 48
/** The share of the fitting tolerance that chains placed from a lossy image's blends are fitted to… */
export const LOSSY_FIT = 0.7
/** …and the edges of line art's ink. */
export const INK_FIT = 0.5
/** Runs of cracks at least this long either side of a turn make it a corner. */
export const CORNER_RUN = 3
/** A pixel within this much (per channel, 0–255) of its colour is solid. */
export const SOLID = 3
/** Two colours closer than this (RGB) are too alike to place an edge between by blending. */
const SUBPIXEL_CONTRAST = 48

/**
 * A chain's points at sub-pixel precision: each pixel corner along it, moved
 * across to where the anti-aliasing puts the edge. A pixel between
 * colours A and B is a blend, a share α of A; with A's pixel and B's pixel
 * either side of the crack, the edge is α_A + α_B − 1 px from the crack, into
 * B (Open Vectorizer's reading of anti-aliasing as coverage). The ends stay on
 * their junctions, so neighbours still share them.
 */
export function edgePoints(c: Chain, comp: Int32Array, w: number, rgba: ArrayLike<number>, rgbOf: (id: number) => Rgb, reading: 'exact' | 'lossy' | 'ink' = 'exact'): Pt[] | undefined {
  const lossy = reading === 'lossy'
  // Line art's paper is no region: its ink has paper on one side, and the image's edge is no edge to read.
  if (reading === 'ink' ? (c.left === VOID) === (c.right === VOID) : c.left === VOID || c.right === VOID) return undefined
  const A = rgbOf(c.left)
  const B = rgbOf(c.right)
  const d: Rgb = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
  const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  if (len2 < SUBPIXEL_CONTRAST * SUBPIXEL_CONTRAST) return undefined
  const dLum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2]
  // A JPEG keeps colour at half resolution, so its blends are read from brightness or not at all.
  if (lossy && Math.abs(dLum) < SUBPIXEL_CONTRAST) return undefined
  const tol = lossy ? LOSSY_SOLID : SOLID
  const cap = lossy ? LOSSY_SUBPIXEL : SUBPIXEL
  // A's share of a pixel, or null if its colour isn't on the way from A to B.
  const share = (x: number, y: number, id: number) => {
    const i = y * w + x
    if (x < 0 || x >= w || comp[i] !== id) return null
    // Paper only where there is a pixel to read: not past the image's edge, nor where it is see-through.
    if (id === VOID && !(rgba[i * 4 + 3] >= 128)) return null
    const p = [rgba[i * 4] - A[0], rgba[i * 4 + 1] - A[1], rgba[i * 4 + 2] - A[2]]
    let t = (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / len2
    const off = hypot3(p[0] - t * d[0], p[1] - t * d[1], p[2] - t * d[2])
    // Ink of any color is read by its brightness alone.
    if (reading !== 'ink' && off > Math.sqrt(len2) / 4) return null
    // JPEG keeps colour at half resolution and brightness at full: where the
    // two differ in brightness, read the blend from that alone.
    if (Math.abs(dLum) >= SUBPIXEL_CONTRAST) t = (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / dLum
    return 1 - Math.min(1, Math.max(0, t))
  }
  // Every unit crack, as its start vertex, its normal (towards the right-hand
  // region, y down) and how far the edge sits off it along that normal.
  const pts = c.pts
  const cracks: { x: number; y: number; nx: number; ny: number; e: number; run: number }[] = []
  let good = 0
  const m = c.closed ? pts.length : pts.length - 1
  for (let k = 0; k < m; k++) {
    const a = pts[k]
    const b = pts[(k + 1) % pts.length]
    const L = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    const dx = Math.sign(b.x - a.x)
    const dy = Math.sign(b.y - a.y)
    const nx = -dy
    const ny = dx
    for (let s = 0; s < L; s++) {
      const mx = a.x + dx * (s + 0.5)
      const my = a.y + dy * (s + 0.5)
      const l = share(Math.floor(mx - nx / 2), Math.floor(my - ny / 2), c.left)
      const r = share(Math.floor(mx + nx / 2), Math.floor(my + ny / 2), c.right)
      // Only where the next two pixels in on each side are solidly its colour.
      // Across a line a few pixels wide neither side is (JPEG lightens its
      // ink), and moving both its edges, and its pixel corners at each end,
      // tapered it and broke it.
      const solid = (depth: number, id: number, C: Rgb) => {
        const x = Math.floor(mx + (nx * depth) / 2)
        const y = Math.floor(my + (ny * depth) / 2)
        if (x < 0 || y < 0 || x >= w || y >= comp.length / w) return false
        const i = (y * w + x) * 4
        return comp[i / 4] === id && Math.abs(rgba[i] - C[0]) <= tol && Math.abs(rgba[i + 1] - C[1]) <= tol && Math.abs(rgba[i + 2] - C[2]) <= tol
      }
      // A line is too thin to have solid pixels two and three in, and its ink is never one flat level.
      let ok = l !== null && r !== null && (reading === 'ink' || (solid(-3, c.left, A) && solid(3, c.right, B) && solid(-5, c.left, A) && solid(5, c.right, B)))
      let e = ok ? l! + r! - 1 : NaN
      if (ok && reading === 'ink') {
        // A line one pixel wide has that pixel on both its edges: each takes half of what the pixel lacks,
        // or the two between them took it twice and drew a hairline at a third of its width.
        const inkLeft = c.left !== VOID
        const bx = Math.floor(mx + (inkLeft ? -1 : 1) * nx * 1.5)
        const by = Math.floor(my + (inkLeft ? -1 : 1) * ny * 1.5)
        const deep = bx >= 0 && bx < w && by >= 0 && by < comp.length / w && comp[by * w + bx] === (inkLeft ? c.left : c.right)
        if (!deep) e = inkLeft ? (1 + l!) / 2 + r! - 1 : l! + r! / 2 - 1
      }
      if (ok && lossy) {
        // JPEG spreads the blend over a few pixels (a disc's edge 0.6 px into a pixel read as 0.2 there, and
        // the rest in the two pixels beyond): A's share of all of them, less the half that is A's side.
        let sum = 0
        for (let depth = 1; depth <= LOSSY_REACH && ok; depth++) {
          const a = share(Math.floor(mx - (nx * (2 * depth - 1)) / 2), Math.floor(my - (ny * (2 * depth - 1)) / 2), c.left)
          const b = share(Math.floor(mx + (nx * (2 * depth - 1)) / 2), Math.floor(my + (ny * (2 * depth - 1)) / 2), c.right)
          if (a === null || b === null) ok = false
          else sum += a + b
        }
        e = ok ? sum - LOSSY_REACH : NaN
      }
      if (ok) good++
      cracks.push({ x: mx, y: my, nx, ny, e: ok ? Math.max(-cap, Math.min(cap, e)) : NaN, run: L })
    }
    // Near a corner the pixels in are the other side's, so no crack there is
    // measured: it takes the nearest measured offset along its own straight
    // run, and the run reaches the corner where it would. Left on the pixel
    // grid, it bent the run's end by a third of a pixel and rounded the corner.
    const run = cracks.slice(cracks.length - L)
    const measured = run.map((q) => q.e)
    run.forEach((q, s) => {
      if (!Number.isNaN(q.e)) return
      let best = NaN
      for (let step = 1; step < L && Number.isNaN(best); step++) best = [measured[s - step], measured[s + step]].find((e) => e !== undefined && !Number.isNaN(e)) ?? NaN
      q.e = Number.isNaN(best) ? 0 : best
    })
  }
  // Mostly a thin line, or blended where it shouldn't be: leave it on its pixel corners.
  if (good < cracks.length / 2) return undefined
  // The midpoint of each crack, moved; and each pixel corner between two long
  // runs (a real corner, not a step of a slanted edge), moved by both its
  // cracks' offsets, to where the two moved runs meet. Without them the
  // square ends of a bar fitted as round.
  const out: Pt[] = c.closed ? [] : [pts[0]]
  const n = cracks.length
  cracks.forEach((q, k) => {
    const p = cracks[(k - 1 + n) % n]
    if ((c.closed || k > 0) && (p.nx !== q.nx || p.ny !== q.ny) && p.run >= CORNER_RUN && q.run >= CORNER_RUN)
      out.push({ x: q.x - q.ny / 2 + p.nx * p.e + q.nx * q.e, y: q.y + q.nx / 2 + p.ny * p.e + q.ny * q.e })
    out.push({ x: q.x + q.nx * q.e, y: q.y + q.ny * q.e })
  })
  if (!c.closed) out.push(pts[pts.length - 1])
  return out
}

/**
 * A chain as its exact pixel boundary: a line between each pair of turns.
 * The points are pixel corners about a pixel apart, so a run of them in one
 * direction is one straight edge. A closed loop starts at a turn, so its seam
 * isn't a node in the middle of an edge.
 */
export function staircase(pts: Pt[], closed: boolean): Cubic[] {
  const n = pts.length
  if (n < 2) return []
  const dir = (a: Pt, b: Pt) => `${Math.sign(b.x - a.x)},${Math.sign(b.y - a.y)}`
  const isTurn = (i: number) => {
    const a = pts[(i - 1 + n) % n]
    const b = pts[i]
    const c = pts[(i + 1) % n]
    return dir(a, b) !== dir(b, c)
  }
  const keep: Pt[] = []
  if (closed) {
    const start = pts.findIndex((_, i) => isTurn(i))
    if (start < 0) return [] // a loop with no turns can't happen on a pixel grid
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n
      if (isTurn(i)) keep.push(pts[i])
    }
    keep.push(keep[0])
  } else {
    keep.push(pts[0])
    for (let i = 1; i < n - 1; i++) if (isTurn(i)) keep.push(pts[i])
    keep.push(pts[n - 1])
  }
  const out: Cubic[] = []
  for (let i = 1; i < keep.length; i++) {
    const a = keep[i - 1]
    const b = keep[i]
    out.push([a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 }, b])
  }
  return out
}
