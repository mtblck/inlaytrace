// @vitest-environment jsdom
/** More detail in one area (lib/detail.ts) on the real paper.js core build, loaded under jsdom as boolean.test.ts does. */
import { beforeAll, describe, expect, it } from 'vitest'
import type PaperNS from 'paper/dist/paper-core'
import { areaOf, boxOf, inPalette, paletteOf, scaleFor, setInDetail } from './detail'
import type { MaskStroke } from './cleanup'
import { scopeFor } from './mirror'
import type { Trace } from './svg'

let paper: typeof PaperNS
beforeAll(async () => {
  const inert: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'canvas' ? undefined : inert),
    apply: () => inert,
  })
  HTMLCanvasElement.prototype.getContext = (() => inert) as unknown as HTMLCanvasElement['getContext']
  const m = await import('paper/dist/paper-core')
  paper = ((m as unknown as { default?: typeof PaperNS }).default ?? m) as typeof PaperNS
})

const item = (d: string) => new (scopeFor(paper).CompoundPath)({ pathData: d, insert: false })
const area = (d: string) => Math.abs((item(d) as unknown as { area: number }).area)
const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`
/** A dab of `size` (a fraction of the long edge, so its diameter) at each point, given as fractions. */
const stroke = (tool: MaskStroke['tool'], size: number, ...pts: [number, number][]): MaskStroke => ({ kind: 'mask', tool, size, hardness: 1, points: pts.flatMap(([x, y]) => [x, y, 1]) })

describe('the painted area', () => {
  it('is the dabs along each stroke, less what Less detail takes back', () => {
    const one = areaOf(paper, [stroke('detail', 0.2, [0.5, 0.5])], 100, 100)!
    expect(Math.abs((one as unknown as { area: number }).area)).toBeCloseTo(Math.PI * 100, -1)
    // A stroke across the page is one piece, its dabs joined.
    const line = areaOf(paper, [stroke('detail', 0.1, [0.2, 0.5], [0.8, 0.5])], 100, 100)!
    expect(line.bounds.width).toBeCloseTo(70, 0)
    expect(Math.abs((line as unknown as { area: number }).area)).toBeGreaterThan(60 * 10 * 0.9)
    // Less detail over all of it leaves nothing.
    expect(areaOf(paper, [stroke('detail', 0.1, [0.5, 0.5]), stroke('plain', 0.3, [0.5, 0.5])], 100, 100)).toBeNull()
  })

  it('grown, holds all of itself, between dabs too', () => {
    // Points 20 px apart with a 20 px radius: grown dabs placed on their own radius would dip inside the area's edge.
    const pts: [number, number][] = Array.from({ length: 13 }, (_, i) => [0.4 + (0.22 * i) / 12, 0.47])
    const strokes = [stroke('detail', 0.025, ...pts)]
    const a = areaOf(paper, strokes, 1073, 1600)!
    const grown = areaOf(paper, strokes, 1073, 1600, 0.75)!
    expect(Math.abs((a.subtract(grown, { insert: false }) as unknown as { area: number }).area)).toBeLessThan(1e-3)
    expect(grown.bounds.top).toBeCloseTo(a.bounds.top - 0.75, 1)
  })

  it('stays on the picture, and its box is a little bigger, in whole pixels', () => {
    const a = areaOf(paper, [stroke('detail', 0.2, [0.02, 0.5])], 100, 100)!
    expect(a.bounds.left).toBeCloseTo(0, 5)
    expect(boxOf(a, 100, 100)).toEqual({ x: 0, y: 36, width: 16, height: 28 })
    expect(scaleFor({ x: 0, y: 0, width: 100, height: 50 })).toBe(2)
    expect(scaleFor({ x: 0, y: 0, width: 2400, height: 50 })).toBeCloseTo(4 / 3)
  })
})

describe('setting the area in', () => {
  // The trace: white paper, a red bar across the middle, and text set as type over it all.
  const trace: Trace = {
    width: 100,
    height: 100,
    paths: [
      { d: rect(0, 0, 100, 100), fill: '#ffffff' },
      { d: rect(0, 45, 100, 10), fill: '#ff0000' },
      { d: rect(40, 48, 20, 4), fill: '#000000' },
    ],
  }
  // The area: a 20 px square round the middle, traced at 2× (box 36–64, so 56 px): white, the bar, and an eye the 1× trace lost.
  const a = () => item(rect(40, 40, 20, 20))
  const box = { x: 36, y: 36, width: 28, height: 28 }
  const detail: Trace = {
    width: 56,
    height: 56,
    paths: [
      { d: `${rect(0, 0, 56, 18)} ${rect(0, 38, 56, 18)}`, fill: '#ffffff' },
      // Cut round the eye, as a tiled trace is.
      { d: `${rect(0, 18, 56, 20)} M26 26L26 30L30 30L30 26Z`, fill: '#ff0000' },
      { d: rect(26, 26, 4, 4), fill: '#0000ff' },
    ],
  }

  it('keeps a shape holding the whole area whole underneath, and joins what crosses its edge', () => {
    const out = setInDetail(paper, trace, detail, a(), box, 2, { textPaths: 1 })
    // The paper holds the area: untouched, first.
    expect(out.paths[0]).toBe(trace.paths[0])
    // The bar crossed the edge: one shape again, as long and as wide as it was.
    const bars = out.paths.filter((p) => p.fill === '#ff0000')
    expect(bars).toHaveLength(1)
    expect(area(bars[0].d)).toBeCloseTo(1000 - 4, 0)
    // The area's own shapes come after, cut to it; the eye is in, at the trace's scale.
    const eye = out.paths.find((p) => p.fill === '#0000ff')!
    expect(item(eye.d).bounds.left).toBeCloseTo(49, 3)
    expect(area(eye.d)).toBeCloseTo(4, 3)
    expect(out.paths.filter((p) => p.fill === '#ffffff').slice(1).every((p) => area(p.d) <= 20 * 20 * 0.5 + 1e-6)).toBe(true)
    // Text set as type stays as it was, on top.
    expect(out.paths.at(-1)).toBe(trace.paths[2])
  })

  it('cuts every shape with Tiled, so nothing overlaps', () => {
    // Tiled: the paper is cut round the bar, not under it.
    const tiled: Trace = { ...trace, paths: [{ d: `${rect(0, 0, 100, 45)} ${rect(0, 55, 100, 45)}`, fill: '#ffffff' }, ...trace.paths.slice(1)] }
    const out = setInDetail(paper, tiled, detail, a(), box, 2, { textPaths: 1, tiled: true })
    const flat = out.paths.slice(0, -1)
    let sum = 0
    for (const p of flat) sum += area(p.d)
    // The shapes tile the page exactly.
    expect(sum).toBeCloseTo(100 * 100, 0)
    // The paper's piece and the area's white joined into one.
    expect(flat.filter((p) => p.fill === '#ffffff')).toHaveLength(1)
  })

  it('splits lines where they cross the edge', () => {
    const lines: Trace = { width: 100, height: 100, paths: [{ d: 'M0 50L100 50', fill: '#000000', stroke: 2 }] }
    const strokes: Trace = { width: 56, height: 56, paths: [{ d: 'M0 28L56 28', fill: '#000000', stroke: 4 }] }
    const out = setInDetail(paper, lines, strokes, a(), box, 2)
    expect(out.paths).toHaveLength(2)
    const [outside, inside] = out.paths.map((p) => item(p.d))
    // Two pieces, 0–40 and 60–100.
    expect(outside.children.map((c) => Math.round(c.bounds.width))).toEqual([40, 40])
    expect(inside.bounds.left).toBeCloseTo(40, 3)
    expect(inside.bounds.width).toBeCloseTo(20, 3)
    expect(out.paths[1].stroke).toBe(2)
  })

  it('traces the area in as many colors as reach it, then takes them to the trace’s own', () => {
    const far: Trace = { ...trace, paths: [...trace.paths.slice(0, 2), { d: rect(90, 90, 5, 5), fill: '#00ff00' }, trace.paths[2]] }
    expect(paletteOf(paper, far, a(), 1)).toEqual({ all: ['#ffffff', '#ff0000', '#00ff00'], near: 2 })
    expect(inPalette(detail, ['#ffffff', '#ff0000']).paths.map((p) => p.fill)).toEqual(['#ffffff', '#ff0000', '#ff0000'])
  })
})
