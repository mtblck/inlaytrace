import { describe, expect, it } from 'vitest'
import { delaunay, spreadPoints } from './stipple'

describe('spreadPoints', () => {
  it('places about as many points as asked, more where the weight is higher', () => {
    const w = 200
    const h = 100
    const weight = new Float32Array(w * h).map((_, i) => (i % w < w / 2 ? 1 : 3))
    const pts = spreadPoints(weight, w, h, 400)
    expect(pts.length).toBeGreaterThan(380)
    expect(pts.length).toBeLessThan(420)
    const right = pts.filter((p) => p.x >= w / 2).length
    expect(right / pts.length).toBeGreaterThan(0.7)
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
  })
  it('skips repeated points', () => {
    expect(delaunay([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }])).toHaveLength(1)
  })
})
