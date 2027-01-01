import { describe, expect, it } from 'vitest'
import { lineUp, linesAt, partsOf, targetsNear } from './smartGuides'

const page = { width: 200, height: 100 }
const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h })

describe('smart guides', () => {
  const still = [box(50, 10, 40, 20)]
  const at = (b: ReturnType<typeof box>, tol = 3) => lineUp(partsOf(b), targetsNear(b, still, page), tol)
  it('brings edges level with edges, each way on its own', () => {
    // Left edge 2 short of the shape's left; nothing near top, middle or bottom.
    expect(at(box(48, 63, 11, 11))).toEqual({ dx: 2, dy: null })
    // Right edge a touch past the shape's left, top 1 under its bottom.
    expect(at(box(41, 31, 10, 30))).toEqual({ dx: -1, dy: -1 })
  })
  it('brings centers level with centers, not with edges', () => {
    expect(at(box(64, 60, 14, 14)).dx).toBe(-1)
    // The middle, at 51, is near the shape's left edge, which a middle doesn't meet.
    expect(at(box(39, 60, 24, 14)).dx).toBeNull()
  })
  it('takes the nearest of several', () => {
    // Left edge 2 past the shape's, right edge 3 short of its right, center half short of its center.
    expect(at(box(52, 60, 35, 14)).dx).toBe(0.5)
  })
  it('lines up with the drawing and with ruler guides', () => {
    const b = box(88, 82, 20, 17)
    expect(lineUp(partsOf(b), targetsNear(b, [], page), 3)).toEqual({ dx: 2, dy: 1 })
    const c = box(120, 40, 20, 13)
    const t = targetsNear(c, [], page, [{ id: 1, axis: 'x', at: 131 }])
    expect(lineUp(partsOf(c), t, 3).dx).toBe(1)
  })
  it('draws a line over both the shape and what it meets', () => {
    const b = box(50, 60, 10, 12)
    expect(linesAt(b, partsOf(b), targetsNear(b, still, page))).toEqual([{ axis: 'x', at: 50, from: 10, to: 72 }])
  })
  it('counts only the 12 nearest shapes of many', () => {
    const many = Array.from({ length: 13 }, (_, i) => box(300 + i * 10, 300, 1, 1))
    const b = box(300, 340, 1, 1)
    const t = targetsNear(b, many, page)
    expect(t.x.some((q) => q.at === 410)).toBe(true)
    expect(t.x.some((q) => q.at === 420)).toBe(false)
  })
  it('brings a node level with its neighbors', () => {
    const q = { x: 31, y: 70 }
    const t = targetsNear({ ...q, w: 0, h: 0 }, [], page, [], [{ x: 30, y: 5 }])
    const parts = { x: [{ at: q.x, kind: 'any' as const }], y: [{ at: q.y, kind: 'any' as const }] }
    expect(lineUp(parts, t, 3)).toEqual({ dx: -1, dy: null })
  })
})
