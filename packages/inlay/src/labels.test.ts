/**
 * Labeling a blend (`labelPalette`): a pixel between two colours of the palette, read as a mix of them. Each test
 * pins one rule of `localMixes` by a small image only that rule decides.
 */
import { describe, expect, it } from 'vitest'
import { labelPalette } from './labels'
import { finish } from './pause'

type Rgb = [number, number, number]
const hex = (c: Rgb) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, k) => Math.round(v + (b[k] - v) * t)) as Rgb

/** A field of `back`, `w` × `h`, with `draw(x, y)` over it (null: transparent, left black), labeled as flat art with `palette`; with `local: false`, by `mixOf` alone. */
function label(palette: Rgb[], back: Rgb, draw: (x: number, y: number) => Rgb | null | undefined, { w = 16, h = 12, local = true } = {}) {
  const rgba = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = draw(x, y)
      rgba.set(c === null ? [0, 0, 0, 0] : [...(c ?? back), 255], (y * w + x) * 4)
    }
  const { labels, colors } = finish(labelPalette(rgba, w, h, palette.map(hex), true, { local }))
  return (x: number, y: number) => colors[labels[y * w + x]]
}

// The pumpkin poster's skin, its brows' and eyes' inks, and the greens and rusts of its hay wagon.
const SKIN: Rgb = [243, 194, 140]
const INK: Rgb = [35, 28, 18]
const GREEN: Rgb = [74, 99, 66]
const SAGE: Rgb = [74, 106, 78]
const RUST: Rgb = [190, 114, 46]
const BROWN: Rgb = [164, 85, 30]
const POSTER = [SKIN, INK, GREEN, SAGE, RUST, BROWN]

describe('a blend labeled as a mix of a colour seen beside it (localMixes)', () => {
  // A brow's edge, blurred by the enlargement: 38% skin, 62% ink, and as near a mix of the green and the rust.
  const EDGE: Rgb = [118, 92, 53]

  it('takes the ink of a brow on skin, not a third colour', () => {
    const at = label(POSTER, SKIN, (x, y) => (y === 5 && x >= 4 && x < 12 ? EDGE : undefined))
    expect(at(8, 5)).toBe(hex(INK))
    // Without it, the pair mixOf finds is the green and the rust.
    const was = label(POSTER, SKIN, (x, y) => (y === 5 && x >= 4 && x < 12 ? EDGE : undefined), { local: false })
    expect(was(8, 5)).toBe(hex(GREEN))
  })

  it("keeps a thin mark's ink up to MIX_INK of the colour round it", () => {
    // A little more skin than ink, and as yellow as the edge above, which mixOf read as rust: a mark too thin for a
    // plain pixel of its own keeps its ink.
    const HALF: Rgb = [147, 116, 70]
    expect(label(POSTER, SKIN, (x, y) => (y === 5 && x >= 4 && x < 12 ? HALF : undefined), { local: false })(8, 5)).toBe(hex(RUST))
    expect(label(POSTER, SKIN, (x, y) => (y === 5 && x >= 4 && x < 12 ? HALF : undefined))(8, 5)).toBe(hex(INK))
  })

  it('keeps a blend labeled one end of its pair', () => {
    // Read by mixOf as more skin than ink: an edge's blend, which stays where it was put.
    const MORE_SKIN: Rgb = [151, 119, 72]
    expect(label(POSTER, SKIN, (x, y) => (y === 5 && x >= 4 && x < 12 ? MORE_SKIN : undefined))(8, 5)).toBe(hex(SKIN))
  })

  it('reads only a blend at an edge against the colours beside it (MIX_EDGE)', () => {
    // A patch 3 px square in the half-and-half colour mixOf read as rust: its rim lies on an edge with the skin and
    // takes the ink; inside it, nothing changes from pixel to pixel (soft shading's bands are gradient.ts's), and
    // mixOf's reading stands.
    const HALF: Rgb = [147, 116, 70]
    const at = label(POSTER, SKIN, (x, y) => (x >= 7 && x < 10 && y >= 4 && y < 7 ? HALF : undefined))
    expect(at(7, 4)).toBe(hex(INK))
    expect(at(8, 5)).toBe(hex(RUST))
  })

  it('reads no edge against a transparent neighbour', () => {
    // The patch above with its middle beside a hole: the hole's black is the file's filler, not a colour drawn there.
    const HALF: Rgb = [147, 116, 70]
    const at = label(POSTER, SKIN, (x, y) => (x === 9 && y === 5 ? null : x >= 7 && x < 10 && y >= 4 && y < 7 ? HALF : undefined))
    expect(at(8, 5)).toBe(hex(RUST))
  })

  it('reads the same at an enlargement, and at the border', () => {
    const at = (scale: number) => {
      const w = 16
      const h = 12
      const rgba = new Uint8Array(w * h * 4)
      for (let i = 0; i < w * h; i++) rgba.set([...(i % w === 0 ? [118, 92, 53] : SKIN), 255], i * 4)
      const { labels, colors } = finish(labelPalette(rgba, w, h, POSTER.map(hex), true, { local: true, scale }))
      return colors[labels[5 * w]]
    }
    // A brow's blurred edge down the left border: the ink, at 1× and 2×, as in the image's middle.
    expect(at(1)).toBe(hex(INK))
    expect(at(2)).toBe(hex(INK))
  })

  it("keeps mixOf's reading of a colour of its own off the palette (MIX_FIT)", () => {
    // A line in an ink between the palette's navy and black, on paper: no nearer a mix with the paper than to the navy.
    const NAVY: Rgb = [31, 42, 61]
    const BLACK: Rgb = [21, 17, 15]
    const PAPER: Rgb = [244, 236, 216]
    const at = label([NAVY, BLACK, PAPER, [141, 90, 59]], PAPER, (x, y) => (y === 5 && x >= 4 && x < 12 ? [30, 28, 40] : undefined))
    for (let x = 4; x < 12; x++) expect(at(x, 5)).toBe(hex(NAVY))
  })
})
