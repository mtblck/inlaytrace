/**
 * The clean-up's judgement of small marks (`standsOut`, `toInk`, `keepGlints`), on labels drawn by hand: each test
 * pins one rule by a scene only that rule decides. Whole images through the tracer are in inlay.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { oklabInto, type Rgb } from './palette'
import { finish } from './pause'
import { despur, keepGlints, mergeSpecks, sizesAt, STAND_OUT, type Marks } from './specks'

type Colour = [number, number, number]
const SKIN: Colour = [243, 194, 140]
const SKIN_SHADE: Colour = [236, 182, 128]
const ORANGE: Colour = [164, 85, 30]
const BROWN: Colour = [35, 28, 18]
const NAVY: Colour = [20, 30, 70]
const GREEN: Colour = [70, 160, 90]

/**
 * A scene from rows of characters: each a label (its index in `inks`) and the pixel's colour, which is the label's
 * own unless `key` gives another (a pixel of one colour labeled another, as a merge leaves it).
 */
function scene(rows: string[], inks: Colour[], key: Record<string, [label: number, rgb?: Colour]>) {
  const h = rows.length
  const w = rows[0].length
  const labels = new Int32Array(w * h)
  const rgba = new Uint8Array(w * h * 4)
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const [label, rgb = inks[label]] = key[ch]
      labels[y * w + x] = label
      rgba.set([...rgb, 255], (y * w + x) * 4)
    }),
  )
  const labs = inks.map((c) => {
    const lab = [0, 0, 0]
    oklabInto(c[0], c[1], c[2], lab, 0)
    return lab as unknown as Rgb
  })
  const marks = (flat = true): Marks => ({ rgba, least: STAND_OUT, sizes: sizesAt(1), labs, flat, at: { stamp: null, n: 0, tip: [0, 0, 0], mean: [0, 0, 0] } })
  const at = (x: number, y: number) => labels[y * w + x]
  return { w, h, labels, labs, marks, at }
}

/** A field of skin 20 px square with `mark` (rows of characters) at (6, 6), and what else `put` draws. */
function face(mark: string[], put: (x: number, y: number) => string | undefined = () => undefined) {
  return Array.from({ length: 20 }, (_, y) =>
    Array.from({ length: 20 }, (_, x) => put(x, y) ?? mark[y - 6]?.[x - 6] ?? '.').join(''),
  )
}

// Speckle 4: anything under 16 px is a speck.
const SPECK = 16

describe('small marks in flat art', () => {
  const inks = [SKIN, ORANGE, BROWN, NAVY, SKIN_SHADE]
  const key: Record<string, [number, Colour?]> = { '.': [0], o: [1], b: [2], n: [3], s: [4], B: [1, BROWN] }

  it("draws a mark labeled a mid-tone in the ink its core is (toInk)", () => {
    // Two pixels of brown labeled orange (they merged into it), beside two of orange: the eye is brown, its fringe skin.
    const s = scene(face(['Bo', 'Bo']), inks, key)
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs, false, s.marks())
    expect([s.at(6, 6), s.at(6, 7)]).toEqual([2, 2])
    expect([s.at(7, 6), s.at(7, 7)]).toEqual([0, 0])
  })

  it('leaves a mark in its own colour when under 1.5 px of it would take the ink', () => {
    const s = scene(face(['Bo', 'oo']), inks, key)
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs, false, s.marks())
    expect([s.at(6, 6), s.at(7, 6), s.at(6, 7), s.at(7, 7)]).toEqual([1, 1, 1, 1])
  })

  it('leaves a line kept for its length in its own colour when only its end would take the ink', () => {
    // At speckle 25 (625 px) a 1 px line is kept from 25 px long, and a dot from 35 px: inked, this one would be a dot
    // of 2 px, which the next pass merges.
    const rows = Array.from({ length: 12 }, (_, y) => (y === 6 ? '......BB' + 'o'.repeat(28) + '......' : '.'.repeat(42)))
    const s = scene(rows, inks, key)
    mergeSpecks(s.labels, s.w, s.h, 625, s.labs, false, s.marks())
    expect(s.labels.filter((l) => l === 1)).toHaveLength(30)
  })

  it('passes over the ink beside a mark, and counts a shade of the host as the host', () => {
    // An eye 2 px from the face's outline (navy) and from a shade of the skin, each larger than a speck.
    const s = scene(face(['bb', 'bb'], (x, y) => (y <= 4 ? 'n' : x >= 9 ? 's' : undefined)), inks, key)
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs, false, s.marks())
    expect(s.at(6, 6)).toBe(2)
  })

  it('a shade of the skin past HOST_NEAR, on the far side from the mark, is no host', () => {
    const PINK: Colour = [250, 225, 235]
    const s = scene(face(['bb', 'bb'], (x) => (x >= 9 ? 's' : undefined)), [SKIN, ORANGE, BROWN, NAVY, PINK], key)
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs, false, s.marks())
    expect(s.at(6, 6)).toBe(0)
  })

  it('merges a mark whose ring is no more host than ink', () => {
    // Navy above and left of the eye, 2 px off: 11 of the 20 pixels round it.
    const s = scene(face(['bb', 'bb'], (x, y) => (y <= 4 || x <= 4 ? 'n' : undefined)), inks, key)
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs, false, s.marks())
    expect(s.at(6, 6)).not.toBe(2)
  })

  it('judges every pass by the ring as it was before the first: blends that merged since still pass over', () => {
    // Five 1 px specks of orange round the eye, 2 px out: each merges into the skin, keeping its colour. Read as
    // skin, they would make the ring vary four times as much as the eye stands out.
    const at = new Set(['4,4', '6,4', '9,4', '4,7', '9,9', '6,9', '4,9', '9,6'])
    const s = scene(face(['bb', 'bb'], (x, y) => (at.has(`${x},${y}`) ? 'O' : undefined)), inks, { ...key, O: [1] })
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs, false, s.marks())
    expect(s.at(4, 4)).toBe(0)
    expect(s.at(6, 6)).toBe(2)
  })

  it('in a photo, judges a mark by the one colour round it as before', () => {
    const s = scene(face(['bb', 'bb'], (_, y) => (y <= 4 ? 'n' : undefined)), inks, key)
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs, true, s.marks(false))
    expect(s.at(6, 6)).not.toBe(2)
    const flat = scene(face(['bb', 'bb'], (_, y) => (y <= 4 ? 'n' : undefined)), inks, key)
    mergeSpecks(flat.labels, flat.w, flat.h, SPECK, flat.labs, false, flat.marks())
    expect(flat.at(6, 6)).toBe(2)
  })

  it("keeps a 1 px eye beside the face's outline from despur too, in flat art only", () => {
    // A lone pixel looks like a spur; standing out from the skin with the outline 2 px off, it is an eye.
    const rows = face(['b'], (_, y) => (y <= 4 ? 'n' : undefined))
    const flat = scene(rows, inks, key)
    despur(flat.labels, flat.w, flat.h, flat.marks(), flat.labs)
    expect(flat.at(6, 6)).toBe(2)
    const photo = scene(rows, inks, key)
    despur(photo.labels, photo.w, photo.h, photo.marks(false), photo.labs)
    expect(photo.at(6, 6)).toBe(0)
  })

  it("joins only a core's blends to it (keepGlints)", () => {
    // A brown core, orange blends round it, and a green speck touching them that is no blend of brown and skin.
    const s = scene(face(['.o.', 'obo', '.og']), [SKIN, ORANGE, BROWN, NAVY, GREEN], { '.': [0], o: [1], b: [2], g: [4] })
    finish(keepGlints(s.labels, s.w, s.h, SPECK, s.labs, sizesAt(1), undefined, true))
    expect([s.at(7, 6), s.at(6, 7), s.at(8, 7), s.at(7, 8)]).toEqual([2, 2, 2, 2])
    expect(s.at(8, 8)).toBe(4)
  })
})

describe('a speck beside a smaller speck of another color', () => {
  const INK: Colour = [1, 1, 14]
  const HAIR: Colour = [124, 78, 51]
  const BLUE: Colour = [30, 53, 93]
  const PALER: Colour = [42, 77, 122]
  const key: Record<string, [number, Colour?]> = { '.': [0], h: [1], u: [2], v: [3] }

  it('does not take its color: a pocket of hair between outlines stays hair, three blue pixels beside it or not', () => {
    // 14 px of hair and 3 of blue, both specks: the hair is nearer the blue than the ink, and the two together are no
    // speck. The blue waits a pass (a paler pixel has just joined it), so the hair's turn comes first.
    const s = scene(face(['hhhhuv', 'hhhhu.', 'hhhhu.', 'hh....']), [INK, HAIR, BLUE, PALER], key)
    mergeSpecks(s.labels, s.w, s.h, SPECK, s.labs)
    expect([s.at(6, 6), s.at(9, 8), s.at(7, 9)]).toEqual([1, 1, 1])
    expect([...s.labels]).not.toContain(2)
  })
})

describe('a speck named for the wrong color', () => {
  const HAIR: Colour = [228, 133, 83]
  const PALE_HAIR: Colour = [190, 139, 114]
  const SKY: Colour = [195, 211, 227]
  const FACE: Colour = [220, 190, 171]
  // Left half hair, right half a pale sky, nearer the face's color than the hair is; `p` is paler hair labeled as the face's color.
  const rows = (mark: string) => Array.from({ length: 20 }, (_, y) => Array.from({ length: 20 }, (_, x) => (y >= 8 && y < 11 && x >= 8 && x < 14 ? mark : x < 10 ? 'o' : 'd')).join(''))

  it('joins the color beside it that its pixels are, not the nearest to its label', () => {
    const s = scene(rows('p'), [HAIR, SKY, FACE], { o: [0], d: [1], p: [2, PALE_HAIR] })
    mergeSpecks(s.labels, s.w, s.h, 64, s.labs, false, s.marks())
    expect([...s.labels]).not.toContain(2)
    expect([s.at(8, 9), s.at(13, 9)]).toEqual([0, 0])
  })

  it('leaves a speck that is its color to the usual rules', () => {
    const s = scene(rows('p'), [HAIR, SKY, FACE], { o: [0], d: [1], p: [2] })
    mergeSpecks(s.labels, s.w, s.h, 64, s.labs, false, s.marks())
    expect([...s.labels]).not.toContain(2)
    expect([s.at(8, 9), s.at(13, 9)]).toEqual([1, 1])
  })
})

