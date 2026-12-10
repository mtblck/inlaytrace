/**
 * What every trace keeps, whatever the image and preset (#360). The rest of the
 * tests pin one rule each on a synthetic image; these check the whole result:
 *
 * - Coverage: every pixel lies in some filled shape (no gaps), for every
 *   fixture × color preset, clean and through a JPEG, and on photos at 640 px.
 * - Overlap: with `wholeBackground: false` (*Tiled*) shapes don't overlap; by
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
 * INLAY_SLOW=1 npx vitest run packages/inlay/src/invariants.test.ts
 *
 * Coverage is counted on a grid of SUB × SUB samples a pixel, each path filled
 * by the nonzero rule (as `toSvg` writes it) with its curves cut into pieces
 * under a quarter pixel, so areas come out in px² to within a sample.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { parsePath } from './path'
import { trace, traceAsync, toSvg, type ImageLike, type InlayResult, type PresetName, type TraceOptions } from './index'

const FIXTURES = join(__dirname, '../../../scripts/fixtures')

/** Samples a pixel along each axis. */
const SUB = 3

// --- Images ---------------------------------------------------------------

/** An SVG drawn `width` px wide on white. */
function render(svg: string, width: number): ImageLike {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
  return { data: new Uint8Array(r.pixels), width: r.width, height: r.height }
}

/** Through a JPEG at `quality`, as most images reach the app (and the lossy-only steps run). */
function lossy(img: ImageLike, quality = 72): ImageLike {
  const enc = jpeg.encode({ data: Uint8Array.from(img.data), width: img.width, height: img.height }, quality)
  const d = jpeg.decode(enc.data, { useTArray: true, formatAsRGBA: true })
  return { data: d.data, width: d.width, height: d.height }
}

/** A JPEG file averaged down to `width` px (each output pixel the mean of the source pixels it covers). */
function photo(file: string, width: number): ImageLike {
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
function enlarged(file: string, width: number): ImageLike {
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

const SLOW = !!process.env.INLAY_SLOW

const fixtures = readdirSync(FIXTURES)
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

type Coverage = {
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
function coverage(r: InlayResult, depth = 24): Coverage {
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

const expectTiled = (c: Coverage) => {
  expect(c.overlap).toBeLessThanOrEqual(OVERLAP.trace)
  expect(c.worstPartial).toBeLessThanOrEqual(OVERLAP.pair)
}
const expectNested = (c: Coverage) => {
  expect(c.partial).toBeLessThanOrEqual(OVERLAP.trace)
  expect(c.worstPartial).toBeLessThanOrEqual(OVERLAP.pair)
}

/** The presets that fill the image with shapes (Line art and Centerline trace ink only). */
const FILLED: PresetName[] = ['logo', 'illustration', 'outline', 'poster', 'pixel']
/** The presets that cut shapes out, where `wholeBackground` decides between nested and tiled. Poster stacks, Pixel art always tiles. */
const CUT: PresetName[] = ['logo', 'illustration', 'outline']

describe('coverage and overlap', () => {
  // Thin lines and junctions, a painted poster, soft gradients, and a broken ring whose arcs crossed (see OVERLAP).
  const SPREAD = ['broken', 'junctions-hair', 'painted', 'gradients-soft']
  describe.each(SLOW ? fixtures : fixtures.filter((f) => SPREAD.includes(f.name)))('$name', ({ svg }) => {
    // 320 px, half what `npm run score` traces at, and Tiled through the JPEG only (the clean image has no lossy-only
    // steps to tell the two apart), keep 20 fixtures × 13 traces within CI's time.
    const clean = render(svg, 320)
    const inputs = { clean, jpeg: lossy(clean) }
    it.each(Object.keys(inputs) as (keyof typeof inputs)[])('%s: no gaps in any preset; cut out, nested or tiled', (kind) => {
      const img = inputs[kind]
      for (const preset of FILLED) {
        const c = coverage(trace(img, { preset }))
        expect({ preset, gap: c.gap, at: c.gapAt }).toEqual({ preset, gap: 0, at: [] })
        if (preset === 'pixel') expect(c.overlap).toBe(0)
        if (CUT.includes(preset)) expectNested(c)
      }
      if (kind === 'jpeg')
        for (const preset of CUT) {
          const c = coverage(trace(img, { preset, wholeBackground: false }))
          expect({ preset, gap: c.gap, at: c.gapAt }).toEqual({ preset, gap: 0, at: [] })
          expectTiled(c)
        }
    }, 30_000)
  })

  // #355: Logo moved a junction off the bottom edge of the rocket photo at 640 px, leaving 80 px² there in no shape.
  it('a photo, Logo: the edge stays covered', () => {
    const img = photo(join(FIXTURES, 'photos/rocket.jpg'), 640)
    expect([img.width, img.height]).toEqual([640, 427])
    const nested = coverage(trace(img, { preset: 'logo' }))
    expect(nested.gapAt).toEqual([])
    expectNested(nested)
    const tiled = coverage(trace(img, { preset: 'logo', wholeBackground: false }))
    expect(tiled.gapAt).toEqual([])
    expectTiled(tiled)
  }, 30_000)

  // #364: lines under a pixel wide are shapes of their own width (ridges.ts), level, slanted, curved, crossing, on two
  // colors and beside an edge. Each still lies whole on the shape it is drawn on, or in a hole of its own outline.
  it('hairlines: covered, nested or tiled', () => {
    const lines = [0.5, 0.75, 1].map((sw, k) => `<path d="M20 ${30 + k * 22}H180M${230 + k * 30} 20L${250 + k * 30} 150M40 ${200 + k * 30}Q160 ${150 + k * 30} 290 ${215 + k * 30}" stroke="#1b1b28" stroke-width="${sw}" fill="none"/>`)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><rect width="320" height="320" fill="#f4ecd8"/><rect x="60" y="100" width="130" height="80" fill="#3f8f5a"/><path d="M70 110L180 170M70 170L180 110M125 104V176" stroke="#cfe6a8" stroke-width="0.6" fill="none"/>${lines.join('')}</svg>`
    const clean = render(svg, 320)
    let found = 0
    for (const img of [clean, lossy(clean)])
      for (const preset of CUT) {
        const nested = trace(img, { preset })
        found += nested.paths.length
        const c = coverage(nested)
        expect({ preset, gap: c.gap, at: c.gapAt }).toEqual({ preset, gap: 0, at: [] })
        expectNested(c)
        const t = coverage(trace(img, { preset, wholeBackground: false }))
        expect({ preset, gap: t.gap, at: t.gapAt }).toEqual({ preset, gap: 0, at: [] })
        expectTiled(t)
      }
    // The lines are there to be checked: paper, the block, and most of the twelve lines, in each of six traces.
    expect(found).toBeGreaterThan(6 * 8)
  }, 30_000)

  // #381: a chain along the image's edge turning a corner a pixel or three from its end was fitted round the corner,
  // which no shape then covered (chelsea's bottom-left in every cut-out preset; Poster on all three photos). CI runs
  // chelsea in Logo and Poster, INLAY_SLOW every photo in every filled preset.
  const PHOTOS = SLOW ? ['chelsea', 'coffee', 'rocket'] : ['chelsea']
  describe.each(PHOTOS)('photo %s at 640 px', (name) => {
    const img = photo(join(FIXTURES, `photos/${name}.jpg`), 640)
    it.each(SLOW ? FILLED : (['logo', 'poster'] as PresetName[]))('%s: no gaps; cut out, nested or tiled', (preset) => {
      const c = coverage(trace(img, { preset }))
      expect(c.gapAt).toEqual([])
      if (CUT.includes(preset)) {
        expectNested(c)
        const tiled = coverage(trace(img, { preset, wholeBackground: false }))
        expect(tiled.gapAt).toEqual([])
        expectTiled(tiled)
      }
    }, 30_000)
  })

  // #375: chains drawn as their pixels, the last resort where they cross, still crossed where a junction had been
  // moved off its pixel corner: chelsea enlarged smoothly to 640 px overlapped by 12 px² in Illustration.
  it.each(['logo', 'illustration'] as PresetName[])('chelsea enlarged smoothly, %s: no overlap, nested or tiled', (preset) => {
    const img = enlarged(join(FIXTURES, 'photos/chelsea.jpg'), 640)
    const nested = coverage(trace(img, { preset }))
    expect(nested.gapAt).toEqual([])
    expectNested(nested)
    const tiled = coverage(trace(img, { preset, wholeBackground: false }))
    expect(tiled.gapAt).toEqual([])
    expectTiled(tiled)
  }, 30_000)

  // A thin line's color merged away stays merged: the line pass must not draw it again over the pixels you merged,
  // in that color or in one it measures anew. Merges that empty the trace of the line's colors, as on main.
  it.each([
    ['#e0201c', 0.5],
    ['#e0201c', 0.8],
    ['#20a040', 0.5],
    ['#20a040', 0.6],
  ] as const)('hairline %s %d px: merged into the paper, gone', (color, width) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#f4ecd8"/><rect x="70" y="70" width="40" height="40" fill="#2b4c9a"/><path d="M5 10L60 30M10 50Q30 30 55 60" stroke="${color}" stroke-width="${width}" fill="none"/></svg>`
    const img = render(svg, 120)
    const fills = (o: TraceOptions = {}) => [...new Set(trace(img, { preset: 'logo', ...o }).paths.map((p) => p.fill))]
    const extra = fills().filter((f) => f !== '#f4ecd8' && f !== '#2b4c9a')
    expect(extra.length).toBeGreaterThan(0)
    expect(fills({ merge: Object.fromEntries(extra.map((f) => [f, '#f4ecd8'])) }).sort()).toEqual(['#2b4c9a', '#f4ecd8'])
  })

  // The checker itself: a gap, an overlap and a partial overlap are each seen, and a shape on another counts as nested.
  it('sees gaps and overlaps', () => {
    const at = (d: string[]) => coverage({ width: 10, height: 10, paths: d.map((d) => ({ d, fill: '#000000' })) })
    expect(at(['M0 0L10 0L10 10L0 10Z'])).toMatchObject({ gap: 0, overlap: 0, partial: 0 })
    expect(at(['M0 0L10 0L10 10L0 10Z', 'M2 2L4 2L4 4L2 4Z'])).toMatchObject({ gap: 0, overlap: 4, partial: 0 })
    expect(at(['M0 0L5 0L5 10L0 10Z', 'M6 0L10 0L10 10L6 10Z'])).toMatchObject({ gap: 10, overlap: 0 })
    expect(at(['M0 0L6 0L6 10L0 10Z', 'M5 0L10 0L10 10L5 10Z'])).toMatchObject({ gap: 0, overlap: 10, partial: 10 })
    // A cubic's bulge counts: this one closes 6h = 40.02 px² over its chord (h = 6.67, its handles' height).
    expect(Math.abs(at(['M0 5C0 -1.67 10 -1.67 10 5Z']).gap - (100 - 40.02))).toBeLessThan(1)
  })
})

describe('determinism', () => {
  const pick = (SLOW ? ['painted', 'junctions', 'gradients-soft'] : ['junctions']).map((name) => {
    const clean = render(fixtures.find((f) => f.name === name)!.svg, 240)
    return { name, img: lossy(clean) }
  })
  const ALL: PresetName[] = ['logo', 'illustration', 'outline', 'lineart', 'centerline', 'poster', 'pixel']
  it.each(ALL)('%s: the same bytes twice, and traceAsync agrees', async (preset) => {
    for (const { img } of pick) {
      const a = trace(img, { preset })
      expect(toSvg(trace(img, { preset }))).toBe(toSvg(a))
      expect(await traceAsync(img, { preset })).toEqual(a)
    }
  }, 30_000)
})

describe('degenerate images', () => {
  /** A fixed sequence of bytes, so noise is the same noise every run. */
  const random = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24)
  const image = (width: number, height: number, px: (x: number, y: number) => [number, number, number, number]): ImageLike => {
    const data = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(px(x, y), (y * width + x) * 4)
    return { data, width, height }
  }
  const stripes = (x: number, y: number): [number, number, number, number] => ((x + y) % 4 < 2 ? [20, 30, 200, 255] : [250, 240, 10, 255])
  const next = random(7)
  const images: Record<string, ImageLike> = {
    'one pixel': image(1, 1, () => [200, 40, 40, 255]),
    'one clear pixel': image(1, 1, () => [0, 0, 0, 0]),
    transparent: image(24, 24, () => [255, 255, 255, 0]),
    'one color': image(32, 32, () => [90, 140, 60, 255]),
    'a 1 px row': image(48, 1, stripes),
    'a 1 px column': image(1, 48, stripes),
    'a 2 px row': image(40, 2, stripes),
    noise: image(40, 40, () => [next(), next(), next(), 255]),
    'noise in alpha': image(40, 40, () => [next(), next(), next(), next()]),
  }
  const OPTIONS: TraceOptions[] = [
    {},
    { wholeBackground: false },
    { layers: true, shapes: false },
    { smoothShading: true, deblur: true, gradients: true, keepOutlines: true },
    { grayscale: true, colors: 2, speckle: 0 },
    { strokes: true, closeGaps: true, scale: 2 },
    { colors: 1, tolerance: 0.1, cornerAngle: 0, smoothing: 0 },
    { threshold: null, invert: true, linesOnly: true },
    { threshold: 0, strokeWidth: 0.5 },
  ]
  const PRESETS: PresetName[] = ['logo', 'illustration', 'outline', 'lineart', 'centerline', 'poster', 'pixel']
  it.each(Object.keys(images))('%s: every preset and option set traces, with finite numbers', (name) => {
    const img = images[name]
    for (const preset of PRESETS)
      for (const options of OPTIONS) {
        const where = `${preset} ${JSON.stringify(options)}`
        let r: InlayResult
        try {
          r = trace(img, { preset, ...options })
        } catch (e) {
          throw new Error(`${where}: ${(e as Error).message}`)
        }
        expect([r.width, r.height], where).toEqual([img.width, img.height])
        const svg = toSvg(r)
        expect(svg, where).not.toMatch(/NaN|Infinity|undefined/)
        for (const p of r.paths)
          for (const sub of parsePath(p.d))
            for (const n of sub.nodes) expect([n.x, n.y, n.in?.x ?? 0, n.in?.y ?? 0, n.out?.x ?? 0, n.out?.y ?? 0].every(Number.isFinite), where).toBe(true)
        if (r.measuredWidth !== undefined) expect(Number.isFinite(r.measuredWidth), where).toBe(true)
      }
  }, 30_000)
})

// #356: every dot of a halftone is a hole in the shape under it, and dropping those holes once took time growing with
// their count squared: the shapes stage took 2 s at 10k holes (0.1 s cut out to tile), and minutes at 3200 px.
it('many holes: a 1200 px halftone (10k dots) assembles its shapes in linear time, covered', async () => {
  const w = 1200
  const data = new Uint8Array(w * w * 4)
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      // Square dots: round ones each try for a circle, 4 ms a dot, and that would be most of what this times.
      const dot = x % 12 >= 2 && x % 12 < 10 && y % 12 >= 2 && y % 12 < 10
      data.set(dot ? [200, 40, 40, 255] : [250, 250, 245, 255], (y * w + x) * 4)
    }
  const took: Record<string, number> = {}
  let stage = ''
  let since = performance.now()
  const r = await traceAsync(
    { data, width: w, height: w },
    {
      preset: 'logo',
      onProgress: (s) => {
        const now = performance.now()
        if (stage) took[stage] = (took[stage] ?? 0) + now - since
        ;[stage, since] = [s.stage, now]
      },
    },
  )
  took[stage] = (took[stage] ?? 0) + performance.now() - since
  expect(r.paths.length).toBeGreaterThan(10_000)
  // As a share of the trace, so a slow runner doesn't fail it: about 3% now, a third when it grew with the square.
  const all = Object.values(took).reduce((a, b) => a + b, 0)
  expect(took.shapes / all).toBeLessThan(0.15)
  // Gaps only: which of 10k shapes overlap which is more than this needs.
  expect(coverage(r, 0).gapAt).toEqual([])
}, 120_000)

// A 3200 px trace, timed, with the memory it took (resident, as typed arrays are most of it) and its gaps. Too slow
// for every CI run (about 10 s for the trace alone):
// INLAY_SLOW=1 npx vitest run packages/inlay/src/invariants.test.ts
describe.runIf(process.env.INLAY_SLOW)('size', () => {
  it('3200 px, Logo, through a JPEG: done in time, within memory, covered', () => {
    const img = lossy(render(fixtures.find((f) => f.name === 'painted')!.svg, 3200), 85)
    const before = process.memoryUsage().rss
    const t = performance.now()
    const r = trace(img, { preset: 'logo' })
    const ms = performance.now() - t
    const grew = (process.memoryUsage().rss - before) / 2 ** 20
    console.log(`3200 px Logo: ${Math.round(ms)} ms, resident +${Math.round(grew)} MB, ${r.paths.length} paths`)
    expect(ms).toBeLessThan(60_000)
    expect(grew).toBeLessThan(1024)
    // Gaps only: which shapes overlap which would take gigabytes at this size.
    expect(coverage(r, 0).gapAt).toEqual([])
  }, 180_000)
})
