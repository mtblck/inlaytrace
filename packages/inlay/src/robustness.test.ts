/** Inputs that overflowed the engine: spreads of huge arrays, and palettes past 256 colors. */
import { describe, expect, it } from 'vitest'
import { toSvg, trace, type PresetName } from './index'

function scene(width: number, height: number, colorAt: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...colorAt(x, y), 255], (y * width + x) * 4)
  return { data, width, height }
}

const SIZE = 700

describe('large shapes', () => {
  // Diagonal hatching joined to a spine that runs off the left edge: one open outline with a very
  // long run of cubics and points, which used to be spread into push() and throw a RangeError.
  const hatching = scene(SIZE, SIZE, (x, y) => (y >= 10 && y < SIZE - 10 && x < SIZE - 10 && (x < 6 || (x + y) % 6 < 3) ? [0, 0, 0] : [255, 255, 255]))
  // Logo, Illustration, Poster and Pixel all threw. Logo runs the fitter's and assembly's long pushes, Pixel the
  // assembly's alone; the other two repeat Logo's path at several times the time (25 s on a busy CI runner).
  for (const preset of ['logo', 'pixel'] as PresetName[])
    it(`${preset} traces hatching joined to a spine off the edge`, () => {
      const out = toSvg(trace(hatching, { preset }))
      expect(out).toContain('<path')
    }, 60_000)
})

describe('palettes past 256 colors', () => {
  const side = 80
  // 400 distinct colors, each a 4 × 4 block, far enough apart to stay separate.
  const color = (k: number) => [(k % 8) * 36, (Math.floor(k / 8) % 8) * 36, Math.floor(k / 64) * 40]
  const grid = scene(side, side, (x, y) => color(Math.floor(y / 4) * 20 + Math.floor(x / 4)))
  const fills = (svg: string) => new Set([...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1])).size

  it('the pixel preset keeps 400 colors', () => {
    expect(fills(toSvg(trace(grid, { preset: 'pixel', colors: 400 })))).toBeGreaterThan(256)
  })
  it('the pixel preset keeps 257 colors', () => {
    expect(fills(toSvg(trace(grid, { preset: 'pixel', colors: 257 })))).toBeGreaterThan(256)
  })
  it('an own palette of 400 colors is all used', () => {
    const palette = Array.from({ length: 400 }, (_, k) => `#${color(k).map((v) => v.toString(16).padStart(2, '0')).join('')}`)
    expect(fills(toSvg(trace(grid, { preset: 'pixel', palette })))).toBeGreaterThan(256)
  })
})
