import { describe, expect, it } from 'vitest'
import { ownPatches } from './shadows'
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
