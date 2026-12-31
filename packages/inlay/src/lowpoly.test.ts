import { describe, expect, it } from 'vitest'
import { trace } from './presets'
import { presets } from './presets'
import { parsePath } from './path'

/** Two halves, red and blue, with a soft vertical ramp in the red. */
function halves(w: number, h: number, alpha = (_x: number) => 255) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set(x < w / 2 ? [200 + Math.round((y / h) * 55), 30, 30, alpha(x)] : [30, 40, 210, alpha(x)], (y * w + x) * 4)
  return { width: w, height: h, data }
}
const count = (d: string) => d.split('M').length - 1

describe('lowpoly preset', () => {
  it('is a preset with its own defaults', () => {
    expect(presets.lowpoly).toMatchObject({ kind: 'lowpoly', triangles: 2000, colors: 32 })
  })
  it('draws about as many triangles as asked, each a closed three-point path, in the image’s colors', () => {
    const r = trace(halves(120, 80), { preset: 'lowpoly', triangles: 400, colors: 4 })
    const total = r.paths.reduce((n, p) => n + count(p.d), 0)
    expect(total).toBeGreaterThan(340)
    expect(total).toBeLessThan(460)
    for (const p of r.paths) for (const sub of parsePath(p.d)) expect(sub.nodes.length).toBe(3)
    expect(r.paths.length).toBeLessThanOrEqual(4)
    expect(r.paths.some((p) => p.fill.startsWith('#') && parseInt(p.fill.slice(5), 16) > 150)).toBe(true)
  })
  it('keeps close to the count asked across the slider, on a large image too', () => {
    let last = 0
    for (const n of [200, 300, 400, 1000, 4000]) {
      const r = trace(halves(1200, 800), { preset: 'lowpoly', triangles: n, colors: 4 })
      const got = r.paths.reduce((s, p) => s + count(p.d), 0)
      expect(got, String(n)).toBeGreaterThan(n * 0.8)
      expect(got, String(n)).toBeLessThan(n * 1.2)
      expect(got).toBeGreaterThan(last)
      last = got
    }
  })
  it('fills with your own palette when given one', () => {
    const r = trace(halves(60, 40), { preset: 'lowpoly', triangles: 200, palette: ['#ff0000', '#0000ff'] })
    expect(new Set(r.paths.map((p) => p.fill))).toEqual(new Set(['#ff0000', '#0000ff']))
  })
  it('in grays when asked', () => {
    const r = trace(halves(60, 40), { preset: 'lowpoly', triangles: 200, colors: 4, grayscale: true })
    for (const p of r.paths) expect(p.fill.slice(1, 3)).toBe(p.fill.slice(3, 5))
  })
  it('leaves a transparent background unfilled', () => {
    const r = trace(halves(80, 40, (x) => (x < 40 ? 255 : 0)), { preset: 'lowpoly', triangles: 300 })
    for (const p of r.paths) for (const sub of parsePath(p.d)) for (const n of sub.nodes) expect(n.x).toBeLessThanOrEqual(46)
  })
  it('is the same every time, and checks its count', () => {
    const img = halves(50, 50)
    expect(trace(img, { preset: 'lowpoly', triangles: 300 })).toEqual(trace(img, { preset: 'lowpoly', triangles: 300 }))
    expect(() => trace(img, { preset: 'lowpoly', triangles: 0 })).toThrow(/triangles/)
  })
})
