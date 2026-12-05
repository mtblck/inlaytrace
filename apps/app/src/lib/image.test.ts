import { describe, expect, it } from 'vitest'
import { coverColours, inColor } from './image'

/** A 96 × 96 image from a colour per pixel. */
function image(colour: (x: number, y: number) => [number, number, number]) {
  const rgba = new Uint8ClampedArray(96 * 96 * 4)
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const i = (y * 96 + x) * 4
      rgba.set([...colour(x, y), 255], i)
    }
  return rgba
}

describe('coverColours', () => {
  it('counts a few for flat art', () => {
    const flag = image((x) => (x < 32 ? [200, 30, 40] : x < 64 ? [250, 250, 250] : [20, 40, 160]))
    expect(coverColours(flag)).toBe(3)
  })

  it('counts many for a smooth two-way gradient, as in a photo', () => {
    const sky = image((x, y) => [x * 2.6, y * 2.6, 128])
    expect(coverColours(sky)).toBeGreaterThan(30)
  })

  it('ignores transparent pixels', () => {
    const rgba = image(() => [10, 10, 10])
    for (let i = 0; i < rgba.length / 2; i += 4) rgba.set([255, 0, 0, 0], i)
    expect(coverColours(rgba)).toBe(1)
  })
})

describe('inColor (Lines only starts on for an image in color)', () => {
  /** n pixels of each [r, g, b, a] given as [pixel, count]. */
  const px = (...runs: [number[], number][]) => Uint8ClampedArray.from(runs.flatMap(([p, n]) => Array.from({ length: n }, () => p).flat()))
  it('is off for black ink on white, scanned grays and all', () => {
    expect(inColor(px([[255, 255, 255, 255], 900], [[20, 20, 20, 255], 80], [[140, 130, 120, 255], 20]))).toBe(false)
  })
  it('is on for a painted drawing, and from 3% of colored pixels', () => {
    expect(inColor(px([[255, 255, 255, 255], 600], [[200, 100, 50, 255], 300], [[0, 0, 0, 255], 100]))).toBe(true)
    expect(inColor(px([[255, 255, 255, 255], 97], [[200, 100, 50, 255], 3]))).toBe(true)
    expect(inColor(px([[255, 255, 255, 255], 98], [[200, 100, 50, 255], 2]))).toBe(false)
  })
  it('leaves transparent pixels out, and is off for a fully transparent image', () => {
    expect(inColor(px([[200, 100, 50, 0], 900], [[0, 0, 0, 255], 100]))).toBe(false)
    expect(inColor(px([[200, 100, 50, 0], 100]))).toBe(false)
  })
})
