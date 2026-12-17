import { describe, expect, it } from 'vitest'
import { seamLines } from './seams'

/** A light shape over a green one, meeting along a slanted line; with `rule`, a gray line a pixel wide on the seam. */
function seam(rule: boolean, w = 60, h = 40) {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const labels = new Int32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const at = 10 + x / 2 // the seam's row in this column
      const below = y > at
      const onRule = rule && Math.abs(y - at) < 0.75
      const c = onRule ? [0x84, 0x9d, 0xa2] : below ? [0xa3, 0xe3, 0xc5] : [0xe8, 0xe7, 0xec]
      rgba.set([...c, 255], i * 4)
      labels[i] = below ? 1 : 0
    }
  return { rgba, labels, w, h }
}

describe('seamLines', () => {
  const colors = ['#e8e7ec', '#a3e3c5', '#849da2']
  const drawn = [true, true, true]

  it('draws a gray rule on the seam between two colors', () => {
    const { rgba, labels, w, h } = seam(true)
    expect(seamLines(labels, rgba, w, h, colors, drawn)).toBeGreaterThan(20)
    let ruled = 0
    for (const l of labels) if (l === 2) ruled++
    // About one pixel per column along the seam.
    expect(ruled).toBeGreaterThan(30)
    expect(ruled).toBeLessThan(2 * w)
  })

  it('leaves a plain edge between two colors alone', () => {
    const { rgba, labels, w, h } = seam(false)
    expect(seamLines(labels, rgba, w, h, colors, drawn)).toBe(0)
  })
})
