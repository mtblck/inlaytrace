import { describe, expect, it } from 'vitest'
import { lineInks } from './lineInks'

/** A skin-colored half and an orange half, with a line 2 px wide in `ink` between them, 200 px long. */
function parted(ink: [number, number, number], w = 60, h = 200) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) px.set([...(x === 29 || x === 30 ? ink : x < 29 ? [220, 190, 171] : [228, 133, 83]), 255], (y * w + x) * 4)
  return { px, w }
}
const fills = ['#dcbeab', '#e48553', '#0a1633']

describe('lineInks', () => {
  it('finds the ink of a thin drawn line that no picked color is near', () => {
    // A film poster's face lines, dark brown between skin and hair: with navy the nearest color, they were navy.
    const { px, w } = parted([55, 5, 10])
    const inks = lineInks(px, w, fills)
    expect(inks).toHaveLength(1)
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(inks[0].slice(at, at + 2), 16))
    expect(Math.abs(r - 55) + Math.abs(g - 5) + Math.abs(b - 10)).toBeLessThan(6)
  })

  it('adds nothing for a line in a color already picked', () => {
    const { px, w } = parted([10, 22, 51])
    expect(lineInks(px, w, fills)).toEqual([])
  })

  it('adds nothing for a short mark', () => {
    const { px, w } = parted([55, 5, 10], 60, 60)
    expect(lineInks(px, w, fills)).toEqual([])
  })

  it('adds nothing for a line that is a blend of two picked colors', () => {
    // Halfway from navy to skin: a line thinner than a pixel, not an ink of its own.
    const { px, w } = parted([115, 106, 111])
    expect(lineInks(px, w, fills)).toEqual([])
  })
})
