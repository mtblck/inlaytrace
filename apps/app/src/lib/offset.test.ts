import { describe, expect, it } from 'vitest'
import { growShape } from './offset'
import { parsePath } from './pathdata'

const xs = (subs: ReturnType<typeof growShape>, i = 0) => subs[i].nodes.map((n) => n.x)
const ys = (subs: ReturnType<typeof growShape>, i = 0) => subs[i].nodes.map((n) => n.y)

describe('growing a shape', () => {
  it('moves a square’s sides out, its corners to where they meet, whichever way it runs', () => {
    for (const d of ['M0 0L10 0L10 10L0 10Z', 'M0 0L0 10L10 10L10 0Z']) {
      const [ring] = growShape(parsePath(d), 1)
      expect(ring.nodes).toHaveLength(4)
      expect(Math.min(...xs([ring]))).toBeCloseTo(-1)
      expect(Math.max(...xs([ring]))).toBeCloseTo(11)
      expect(Math.min(...ys([ring]))).toBeCloseTo(-1)
      expect(Math.max(...ys([ring]))).toBeCloseTo(11)
    }
  })

  it('shrinks a hole as the outside grows', () => {
    // A frame: the hole runs the other way, as nonzero fill needs.
    const out = growShape(parsePath('M0 0L20 0L20 20L0 20ZM5 5L5 15L15 15L15 5Z'), 1)
    expect(Math.min(...xs(out, 0))).toBeCloseTo(-1)
    expect(Math.min(...xs(out, 1))).toBeCloseTo(6)
    expect(Math.max(...xs(out, 1))).toBeCloseTo(14)
  })

  it('keeps a curve a curve, its radius grown', () => {
    const k = 0.5523 * 10
    const circle = `M10 0C${10 + k} 0 20 ${10 - k} 20 10C20 ${10 + k} ${10 + k} 20 10 20C${10 - k} 20 0 ${10 + k} 0 10C0 ${10 - k} ${10 - k} 0 10 0Z`
    const [ring] = growShape(parsePath(circle), 2)
    expect(ring.nodes).toHaveLength(4)
    expect(ring.nodes.every((n) => n.in && n.out)).toBe(true)
    for (const n of ring.nodes) expect(Math.hypot(n.x - 10, n.y - 10)).toBeCloseTo(12)
  })

  it('keeps a sharp notch’s meeting point, with no loop, where the outline closes in', () => {
    const [ring] = growShape(parsePath('M0 0L100 0L100 100L50 4L0 100Z'), 1)
    // One node at the notch (the two sharp outer corners are bevelled), moved down into the gap as the piece grows.
    const notch = ring.nodes.filter((n) => Math.abs(n.x - 50) < 1)
    expect(notch).toHaveLength(1)
    expect(notch[0].y).toBeGreaterThan(4)
  })

  it('bevels a spike instead of running its point far out', () => {
    const [ring] = growShape(parsePath('M0 0L100 4L0 8Z'), 1)
    expect(ring.nodes.length).toBe(4)
    expect(Math.max(...xs([ring]))).toBeLessThan(102)
  })
})
