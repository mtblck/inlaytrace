import { describe, expect, it } from 'vitest'
import { fadedEnds, ownPatches } from './shadows'
import type { Rgb } from './palette'

const W = 30
const H = 20
const BLACK: Rgb = [3, 7, 16]
const BLUE: Rgb = [28, 69, 123]
const GRAY: Rgb = [189, 194, 203]
const rgbs = [BLUE, GRAY, BLACK]

/** Blue above row 10 and gray below, with a 4 x 3 patch labeled black on the seam (or inside the blue), painted `shade`. */
function picture(shade: Rgb, inside = false) {
  const rgba = new Uint8ClampedArray(W * H * 4)
  const labels = new Int32Array(W * H)
  const top = inside ? 3 : 8
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const patch = x >= 12 && x < 16 && y >= top && y < top + 3
      const label = patch ? 2 : y < 10 ? 0 : 1
      labels[y * W + x] = label
      rgba.set([...(patch ? shade : rgbs[label]), 255], (y * W + x) * 4)
    }
  return { rgba, labels, at: top * W + 13 }
}

describe('ownPatches', () => {
  it('gives a shadowed patch between two shapes to the shape its pixels are nearer', () => {
    const { rgba, labels, at } = picture([43, 56, 69])
    expect(ownPatches(labels, W, H, rgba, rgbs)).toBe(true)
    expect(labels[at]).toBe(0)
  })

  it('leaves a patch that is its own color', () => {
    const { rgba, labels, at } = picture([10, 14, 24])
    expect(ownPatches(labels, W, H, rgba, rgbs)).toBe(false)
    expect(labels[at]).toBe(2)
  })

  it('leaves a dim mark inside one shape', () => {
    const { rgba, labels, at } = picture([43, 56, 69], true)
    expect(ownPatches(labels, W, H, rgba, rgbs)).toBe(false)
    expect(labels[at]).toBe(2)
  })
})

describe('fadedEnds', () => {
  const SKIN: Rgb = [220, 190, 171]
  const INK: Rgb = [10, 22, 51]
  const BROWN: Rgb = [124, 78, 51]
  const inks = [SKIN, INK, BROWN]
  /** On skin: a line 2 px wide from x 4 to 15, then 6 px more labeled brown and painted `shade` (or, `across`, a brown bar crossing the line's end). */
  function line(shade: Rgb, across = false) {
    const rgba = new Uint8ClampedArray(W * H * 4)
    const labels = new Int32Array(W * H)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const on = y >= 9 && y < 11
        const end = across ? x >= 16 && x < 22 && y >= 4 && y < 16 : on && x >= 16 && x < 22
        const label = end ? 2 : on && x >= 4 && x < 16 ? 1 : 0
        labels[y * W + x] = label
        rgba.set([...(end ? shade : inks[label]), 255], (y * W + x) * 4)
      }
    return { rgba, labels, at: 9 * W + 18 }
  }

  it("gives a line's faded end, named for a mid-tone, the line's color", () => {
    const { rgba, labels, at } = line([100, 80, 70])
    expect(fadedEnds(labels, W, H, rgba, inks)).toBe(true)
    expect(labels[at]).toBe(1)
  })

  it('leaves an end that is the color it was named for', () => {
    const { rgba, labels, at } = line(BROWN)
    expect(fadedEnds(labels, W, H, rgba, inks)).toBe(false)
    expect(labels[at]).toBe(2)
  })

  it('leaves a shape that is no slim end', () => {
    const { rgba, labels, at } = line([100, 80, 70], true)
    expect(fadedEnds(labels, W, H, rgba, inks)).toBe(false)
    expect(labels[at]).toBe(2)
  })
})

