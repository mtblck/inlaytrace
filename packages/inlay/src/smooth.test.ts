import { describe, expect, it } from 'vitest'
import { boostLines, ridges, smoothShading } from './smooth'

/** A w × h image, each pixel's colour from `f`. */
function image(w: number, h: number, f: (x: number, y: number) => [number, number, number, number?]) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = f(x, y)
      px.set([r, g, b, a], (y * w + x) * 4)
    }
  return px
}

const spread = (px: Uint8ClampedArray, w: number, x0: number, x1: number, y0: number, y1: number) => {
  let lo = 255
  let hi = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      lo = Math.min(lo, px[(y * w + x) * 4])
      hi = Math.max(hi, px[(y * w + x) * 4])
    }
  return hi - lo
}

describe('smoothShading', () => {
  // Skin (light) beside a dark coat, both with ±12 levels of noise.
  const noise = (x: number, y: number) => (((x * 7919 + y * 104729) % 25) - 12)
  const w = 40
  const h = 30
  const src = image(w, h, (x, y) => {
    const v = (x < 20 ? 230 : 40) + noise(x, y)
    return [v, v, v]
  })
  const out = smoothShading(src, w, h)

  it('evens out the noise inside a color', () => {
    expect(spread(src, w, 4, 16, 4, 26)).toBeGreaterThan(20)
    expect(spread(out, w, 4, 16, 4, 26)).toBeLessThan(8)
  })

  it('keeps the edge between colors sharp', () => {
    for (let y = 4; y < 26; y++) {
      expect(out[(y * w + 19) * 4]).toBeGreaterThan(200)
      expect(out[(y * w + 20) * 4]).toBeLessThan(70)
    }
  })

  it('leaves transparent pixels alone and out of the average', () => {
    const cut = image(10, 10, (x) => (x < 5 ? [200, 100, 50] : [0, 0, 0, 0]))
    const smoothed = smoothShading(cut, 10, 10)
    expect([...smoothed]).toEqual([...cut])
  })

  it('leaves kept pixels alone and out of the average', () => {
    // A dark line down the skin, marked to keep: smoothing would blur it into the skin.
    const lined = image(w, h, (x, y) => (x === 10 ? [0, 0, 0] : src.slice((y * w + x) * 4, (y * w + x) * 4 + 3) as unknown as [number, number, number]))
    const keep = new Uint8Array(w * h).map((_, i) => (i % w === 10 ? 1 : 0))
    const kept = smoothShading(lined, w, h, keep)
    for (let y = 0; y < h; y++) expect(kept[(y * w + 10) * 4]).toBe(0)
    expect(kept[(15 * w + 9) * 4]).toBeGreaterThan(200)
  })
})

describe('thin lines through smoothing', () => {
  // A faint vein 1 px wide, 20 levels lighter than the green round it, with ±4 levels of noise,
  // a dark speck as faint, and a strong edge with a faint line of ringing 3 px from it.
  const noise = (x: number, y: number) => (((x * 7919 + y * 104729) % 9) - 4)
  const w = 60
  const h = 40
  const src = image(w, h, (x, y) => {
    const speck = x >= 10 && x <= 11 && y >= 30 && y <= 31
    const v = (x === 20 ? 120 : x === 47 ? 112 : x >= 50 ? 230 : speck ? 80 : 100) + noise(x, y)
    return [v, v + 30, v - 40]
  })
  const lines = ridges(src, w, h, 1, 30)

  it('finds a faint line that runs a long way, and not a speck or the ringing beside an edge', () => {
    for (let y = 5; y < 35; y++) expect(lines[y * w + 20]).toBe(2)
    expect(lines[30 * w + 10]).not.toBe(2)
    for (let y = 5; y < 35; y++) expect(lines[y * w + 47]).not.toBe(2)
  })

  it('keeps the line when smoothing evens out the noise round it', () => {
    const out = smoothShading(src, w, h, undefined, 15)
    for (let y = 5; y < 35; y++) {
      expect(out[(y * w + 20) * 4] - out[(y * w + 15) * 4]).toBeGreaterThan(14)
      expect(Math.abs(out[(y * w + 19) * 4] - 100)).toBeLessThan(4)
    }
    expect(spread(out, w, 4, 16, 4, 26)).toBeLessThan(4)
  })
})

describe('boostLines', () => {
  // A dark scene: two near-equal greys (40 and 44) parted by a faint line 2 px wide at 32,
  // with a lone dark speck of the same depth in the left grey.
  const w = 60
  const h = 40
  const src = image(w, h, (x, y) => {
    const v = x === 29 || x === 30 ? 32 : x < 29 ? 40 : 44
    const speck = x >= 10 && x <= 11 && y >= 10 && y <= 11
    return speck ? [32, 32, 32] : [v, v, v]
  })
  const out = boostLines(src, w, h, 2)

  it('darkens a faint line that runs a long way, keeping its sides', () => {
    expect(out[(20 * w + 29) * 4]).toBeLessThan(20)
    expect(out[(20 * w + 20) * 4]).toBe(40)
    expect(out[(20 * w + 40) * 4]).toBe(44)
  })

  it('leaves short dark marks alone: texture, not lines', () => {
    expect(out[(10 * w + 10) * 4]).toBe(32)
  })

  it('marks the pixels it darkens', () => {
    const lines = new Uint8Array(w * h)
    boostLines(src, w, h, 2, lines)
    expect([lines[20 * w + 29], lines[20 * w + 30], lines[20 * w + 20], lines[10 * w + 10]]).toEqual([1, 1, 0, 0])
  })

  it('leaves a strong line as it is, so it keeps its color', () => {
    const brow = image(w, h, (x) => (x === 29 || x === 30 ? [140, 90, 58] : [243, 214, 164]))
    const r = boostLines(brow, w, h, 2)[(20 * w + 29) * 4]
    expect(r).toBe(140)
  })

  it('never darkens a dark outline to black', () => {
    // A navy line 28 levels below a blue ground: darkened by a flat 30 it went black.
    const navy = image(w, h, (x) => (x === 29 || x === 30 ? [10, 22, 51] : [30, 53, 93]))
    const out = boostLines(navy, w, h, 2)
    const at = (20 * w + 29) * 4
    expect(out[at + 2]).toBeGreaterThan(40)
    expect(out[at + 2]).toBeLessThanOrEqual(51)
  })

  it('still finds two lines drawn close together: the paint between them is no speck', () => {
    // Hatching: two 2 px lines 12 levels darker than the paint, 3 px apart.
    const hatch = image(w, h, (x) => (x === 26 || x === 27 || x === 31 || x === 32 ? [88, 88, 88] : [100, 100, 100]))
    const lines = new Uint8Array(w * h)
    boostLines(hatch, w, h, 2, lines)
    expect([lines[20 * w + 26], lines[20 * w + 27], lines[20 * w + 31], lines[20 * w + 32], lines[20 * w + 29]]).toEqual([1, 1, 1, 1, 0])
  })

  it("leaves a print's stipple alone, dark specks among light ones, and still finds the line through it", () => {
    // Skin stippled with specks 12 darker and 12 lighter, dense enough to touch, and a 2 px ink line down the middle.
    const speck = (x: number, y: number) => (((x * 7 + y * 13) % 5 === 0 ? -12 : 0) + ((x * 11 + y * 3) % 5 === 0 ? 12 : 0))
    const skin = image(w, h, (x, y) => (x === 29 || x === 30 ? [60, 45, 40] : [210 + speck(x, y), 185 + speck(x, y), 165 + speck(x, y)]))
    const lines = new Uint8Array(w * h)
    boostLines(skin, w, h, 2, lines)
    let marked = 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < 26 || x > 33) marked += lines[y * w + x]
    expect(marked).toBe(0)
    expect([lines[20 * w + 29], lines[20 * w + 30]]).toEqual([1, 1])
  })
})
