import { describe, expect, it } from 'vitest'
import { MAX_LINE_POINTS, nearestTour, plot, untangle } from './plotter'
import { parsePath } from './path'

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
const flat = (w: number, h: number, v: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(v).map((c, i) => (i % 4 === 3 ? 255 : c)) })
/** How much stroke length falls in the left and right halves. */
function halves(d: string, w: number) {
  let left = 0
  let right = 0
  for (const sub of parsePath(d))
    for (let i = 1; i < sub.nodes.length; i++) {
      const a = sub.nodes[i - 1]!
      const b = sub.nodes[i]!
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if ((a.x + b.x) / 2 < w / 2) left += len
      else right += len
    }
  return { left, right }
}

describe('plot', () => {
  for (const style of ['hatch', 'spiral', 'line'] as const) {
    it(`${style}: one stroked path, with more ink where the photo is darker`, () => {
      const r = plot(ramp(200, 200), { style, spacing: 4 })
      expect(r.paths).toHaveLength(1)
      const p = r.paths[0]!
      expect(p.stroke).toBeGreaterThan(0)
      expect(p.d).not.toContain('NaN')
      const { left, right } = halves(p.d, 200)
      expect(right).toBeGreaterThan(left * 1.5)
    })
    it(`${style}: draws nothing on white`, () => {
      expect(plot(flat(60, 60, 255), { style }).paths).toEqual([])
    })
  }
  it('line: one stroke, never lifted', () => {
    const r = plot(ramp(120, 120), { style: 'line', spacing: 3 })
    expect(parsePath(r.paths[0]!.d)).toHaveLength(1)
  })
  it('hatch: darker tones cross more layers, and one layer is plain rows', () => {
    const one = plot(flat(80, 80, 0), { style: 'hatch', layers: 1, spacing: 4, angle: 0 })
    const four = plot(flat(80, 80, 0), { style: 'hatch', layers: 4, spacing: 4 })
    expect(parsePath(four.paths[0]!.d).length).toBeGreaterThan(parsePath(one.paths[0]!.d).length * 3)
    for (const sub of parsePath(one.paths[0]!.d)) expect(sub.nodes[0]!.y).toBeCloseTo(sub.nodes[sub.nodes.length - 1]!.y, 5)
  })
  it('keeps a large image’s file in bounds', () => {
    const big = flat(1500, 1000, 0)
    const spiral = plot(big, { style: 'spiral', spacing: 1 })
    expect(spiral.paths[0]!.d.length).toBeLessThan(8_000_000)
    const line = plot(big, { style: 'line', spacing: 1 })
    expect(parsePath(line.paths[0]!.d)[0]!.nodes.length).toBeLessThanOrEqual(MAX_LINE_POINTS)
  })
  it('is the same every time', () => {
    const img = ramp(80, 60)
    for (const style of ['hatch', 'spiral', 'line'] as const) expect(plot(img, { style })).toEqual(plot(img, { style }))
  })
})

describe('the one line’s order', () => {
  it('visits every point once, and untangling never makes it longer', () => {
    const pts = Array.from({ length: 500 }, (_, i) => ({ x: ((i * 61) % 101) + 0.5, y: ((i * 29) % 89) + 0.5 }))
    const tour = nearestTour(pts, 4)
    expect(new Set(tour).size).toBe(pts.length)
    const length = (t: number[]) => t.slice(1).reduce((s, j, k) => s + Math.hypot(pts[j]!.x - pts[t[k]!]!.x, pts[j]!.y - pts[t[k]!]!.y), 0)
    const better = untangle(pts, tour, 4)
    expect(new Set(better).size).toBe(pts.length)
    expect(length(better)).toBeLessThanOrEqual(length(tour))
  })
})
