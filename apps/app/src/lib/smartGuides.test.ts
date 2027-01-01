import { describe, expect, it } from 'vitest'
import { lineUp, linesAt, neighborsOf, partsOf, stillBoxes, targetsNear } from './smartGuides'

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

describe('what a drag can line up with', () => {
  const sq = (id: string, x: number, group?: string) => ({ id, d: `M${x} 0L${x + 10} 0L${x + 10} 10L${x} 10Z`, ...(group ? { group } : {}) })
  it('takes a group as one, and a layer as what is in it', () => {
    const doc = { paths: [sq('a', 0), sq('b', 20, 'g1'), sq('c', 40, 'g1'), sq('d', 60, 'g2')], groups: { g2: { layer: true as const } } }
    expect(stillBoxes(doc, new Set(['a']))).toEqual([box(20, 0, 30, 10), box(60, 0, 10, 10)])
  })
  it('beside a shape picked out of a group, takes the others in it one by one, and groups inside it as one', () => {
    const doc = { paths: [sq('a', 0, 'g1'), sq('b', 20, 'g1'), sq('c', 40, 'g2'), sq('d', 60, 'g2')], groups: { g2: { parent: 'g1' } } }
    expect(stillBoxes(doc, new Set(['a']))).toEqual([box(20, 0, 10, 10), box(40, 0, 30, 10)])
  })
  it('puts a shape close by ahead of backgrounds all around', () => {
    const behind = Array.from({ length: 13 }, (_, i) => box(-50 - i, -50 - i, 500, 500))
    const t = targetsNear(box(100, 100, 10, 10), [...behind, box(97, 120, 5, 5)], page)
    expect(t.x.some((q) => q.at === 97)).toBe(true)
  })
  it('gives a node its neighbors on the outline, not those moving with it', () => {
    const nodes = [0, 1, 2].map((x) => ({ x, y: 0, in: null, out: null }))
    const no = () => false
    expect(neighborsOf({ closed: true, nodes }, 0, no)).toEqual([nodes[2], nodes[1]])
    expect(neighborsOf({ closed: false, nodes }, 0, no)).toEqual([nodes[1]])
    expect(neighborsOf({ closed: true, nodes }, 0, (i) => i === 1)).toEqual([nodes[2]])
    expect(neighborsOf(undefined, 0, no)).toEqual([])
  })
  it('passes over what the caller rules out for the next nearest', () => {
    const b = box(48.5, 60, 11, 11)
    const t = targetsNear(b, [box(49, 0, 30, 5), box(49.6, 0, 30, 5)], page)
    expect(lineUp(partsOf(b), t, 3).dx).toBe(0.5)
    expect(lineUp(partsOf(b), t, 3, (_, by) => by > 1).dx).toBeCloseTo(1.1)
  })
})
