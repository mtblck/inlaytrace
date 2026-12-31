import { describe, expect, it } from 'vitest'
import { delaunay, spreadPoints } from './stipple'

describe('spreadPoints', () => {
  it('places about as many points as asked, more where the weight is higher', () => {
    const w = 200
    const h = 100
    const weight = new Float32Array(w * h).map((_, i) => (i % w < w / 2 ? 1 : 3))
    const pts = spreadPoints(weight, w, h, 400)
    expect(pts.length).toBeGreaterThan(370)
    expect(pts.length).toBeLessThan(430)
    const right = pts.filter((p) => p.x >= w / 2).length
    expect(right / pts.length).toBeGreaterThan(0.7)
  })
  it('still places them when they are sparse, where diffusion alone would leak them all off the edges', () => {
    for (const [w, h, n] of [[500, 500, 81], [2048, 1365, 100], [600, 450, 200]]) {
      const got = spreadPoints(new Float32Array(w * h).fill(1), w, h, n).length
      expect(got).toBeGreaterThan(n * 0.85)
      expect(got).toBeLessThan(n * 1.15)
    }
  })
  it('gives none for no weight', () => {
    expect(spreadPoints(new Float32Array(16), 4, 4, 10)).toEqual([])
  })
  it('is the same every time', () => {
    const weight = new Float32Array(64 * 64).map((_, i) => (i * 7919) % 13)
    expect(spreadPoints(weight, 64, 64, 200)).toEqual(spreadPoints(weight, 64, 64, 200))
  })
})

describe('delaunay', () => {
  it('splits a square into two triangles and a grid into 2(n-1)² triangles', () => {
    expect(delaunay([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1.1 }, { x: 0, y: 1 }])).toHaveLength(2)
    const grid = []
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) grid.push({ x: x + y * 0.001, y: y + x * 0.0013 })
    expect(delaunay(grid)).toHaveLength(2 * 5 * 5)
  })
  it('covers the points’ hull exactly: the areas add up, and no point lies in a triangle’s circle', () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }]
    for (let i = 0; i < 300; i++) pts.push({ x: ((i * 37) % 97) + 1.5, y: ((i * 53) % 77) + 1.25 + (i % 5) * 0.1 })
    const tris = delaunay(pts)
    let area = 0
    for (const [a, b, c] of tris) {
      const A = pts[a]!
      const B = pts[b]!
      const C = pts[c]!
      const cross = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x)
      // Counter-clockwise on screen, y down.
      expect(cross).toBeLessThan(0)
      area -= cross / 2
    }
    expect(area).toBeCloseTo(100 * 80, 3)
    for (const [a, b, c] of tris) {
      const [A, B, C] = [pts[a]!, pts[b]!, pts[c]!]
      const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y))
      const ux = ((A.x ** 2 + A.y ** 2) * (B.y - C.y) + (B.x ** 2 + B.y ** 2) * (C.y - A.y) + (C.x ** 2 + C.y ** 2) * (A.y - B.y)) / d
      const uy = ((A.x ** 2 + A.y ** 2) * (C.x - B.x) + (B.x ** 2 + B.y ** 2) * (A.x - C.x) + (C.x ** 2 + C.y ** 2) * (B.x - A.x)) / d
      const r2 = (A.x - ux) ** 2 + (A.y - uy) ** 2
      for (const p of pts) expect((p.x - ux) ** 2 + (p.y - uy) ** 2).toBeGreaterThan(r2 * (1 - 1e-6))
    }
  })
  it('skips repeated points', () => {
    expect(delaunay([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }])).toHaveLength(1)
  })
})
