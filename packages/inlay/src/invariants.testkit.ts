/**
 * What every trace keeps, whatever the image and preset (#360). The rest of the
 * tests pin one rule each on a synthetic image; these check the whole result:
 *
 * - Coverage: every pixel lies in some filled shape (no gaps), for every
 *   fixture × color preset, clean and through a JPEG, and on photos at 640 px.
 * - Overlap: with `shapes: 'tiled'` shapes don't overlap; by
 *   default every two shapes are nested or apart, never partly overlapping
 *   (ADR 0009). Both within a small allowance, see OVERLAP.
 * - Determinism: the same image traces to the same bytes, and `traceAsync`
 *   gives what `trace` does.
 * - Degenerate images (1 px, transparent, one color, 1 px strips, noise) in
 *   every preset with a spread of options: no throw, no NaN.
 * - Size: a 3200 px trace, timed.
 *
 * CI runs a spread of four fixtures and one image for determinism (the rest took
 * CI's test job from 1.5 to 8 minutes). INLAY_SLOW=1 runs every fixture, all
 * three determinism images and the 3200 px trace; run it before shipping a
 * tracer change:
 * INLAY_SLOW=1 npx vitest run invariants
 *
 * The tests are in invariants.*.test.ts, split across files so Vitest runs them
 * on every core (one file took 55 s, most of `npm test`); this file holds what
 * they share.
 *
 * Coverage is counted on a grid of SUB × SUB samples a pixel, each path filled
 * by the nonzero rule (as `toSvg` writes it) with its curves cut into pieces
 * under a quarter pixel, so areas come out in px² to within a sample.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import jpeg from 'jpeg-js'
import { expect } from 'vitest'
import { parsePath } from './path'
import type { ImageLike, InlayResult, PresetName } from './index'

export const FIXTURES = join(__dirname, '../../../scripts/fixtures')

/** Samples a pixel along each axis. */
const SUB = 3

// --- Images ---------------------------------------------------------------

/** An SVG drawn `width` px wide on white. */
export function render(svg: string, width: number): ImageLike {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
  return { data: new Uint8Array(r.pixels), width: r.width, height: r.height }
}

/** Through a JPEG at `quality`, as most images reach the app (and the lossy-only steps run). */
export function lossy(img: ImageLike, quality = 72): ImageLike {
  const enc = jpeg.encode({ data: Uint8Array.from(img.data), width: img.width, height: img.height }, quality)
  const d = jpeg.decode(enc.data, { useTArray: true, formatAsRGBA: true })
  return { data: d.data, width: d.width, height: d.height }
}

/** A JPEG file averaged down to `width` px (each output pixel the mean of the source pixels it covers). */
export function photo(file: string, width: number): ImageLike {
  const src = jpeg.decode(readFileSync(file), { useTArray: true, formatAsRGBA: true })
  const height = Math.round((src.height * width) / src.width)
  const out = new Uint8Array(width * height * 4)
  const sx = src.width / width
  const sy = src.height / height
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx))
      const y0 = Math.floor(y * sy)
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy))
      const o = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) sum += src.data[(v * src.width + u) * 4 + c]
        out[o + c] = Math.round(sum / ((x1 - x0) * (y1 - y0)))
      }
      out[o + 3] = 255
    }
  return { data: out, width, height }
}

/**
 * A JPEG file enlarged to `width` px by bilinear interpolation, as a canvas draws it. Averaging (above) enlarges by
 * repeating pixels, which keeps every edge on the pixel grid.
 */
export function enlarged(file: string, width: number): ImageLike {
  const src = jpeg.decode(readFileSync(file), { useTArray: true, formatAsRGBA: true })
  const height = Math.round((src.height * width) / src.width)
  const out = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const fx = Math.min(src.width - 1, Math.max(0, ((x + 0.5) * src.width) / width - 0.5))
      const fy = Math.min(src.height - 1, Math.max(0, ((y + 0.5) * src.height) / height - 0.5))
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      const x1 = Math.min(src.width - 1, x0 + 1)
      const y1 = Math.min(src.height - 1, y0 + 1)
      const tx = fx - x0
      const ty = fy - y0
      const o = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const at = (u: number, v: number) => src.data[(v * src.width + u) * 4 + c]
        out[o + c] = Math.round((at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty) + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty)
      }
      out[o + 3] = 255
    }
  return { data: out, width, height }
}

export const SLOW = !!process.env.INLAY_SLOW

export const fixtures = readdirSync(FIXTURES)
  .filter((f) => f.endsWith('.svg'))
  .sort()
  .map((f) => ({ name: f.replace(/\.svg$/, ''), svg: readFileSync(join(FIXTURES, f), 'utf8') }))

// --- Coverage -------------------------------------------------------------

type Seg = { x0: number; y0: number; x1: number; y1: number }

/** A path's outline as straight segments, every subpath closed (an open one by a line back to its start). */
function segments(d: string): Seg[] {
  const out: Seg[] = []
  for (const { nodes: n } of parsePath(d))
    for (let i = 0; i < n.length; i++) {
      const a = n[i]
      const b = n[(i + 1) % n.length]
      if (!a.out && !b.in) {
        out.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y })
        continue
      }
      const c1 = a.out ?? a
      const c2 = b.in ?? b
      const len = Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(b.x - c2.x, b.y - c2.y)
      const k = Math.min(256, Math.max(2, Math.ceil(len * 4)))
      let x0 = a.x
      let y0 = a.y
      for (let j = 1; j <= k; j++) {
        const t = j / k
        const u = 1 - t
        const x = u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x
        const y = u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y
        out.push({ x0, y0, x1: x, y1: y })
        x0 = x
        y0 = y
      }
    }
  return out
}

/**
 * Calls `fill` with every sample inside the path (nonzero rule), numbered row by row on the w·SUB × h·SUB grid.
 * Samples sit just off every multiple of 1/SUB, so one on an edge two paths share falls on one side of it, the
 * same side for both (the edge's points are the same numbers in both paths).
 */
function rasterize(d: string, w: number, h: number, fill: (s: number) => void) {
  const W = w * SUB
  const segs = segments(d)
  if (!segs.length) return
  let top = Infinity
  let bottom = -Infinity
  for (const s of segs) {
    top = Math.min(top, s.y0, s.y1)
    bottom = Math.max(bottom, s.y0, s.y1)
  }
  const r0 = Math.max(0, Math.floor(top * SUB - 1))
  const r1 = Math.min(h * SUB - 1, Math.ceil(bottom * SUB + 1))
  if (r1 < r0) return
  const rows: { x: number; dir: number }[][] = Array.from({ length: r1 - r0 + 1 }, () => [])
  const YOFF = 0.5 + 1e-4
  const XOFF = 0.5 + 2e-4
  for (const s of segs) {
    if (s.y0 === s.y1) continue
    const ya = Math.min(s.y0, s.y1)
    const yb = Math.max(s.y0, s.y1)
    for (let r = Math.max(r0, Math.ceil(ya * SUB - YOFF)); r <= Math.min(r1, Math.ceil(yb * SUB - YOFF)); r++) {
      const y = (r + YOFF) / SUB
      if (y < ya || y >= yb) continue
      rows[r - r0].push({ x: s.x0 + ((y - s.y0) * (s.x1 - s.x0)) / (s.y1 - s.y0), dir: s.y1 > s.y0 ? 1 : -1 })
    }
  }
  rows.forEach((xs, i) => {
    const r = r0 + i
    xs.sort((a, b) => a.x - b.x)
    let wind = 0
    for (let j = 0; j < xs.length - 1; j++) {
      wind += xs[j].dir
      if (!wind) continue
      const c1 = Math.min(W - 1, Math.ceil(xs[j + 1].x * SUB - XOFF) - 1)
      for (let c = Math.max(0, Math.ceil(xs[j].x * SUB - XOFF)); c <= c1; c++) fill(r * W + c)
    }
  })
}

export type Coverage = {
  /** px² no filled shape covers. */
  gap: number
  /** Some of the pixels with a gap, as "x,y". */
  gapAt: string[]
  /** px² covered more than once (a sample under three shapes counts twice). */
  overlap: number
  /**
   * For every two shapes that overlap, the least of their overlap and each one's part outside the other (px²):
   * none when one holds the other. `partial` is the sum over every pair, `worstPartial` the largest.
   */
  partial: number
  worstPartial: number
}

/** How the trace's filled paths cover its image. Stroked paths (Outline art's lines) are drawn on top and left out. */
export function coverage(r: InlayResult, depth = 24): Coverage {
  const { width: w, height: h } = r
  const W = w * SUB
  const N = W * h * SUB
  const fills = r.paths.filter((p) => !p.stroke)
  if (fills.length >= 0xffff) throw new Error('Too many paths to tell apart.')
  // How many paths cover each sample, which (the first DEPTH of them), and how many samples each pair shares.
  const DEPTH = depth
  const count = new Uint8Array(N)
  const under = new Uint16Array(N * DEPTH)
  const area: number[] = []
  const pairs = new Map<number, number>()
  fills.forEach((p, j) => {
    let a = 0
    rasterize(p.d, w, h, (s) => {
      a++
      const n = count[s]
      for (let q = 0; q < Math.min(n, DEPTH); q++) {
        const key = under[s * DEPTH + q] * 0x10000 + j
        pairs.set(key, (pairs.get(key) ?? 0) + 1)
      }
      if (n < DEPTH) under[s * DEPTH + n] = j
      if (n < 255) count[s] = n + 1
    })
    area.push(a)
  })
  const unit = 1 / (SUB * SUB)
  let gap = 0
  let overlap = 0
  const gapAt = new Set<string>()
  for (let s = 0; s < N; s++) {
    if (count[s]) overlap += count[s] - 1
    else {
      gap++
      if (gapAt.size < 20) gapAt.add(`${Math.floor((s % W) / SUB)},${Math.floor(s / W / SUB)}`)
    }
  }
  let partial = 0
  let worstPartial = 0
  for (const [key, both] of pairs) {
    const p = Math.min(both, area[Math.floor(key / 0x10000)] - both, area[key % 0x10000] - both)
    partial += p
    worstPartial = Math.max(worstPartial, p)
  }
  return { gap: gap * unit, gapAt: [...gapAt], overlap: overlap * unit, partial: partial * unit, worstPartial: worstPartial * unit }
}

/**
 * Overlap allowed where none is meant, in px²: none (#375). Each edge is fitted once and shared, so shared edges
 * can't part; and where two chains fitted apart cross (into a junction at a narrow angle, along a thin line's two
 * edges, either side of a break in a stroke), each is fitted again there until they don't (uncross.ts). Before
 * that, flat fixtures at 320 px overlapped by up to 42 px² a trace and 21 px² between two shapes (outline.svg
 * through a JPEG, Illustration), and photos at 640 px by up to 75 and 12.
 */
const OVERLAP = { pair: 0, trace: 0 }

export const expectTiled = (c: Coverage) => {
  expect(c.overlap).toBeLessThanOrEqual(OVERLAP.trace)
  expect(c.worstPartial).toBeLessThanOrEqual(OVERLAP.pair)
}
export const expectNested = (c: Coverage) => {
  expect(c.partial).toBeLessThanOrEqual(OVERLAP.trace)
  expect(c.worstPartial).toBeLessThanOrEqual(OVERLAP.pair)
}

/** The presets that fill the image with shapes (Line art and Centerline trace ink only). Low-poly's triangles overlap a hair by design (ADR 0017): checked for gaps only. */
export const FILLED: PresetName[] = ['logo', 'illustration', 'outline', 'poster', 'pixel', 'lowpoly']
/** The presets that cut shapes out, where `shapes` decides between nested (`'cutout'`) and `'tiled'`. Poster stacks, Pixel art always tiles. */
export const CUT: PresetName[] = ['logo', 'illustration', 'outline']
