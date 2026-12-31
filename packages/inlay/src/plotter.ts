/**
 * Plotter shading: a photo drawn in pen strokes, for a pen plotter (AxiDraw,
 * iDraw, a Cricut with a pen) or a laser that scores lines. Three styles:
 *
 * - `hatch`: rows of parallel lines, a layer of them at a new angle for each
 *   step darker (up to four: one way, crossed, then both diagonals).
 * - `spiral`: one spiral out from the middle that wiggles wider where the
 *   photo is darker, lifted where it is white.
 * - `line`: one continuous line that wanders through points spread by the
 *   photo's darkness, the order found by nearest neighbor and then untangled
 *   (2-opt), so it never lifts.
 *
 * All three start from `engraveGray` (engrave.ts), so brightness, contrast,
 * gamma and `invert` work as they do for an engraving. The result is an
 * `InlayResult` of one stroked path in image px (`toSvg` writes it like any
 * trace). Plain arithmetic, no randomness.
 */
import { engraveGray, type GrayOptions } from './engrave'
import type { InlayResult } from './inlay'
import type { ImageLike } from './presets'
import type { Pt } from './path'
import { spreadPoints } from './stipple'

export type PlotStyle = 'hatch' | 'spiral' | 'line'

export type PlotOptions = GrayOptions & {
  style?: PlotStyle
  /** The gap between lines (hatch), between turns (spiral), or about between points (line), in image px. Default 6. */
  spacing?: number
  /** Hatch only: the first layer's turn in degrees. Default 45. */
  angle?: number
  /** Hatch only: how many layers, 1 to 4. Default 4. */
  layers?: number
  /** The pen's width in image px, written as the stroke width. Default a third of `spacing`. */
  pen?: number
  /** The strokes' color. Default #000000. */
  ink?: string
  /** Darkness below this draws nothing (hatch, spiral) or gets no point (line). Default 0.04. */
  floor?: number
}

/** At most this many turns of a spiral, from the middle to a corner: about 400,000 points, a 4 MB file. */
export const MAX_TURNS = 120

/** At most this many points on a one-line drawing, so the untangling stays within a second or two. */
export const MAX_LINE_POINTS = 12_000

/**
 * The spacing `plot` draws at, in px, for an image `w` × `h`: the one asked for (default 6), raised where needed to
 * at most MAX_TURNS turns of a spiral (its points grow with the square of that) or 250 rows of hatching from the middle out.
 */
export function plotSpacing(w: number, h: number, style: PlotStyle = 'hatch', spacing?: number): number {
  return Math.max(1, Math.hypot(w, h) / 2 / (style === 'spiral' ? MAX_TURNS : style === 'hatch' ? 250 : Infinity), finite(spacing, 6))
}

/** A photo as pen strokes: one path, each stroke a run of straight steps. */
export function plot(image: ImageLike, o: PlotOptions = {}): InlayResult {
  const { width: w, height: h } = image
  const style = o.style ?? 'hatch'
  const spacing = plotSpacing(w, h, style, o.spacing)
  const dark = engraveGray(image, o)
  const floor = finite(o.floor, 0.04)
  const at = sampler(dark, w, h, spacing)
  const runs = style === 'spiral' ? spiral(at, w, h, spacing, floor) : style === 'line' ? oneLine(dark, w, h, spacing, floor) : hatch(at, w, h, spacing, finite(o.angle, 45), Math.round(clamp(finite(o.layers, 4), 1, 4)), floor)
  const d = runs
    .filter((r) => r.length > 1)
    .map((r) => `M${r.map((p) => `${num(p.x)} ${num(p.y)}`).join('L')}`)
    .join('')
  return { width: w, height: h, paths: d ? [{ d, fill: o.ink ?? '#000000', stroke: Math.max(0.1, finite(o.pen, spacing / 3)) }] : [] }
}

/** The darkness around a point: the mean of a 3 × 3 grid across half a spacing, 0 off the image. */
function sampler(dark: Float32Array, w: number, h: number, spacing: number) {
  return (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0
    let sum = 0
    let n = 0
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const sx = Math.floor(x + (i * spacing) / 4)
        const sy = Math.floor(y + (j * spacing) / 4)
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue
        sum += dark[sy * w + sx]!
        n++
      }
    return n ? sum / n : 0
  }
}

/** The darkness each hatch layer starts at: one layer for any tone, four for the darkest. */
const STEPS: Record<number, number[]> = { 1: [0.5], 2: [0.3, 0.65], 3: [0.22, 0.48, 0.74], 4: [0.15, 0.38, 0.6, 0.8] }
/** Each layer's turn from the first: across it, then the two diagonals between. */
const TURNS = [0, 90, 45, -45]

function hatch(at: (x: number, y: number) => number, w: number, h: number, spacing: number, angle: number, layers: number, floor: number): Pt[][] {
  const out: Pt[][] = []
  const cx = w / 2
  const cy = h / 2
  const reach = Math.hypot(w, h) / 2 + spacing
  const step = spacing / 3
  STEPS[layers]!.forEach((start, k) => {
    // No layer starts below `floor`, so pale areas stay clean.
    const from = Math.max(start, floor)
    const a = ((angle + TURNS[k]!) * Math.PI) / 180
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    let row = 0
    // Rows offset by half a spacing on every other layer, so crossed lines don't sit on one another.
    for (let v = -reach + (k % 2 ? spacing / 2 : 0); v <= reach; v += spacing, row++) {
      const back = row % 2 === 1
      let run: Pt[] = []
      const flush = () => {
        // A run shorter than a spacing is a dot, not a line: left out.
        if (run.length > 1 && Math.hypot(run[0]!.x - run[run.length - 1]!.x, run[0]!.y - run[run.length - 1]!.y) >= spacing / 2) out.push(run)
        run = []
      }
      for (let s = 0; s <= 2 * reach; s += step) {
        // Every other row the other way, so the pen doesn't travel back across the paper.
        const u = back ? reach - s : -reach + s
        const x = cx + u * cos - v * sin
        const y = cy + u * sin + v * cos
        // A hatch line is straight: its ends are all it needs.
        if (at(x, y) > from) {
          if (run.length < 2) run.push({ x, y })
          else run[1] = { x, y }
        } else flush()
      }
      flush()
    }
  })
  return out
}

function spiral(at: (x: number, y: number) => number, w: number, h: number, spacing: number, floor: number): Pt[][] {
  const out: Pt[][] = []
  const cx = w / 2
  const cy = h / 2
  const most = Math.hypot(w, h) / 2
  // The wiggle: a wave about a spacing and a half long, as wide as the gap between turns where the photo is black.
  const wave = spacing * 0.7
  const ds = wave / 6
  let run: Pt[] = []
  const flush = () => {
    if (run.length > 1) out.push(run)
    run = []
  }
  let theta = 0
  let walked = 0
  for (;;) {
    const r = (spacing * theta) / (2 * Math.PI)
    if (r > most) break
    const x = cx + r * Math.cos(theta)
    const y = cy + r * Math.sin(theta)
    const d = at(x, y)
    if (d < floor) flush()
    else {
      const amp = (spacing / 2) * 0.9 * Math.min(1, d) * Math.sin((2 * Math.PI * walked) / wave)
      // Held inside the image, so a wiggle at the edge doesn't run past the paper.
      run.push({ x: clamp(x + amp * Math.cos(theta), 0, w), y: clamp(y + amp * Math.sin(theta), 0, h) })
    }
    // Steps of the same length along the spiral: dθ = ds / r, slower near the middle.
    theta += ds / Math.max(r, spacing)
    walked += ds
  }
  flush()
  return out
}

function oneLine(dark: Float32Array, w: number, h: number, spacing: number, floor: number): Pt[][] {
  // The tones stretched to fill 0 to 1 (2% clipped at either end), then squared, so the line crowds into the
  // shadows and leaves the light parts open: tone is all a single line has to show with.
  const sorted = Float32Array.from(dark).sort()
  let lo = sorted[Math.floor(sorted.length * 0.02)]!
  let hi = sorted[Math.floor(sorted.length * 0.98)]!
  // A photo of one flat tone has nothing to stretch: kept as it is.
  if (hi - lo < 0.05) [lo, hi] = [0, 1]
  const weight = new Float32Array(dark.length)
  for (let i = 0; i < dark.length; i++) {
    const v = dark[i]! < floor ? 0 : clamp((dark[i]! - lo) / (hi - lo), 0, 1)
    weight[i] = v * v
  }
  // Three a spacing square where the photo is black: the line runs about a spacing from its last pass there.
  let sum = 0
  for (let i = 0; i < weight.length; i++) sum += weight[i]!
  const count = Math.min(MAX_LINE_POINTS, Math.round((3 * sum) / (spacing * spacing)))
  const pts = spreadPoints(weight, w, h, count)
  if (pts.length < 2) return []
  const tour = untangle(pts, nearestTour(pts, spacing), spacing)
  return [tour.map((i) => pts[i]!)]
}

/** An order through every point, each next the nearest not yet visited (found on a grid of buckets), from the top left. */
export function nearestTour(pts: Pt[], cell: number): number[] {
  const size = Math.max(1, cell * 2)
  const buckets = new Map<number, number[]>()
  const keyOf = (x: number, y: number) => x * 65_536 + y
  for (let i = 0; i < pts.length; i++) {
    const k = keyOf(Math.floor(pts[i]!.x / size), Math.floor(pts[i]!.y / size))
    let b = buckets.get(k)
    if (!b) buckets.set(k, (b = []))
    b.push(i)
  }
  let maxRing = 0
  for (const p of pts) maxRing = Math.max(maxRing, Math.ceil(Math.max(p.x, p.y) / size) + 1)
  let at = 0
  for (let i = 1; i < pts.length; i++) if (pts[i]!.x + pts[i]!.y < pts[at]!.x + pts[at]!.y) at = i
  const tour = [at]
  const take = (b: number[], i: number) => {
    const k = b.indexOf(i)
    b[k] = b[b.length - 1]!
    b.pop()
  }
  take(buckets.get(keyOf(Math.floor(pts[at]!.x / size), Math.floor(pts[at]!.y / size)))!, at)
  for (let n = 1; n < pts.length; n++) {
    const p = pts[at]!
    const bx = Math.floor(p.x / size)
    const by = Math.floor(p.y / size)
    let best = -1
    let near = Infinity
    // Rings of buckets outward, until one ring past the nearest point found (it could sit just over the border).
    for (let ring = 0; ring <= maxRing; ring++) {
      if (best >= 0 && (ring - 1) * size > Math.sqrt(near)) break
      for (let dy = -ring; dy <= ring; dy++)
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
          const b = buckets.get(keyOf(bx + dx, by + dy))
          if (!b) continue
          for (const j of b) {
            const d = (pts[j]!.x - p.x) ** 2 + (pts[j]!.y - p.y) ** 2
            if (d < near) {
              near = d
              best = j
            }
          }
        }
    }
    take(buckets.get(keyOf(Math.floor(pts[best]!.x / size), Math.floor(pts[best]!.y / size)))!, best)
    tour.push(best)
    at = best
  }
  return tour
}

/**
 * 2-opt on an open path: where two steps cross, or one long jump could be two short ones, the stretch between is
 * reversed. Each step is tried against the steps leaving each of its start's 8 nearest points (found on the same
 * grid as the tour), for at most 6 passes: long jumps left by the nearest-neighbor order go first.
 */
export function untangle(pts: Pt[], tour: number[], cell: number): number[] {
  const t = tour.slice()
  const n = t.length
  if (n < 4) return t
  const pos = new Int32Array(n)
  for (let k = 0; k < n; k++) pos[t[k]!] = k
  const near = nearest(pts, cell, 8)
  const d = (a: number, b: number) => Math.hypot(pts[a]!.x - pts[b]!.x, pts[a]!.y - pts[b]!.y)
  const reverse = (from: number, to: number) => {
    for (let a = from, b = to; a < b; a++, b--) {
      const x = t[a]!
      t[a] = t[b]!
      t[b] = x
      pos[t[a]!] = a
      pos[t[b]!] = b
    }
  }
  for (let pass = 0; pass < 6; pass++) {
    let better = false
    for (let i = 0; i < n - 1; i++) {
      const a = t[i]!
      const b = t[i + 1]!
      const ab = d(a, b)
      for (const c of near[a]!) {
        const j = pos[c]!
        // Steps i→i+1 and j→j+1 become i→j and i+1→j+1 (j after i), or j→i and j+1→i+1 (j before).
        if (j > i + 1 && j < n - 1) {
          const e = t[j + 1]!
          if (d(a, c) + d(b, e) < ab + d(c, e) - 1e-9) {
            reverse(i + 1, j)
            better = true
            break
          }
        } else if (j < i - 1 && j >= 0) {
          const e = t[j + 1]!
          if (d(c, a) + d(e, b) < d(c, e) + ab - 1e-9) {
            reverse(j + 1, i)
            better = true
            break
          }
        }
      }
    }
    if (!better) break
  }
  return t
}

/** Each point's `k` nearest others, from a grid of buckets `cell` × 2 across. */
function nearest(pts: Pt[], cell: number, k: number): number[][] {
  const size = Math.max(1, cell * 2)
  const buckets = new Map<number, number[]>()
  const keyOf = (x: number, y: number) => x * 65_536 + y
  for (let i = 0; i < pts.length; i++) {
    const key = keyOf(Math.floor(pts[i]!.x / size), Math.floor(pts[i]!.y / size))
    let b = buckets.get(key)
    if (!b) buckets.set(key, (b = []))
    b.push(i)
  }
  return pts.map((p, i) => {
    const bx = Math.floor(p.x / size)
    const by = Math.floor(p.y / size)
    const found: { j: number; d: number }[] = []
    for (let ring = 0; ring <= 4; ring++) {
      for (let dy = -ring; dy <= ring; dy++)
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
          for (const j of buckets.get(keyOf(bx + dx, by + dy)) ?? []) if (j !== i) found.push({ j, d: (pts[j]!.x - p.x) ** 2 + (pts[j]!.y - p.y) ** 2 })
        }
      if (found.length >= k && ring >= 1) break
    }
    return found
      .sort((x, y) => x.d - y.d)
      .slice(0, k)
      .map((f) => f.j)
  })
}

// A tenth of a pixel: a hundredth of a millimeter at the sizes a plotter draws.
const num = (v: number) => String(Math.round(v * 10) / 10)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const finite = (v: number | undefined, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
