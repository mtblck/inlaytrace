import { describe, expect, it } from 'vitest'
import { shadeLevel } from './shade'
import { trace } from './presets'

/** An image painted by `at(x, y)`, which gives RGB or RGBA. */
function image(w: number, h: number, at: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = at(x, y)
      data.set([c[0]!, c[1]!, c[2]!, c[3] ?? 255], (y * w + x) * 4)
    }
  return { data, width: w, height: h }
}

/** The same noise every run. */
function noise(seed = 7) {
  let s = seed
  return () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 2
}

const flat = image(200, 200, (x, y) => ((x - 100) ** 2 + (y - 100) ** 2 < 60 ** 2 ? [200, 60, 50] : [250, 245, 235]))
const sky = image(200, 200, (x, y) => (x >= 60 && x < 100 && y >= 70 && y < 110 ? [243, 237, 225] : [47 + 0.7 * y, 111 + 0.53 * y, 181 + 0.3 * y]))

describe('shadeLevel', () => {
  it('is zero for flat shapes, with or without noise', () => {
    expect(shadeLevel(flat.data, 200, 200)).toBe(0)
    const rand = noise()
    const noisy = image(200, 200, (x, y) => [0, 1, 2].map((c) => flat.data[(y * 200 + x) * 4 + c]! + 6 * rand()))
    expect(shadeLevel(noisy.data, 200, 200)).toBeLessThan(0.002)
  })

  it('is most of an image that is one gradient, linear or radial, noisy or not', () => {
    expect(shadeLevel(sky.data, 200, 200)).toBeGreaterThan(0.5)
    const ball = image(200, 200, (x, y) => [246 - 0.9 * Math.hypot(x - 80, y - 70), 194 - 0.8 * Math.hypot(x - 80, y - 70), 107])
    expect(shadeLevel(ball.data, 200, 200)).toBeGreaterThan(0.5)
    const rand = noise()
    const noisy = image(200, 200, (x, y) => [0, 1, 2].map((c) => sky.data[(y * 200 + x) * 4 + c]! + 4 * rand()))
    expect(shadeLevel(noisy.data, 200, 200)).toBeGreaterThan(0.3)
  })

  it('counts only the shaded part, and nothing transparent or too small to measure', () => {
    const half = image(200, 200, (x, y) => (x < 100 ? [40 + y, 90 + 0.6 * y, 200] : [240, 240, 240]))
    const level = shadeLevel(half.data, 200, 200)
    expect(level).toBeGreaterThan(0.3)
    expect(level).toBeLessThan(0.5)
    const clear = image(200, 200, (_x, y) => [40 + y, 90, 200, 0])
    expect(shadeLevel(clear.data, 200, 200)).toBe(0)
    expect(shadeLevel(sky.data.slice(0, 20 * 20 * 4), 20, 20)).toBe(0)
  })
})

describe('Logo and Poster draw gradients when the image is shaded', () => {
  const gradients = (r: { paths: { gradient?: unknown }[] }) => r.paths.filter((p) => p.gradient).length

  it('finds the shade unasked, and says so', () => {
    for (const preset of ['logo', 'poster'] as const) {
      const r = trace(sky, { preset })
      expect(gradients(r)).toBeGreaterThan(0)
      expect(r.shaded).toBe(true)
    }
  })

  it('leaves flat art flat, and a shaded image too when told to or given your own palette', () => {
    for (const preset of ['logo', 'poster'] as const) {
      const plain = trace(flat, { preset })
      expect(gradients(plain)).toBe(0)
      expect(plain.shaded).toBeUndefined()
      const off = trace(sky, { preset, gradients: false })
      expect(gradients(off)).toBe(0)
      expect(off.shaded).toBeUndefined()
      expect(gradients(trace(sky, { preset, palette: ['#2f6fb5', '#bcd9f2', '#f3ede1'] }))).toBe(0)
    }
  })

  it('says nothing where gradients were on anyway', () => {
    expect(trace(sky, { preset: 'illustration' }).shaded).toBeUndefined()
    expect(trace(sky, { preset: 'logo', gradients: true }).shaded).toBeUndefined()
    expect(gradients(trace(sky, { preset: 'pixel' }))).toBe(0)
  })
})
