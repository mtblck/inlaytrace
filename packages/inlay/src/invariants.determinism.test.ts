/**
 * Invariants: the same bytes every time, and degenerate images trace without a throw or NaN.
 * The checker and the overview are in invariants.testkit.ts.
 */
import { describe, expect, it } from 'vitest'
import { parsePath } from './path'
import { trace, traceAsync, toSvg, type ImageLike, type InlayResult, type PresetName, type TraceOptions } from './index'

import { fixtures, lossy, render, SLOW } from './invariants.testkit'

describe('determinism', () => {
  const pick = (SLOW ? ['painted', 'junctions', 'gradients-soft'] : ['junctions']).map((name) => {
    const clean = render(fixtures.find((f) => f.name === name)!.svg, 240)
    return { name, img: lossy(clean) }
  })
  const ALL: PresetName[] = ['logo', 'illustration', 'outline', 'lineart', 'centerline', 'poster', 'pixel', 'lowpoly']
  it.each(ALL)('%s: the same bytes twice, and traceAsync agrees', async (preset) => {
    for (const { img } of pick) {
      const a = trace(img, { preset })
      expect(toSvg(trace(img, { preset }))).toBe(toSvg(a))
      expect(await traceAsync(img, { preset })).toEqual(a)
    }
  })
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
    { shapes: 'tiled' },
    { shapes: 'layers', exactShapes: false },
    { smoothShading: true, deblur: true, gradients: true, keepOutlines: true },
    { grayscale: true, colors: 2, speckle: 0 },
    { strokes: true, closeGaps: true, scale: 2 },
    { colors: 1, tolerance: 0.1, cornerAngle: 0, smoothing: 0 },
    { threshold: null, invert: true, linesOnly: true },
    { threshold: 0, strokeWidth: 0.5 },
  ]
  const PRESETS: PresetName[] = ['logo', 'illustration', 'outline', 'lineart', 'centerline', 'poster', 'pixel', 'lowpoly']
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
  })
})
