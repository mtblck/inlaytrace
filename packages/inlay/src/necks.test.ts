import { describe, expect, it } from 'vitest'
import { splitNecks } from './necks'

const DARK = [44, 58, 101]
const LIGHT = [232, 231, 236]
const colors = ['#e8e7ec', '#2c3a65']

/** Labels and pixels: light ground, dark wherever `dark`, and pixels where `faint` halfway between, labelled dark. */
function picture(w: number, h: number, dark: (x: number, y: number) => boolean, faint: (x: number, y: number) => boolean) {
  const labels = new Int32Array(w * h)
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const c = faint(x, y) ? DARK.map((v, k) => Math.round((v + LIGHT[k]) / 2)) : dark(x, y) ? DARK : LIGHT
      labels[i] = dark(x, y) || faint(x, y) ? 1 : 0
      rgba.set([...c, 255], i * 4)
    }
  return { labels, rgba }
}
const regions = (labels: Int32Array, w: number, h: number) => {
  const seen = new Uint8Array(w * h)
  let count = 0
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || labels[s] !== 1) continue
    count++
    const stack = [s]
    seen[s] = 1
    while (stack.length) {
      const i = stack.pop()!
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < w * h && Math.abs((j % w) - (i % w)) <= 1 && !seen[j] && labels[j] === 1) (seen[j] = 1), stack.push(j)
    }
  }
  return count
}

describe('two small shapes joined where the gap between them faded', () => {
  it('parts two keys whose one-pixel gap was labelled as key', () => {
    // Two 10 × 6 keys at x 5–14 and 16–25, the column between them (x 15) halfway to the ground.
    const { labels, rgba } = picture(30, 12, (x, y) => y >= 3 && y < 9 && x >= 5 && x <= 25 && x !== 15, (x, y) => y >= 3 && y < 9 && x === 15)
    expect(regions(labels, 30, 12)).toBe(1)
    expect(splitNecks(labels, rgba, 30, 12, colors, [true, true])).toBe(true)
    expect(regions(labels, 30, 12)).toBe(2)
  })

  it('leaves a hairline that a JPEG lightened in places whole', () => {
    // A 2 px line, 24 long, lighter at its middle.
    const { labels, rgba } = picture(30, 8, (x, y) => y >= 3 && y < 5 && x >= 3 && x < 27, (x, y) => y >= 3 && y < 5 && x === 15)
    expect(splitNecks(labels, rgba, 30, 8, colors, [true, true])).toBe(false)
    expect(regions(labels, 30, 8)).toBe(1)
  })

  it('leaves a shape whose thin part is its own color', () => {
    // Two blocks joined by a 1 px bar in the dark color.
    const { labels, rgba } = picture(30, 12, (x, y) => (y >= 3 && y < 9 && ((x >= 5 && x < 14) || (x >= 17 && x <= 25))) || (y === 6 && x >= 14 && x < 17), () => false)
    expect(splitNecks(labels, rgba, 30, 12, colors, [true, true])).toBe(false)
  })

  it('parts two keys that touch only at a corner', () => {
    const w = 30
    const h = 18
    const { labels, rgba } = picture(w, h, (x, y) => (x >= 5 && x <= 14 && y >= 3 && y <= 8) || (x >= 15 && x <= 24 && y >= 9 && y <= 14), () => false)
    expect(splitNecks(labels, rgba, w, h, colors, [true, true])).toBe(true)
    // No 2 × 2 block left with key on one diagonal and gap on the other.
    const at = (x: number, y: number) => labels[y * w + x]
    expect(at(14, 8) === 1 && at(15, 9) === 1).toBe(false)
  })
})

