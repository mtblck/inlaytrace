import { describe, expect, it } from 'vitest'
import { fadedLines } from './faded'

/** A white line a pixel wide across black, with a gray stretch in its middle (or, `edge`, a gray strip along a white shape's edge). */
function line(edge = false, w = 60, h = 20) {
  const labels = new Int32Array(w * h) // 0 black
  for (let x = 0; x < w; x++) labels[10 * w + x] = x >= 20 && x < 40 ? 2 : 1 // 1 white, 2 gray
  if (edge) for (let y = 11; y < h; y++) for (let x = 0; x < w; x++) labels[y * w + x] = 1
  return { labels, w, h }
}
const colors = ['#000000', '#ffffff', '#888888']
const drawn = [true, true, true]

describe('fadedLines', () => {
  it("gives a white line's gray stretch back to the line", () => {
    const { labels, w, h } = line()
    expect(fadedLines(labels, w, h, colors, drawn)).toBe(20)
    expect(labels.includes(2)).toBe(false)
  })

  it("leaves the gray along a shape's edge, which is its blend", () => {
    const { labels, w, h } = line(true)
    expect(fadedLines(labels, w, h, colors, drawn)).toBe(0)
  })
})
