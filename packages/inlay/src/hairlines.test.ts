import { describe, expect, it } from 'vitest'
import { hairlinesOf } from './strokes'

/** Two dark shapes with a white line `tall` px wide between them, on a white page (label 0 white, 1 dark). */
function parted(tall: number, w = 80, h = 40) {
  const labels = new Int32Array(w * h)
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = 5; y < 35; y++)
    for (let x = 10; x < 70; x++) {
      if (y >= 20 && y < 20 + tall) continue
      labels[y * w + x] = 1
      rgba.set([20, 20, 20, 255], (y * w + x) * 4)
    }
  return { labels, rgba, w, h }
}
const colors = ['#ffffff', '#141414']
const drawn = [true, true]
const o = { tolerance: 1, cornerAngle: 45 }

describe('hairlinesOf', () => {
  it('draws a white line between two shapes as one stroke, and the shapes meet under it', () => {
    const { labels, rgba, w, h } = parted(1)
    const lines = hairlinesOf(rgba, labels, w, h, colors, drawn, o)
    expect(lines).toHaveLength(1)
    expect(lines[0].fill).toBe('#ffffff')
    expect(lines[0].stroke).toBeGreaterThan(0.5)
    expect(lines[0].stroke).toBeLessThan(1.5)
    // The line's pixels are the dark shapes' now.
    for (let x = 20; x < 60; x++) expect(labels[20 * w + x]).toBe(1)
  })

  it('leaves a gap too wide to be a hairline as it is', () => {
    const { labels, rgba, w, h } = parted(6)
    expect(hairlinesOf(rgba, labels, w, h, colors, drawn, o)).toHaveLength(0)
    expect(labels[22 * w + 40]).toBe(0)
  })

  it('follows the line through pixels that were labelled as the shape beside it', () => {
    const { labels, rgba, w, h } = parted(1)
    // The right half is gray shapes, and there the line is dim and took their label.
    for (let y = 5; y < 35; y++)
      for (let x = 40; x < 70; x++) {
        labels[y * w + x] = 2
        const v = y === 20 ? 190 : 120
        rgba.set([v, v, v, 255], (y * w + x) * 4)
      }
    const lines = hairlinesOf(rgba, labels, w, h, ['#ffffff', '#141414', '#787878'], [true, true, true], o)
    expect(lines).toHaveLength(1)
    const xs = [...lines[0].d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => +m[1])
    expect(Math.max(...xs)).toBeGreaterThan(62)
    expect(Math.min(...xs)).toBeLessThan(18)
  })
})
