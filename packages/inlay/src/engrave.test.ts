import { describe, expect, it } from 'vitest'
import { bitmapToRgba, dither, engraveGray, halftone } from './engrave'
import { MATERIALS, materialTexture } from './materials'
import { parsePath } from './path'
import { toSvg } from './svg'

/** A left-to-right ramp, white to black, `w` × `h`. */
function ramp(w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = Math.round(255 * (1 - x / (w - 1)))
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
  return { width: w, height: h, data }
}
const flat = (w: number, h: number, v: number, a = 255) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(v).map((c, i) => (i % 4 === 3 ? a : c)) })
const share = (bits: Uint8Array) => bits.reduce((s, b) => s + b, 0) / bits.length

describe('engraveGray', () => {
  it('is darkness: white 0, black 1, transparent 0', () => {
    expect(engraveGray(flat(2, 2, 255))[0]).toBeCloseTo(0)
    expect(engraveGray(flat(2, 2, 0))[0]).toBeCloseTo(1)
    expect(engraveGray(flat(2, 2, 0, 0))[0]).toBeCloseTo(0)
  })
  it('inverts for light-burn materials', () => {
    expect(engraveGray(flat(1, 1, 0), { invert: true })[0]).toBeCloseTo(0)
  })
  it('never burns a transparent background, inverted or not', () => {
    expect(engraveGray(flat(2, 2, 255, 0), { invert: true })[0]).toBe(0)
    expect(engraveGray(flat(2, 2, 0, 0), { invert: true })[0]).toBe(0)
  })
  it('falls back to the defaults for options that are not finite numbers', () => {
    const mid = flat(1, 1, 128)
    expect(engraveGray(mid, { brightness: NaN, contrast: Infinity, gamma: NaN })[0]).toBeCloseTo(engraveGray(mid)[0])
    expect(halftone(ramp(40, 40), { cell: NaN, angle: NaN }).paths[0].d).not.toContain('NaN')
  })
  it('brightness lightens and gamma darkens the midtones', () => {
    const mid = flat(1, 1, 128)
    const base = engraveGray(mid)[0]
    expect(engraveGray(mid, { brightness: 0.2 })[0]).toBeLessThan(base)
    expect(engraveGray(mid, { gamma: 2 })[0]).toBeGreaterThan(base)
  })
})

describe('dither', () => {
  for (const method of ['floyd-steinberg', 'atkinson', 'ordered'] as const) {
    it(`${method}: burns about as much as the image is dark, more toward the dark side`, () => {
      const b = dither(ramp(64, 64), { method })
      expect(b.bits.length).toBe(64 * 64)
      // Atkinson drops a quarter of the error, so it reads a little lighter in the midtones.
      expect(share(b.bits)).toBeGreaterThan(0.4)
      expect(share(b.bits)).toBeLessThan(0.6)
      const col = (x: number) => Array.from({ length: 64 }, (_, y) => b.bits[y * 64 + x]).reduce((s, v) => s + v, 0)
      expect(col(4)).toBeLessThan(col(59))
    })
  }
  it('leaves white unburned and black fully burned', () => {
    expect(share(dither(flat(16, 16, 255)).bits)).toBe(0)
    expect(share(dither(flat(16, 16, 0)).bits)).toBe(1)
  })
  it('is deterministic', () => {
    expect(dither(ramp(32, 32)).bits).toEqual(dither(ramp(32, 32)).bits)
  })
  it('bitmapToRgba paints burned pixels in ink and leaves the rest transparent', () => {
    const px = bitmapToRgba({ width: 2, height: 1, bits: new Uint8Array([1, 0]) }, '#ff0000')
    expect([...px]).toEqual([255, 0, 0, 255, 0, 0, 0, 0])
    expect([...bitmapToRgba({ width: 1, height: 1, bits: new Uint8Array([1]) }, '#fff')]).toEqual([255, 255, 255, 255])
  })
})

describe('halftone', () => {
  it('draws nothing for a white image', () => {
    expect(halftone(flat(40, 40, 255)).paths).toEqual([])
  })
  for (const shape of ['dot', 'square', 'line'] as const) {
    it(`${shape}: one parseable path in ink, inside the image's box`, () => {
      const r = halftone(ramp(80, 60), { shape, cell: 6, ink: '#123456' })
      expect(r.width).toBe(80)
      expect(r.paths).toHaveLength(1)
      expect(r.paths[0].fill).toBe('#123456')
      const subs = parsePath(r.paths[0].d)
      expect(subs.length).toBeGreaterThanOrEqual(shape === 'line' ? 8 : 40)
      // Shapes may overhang the edge by up to one cell.
      for (const s of subs) for (const n of s.nodes) expect(n.x).toBeGreaterThan(-7), expect(n.x).toBeLessThan(87)
      expect(toSvg(r)).toContain('fill="#123456"')
    })
  }
  it('makes dots bigger where the image is darker', () => {
    const r = halftone(ramp(120, 24), { shape: 'dot', cell: 8, angle: 0 })
    const radii = parsePath(r.paths[0].d).map((s) => {
      const xs = s.nodes.map((n) => n.x)
      return { x: (Math.max(...xs) + Math.min(...xs)) / 2, r: (Math.max(...xs) - Math.min(...xs)) / 2 }
    })
    const light = radii.filter((d) => d.x < 40).map((d) => d.r)
    const dark = radii.filter((d) => d.x > 80).map((d) => d.r)
    expect(Math.max(...light)).toBeLessThan(Math.min(...dark))
  })
})

describe('halftone limits', () => {
  it('keeps the grid to about 400,000 cells on a large image', () => {
    const r = halftone(flat(2000, 1500, 0), { cell: 2, shape: 'square', angle: 0 })
    expect(r.paths[0].d.split('M').length - 1).toBeLessThan(420_000)
  })
})

describe('materials', () => {
  it('draws every material, the same for the same seed', () => {
    for (const name of Object.keys(MATERIALS) as (keyof typeof MATERIALS)[]) {
      const a = materialTexture(name, 16, 8, { seed: 3 })
      expect(a.length).toBe(16 * 8 * 4)
      expect(a[3]).toBe(255)
      expect(a).toEqual(materialTexture(name, 16, 8, { seed: 3 }))
    }
  })
  it('marks slate and black acrylic as light-burn', () => {
    expect(MATERIALS.slate.lightBurn).toBe(true)
    expect(MATERIALS['acrylic-black'].lightBurn).toBe(true)
    expect(MATERIALS.birch.lightBurn).toBe(false)
  })
})
