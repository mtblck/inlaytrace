import { beforeAll, describe, expect, it } from 'vitest'
import type PaperNS from 'paper/dist/paper-core'
import type { DocPath, ShownPath } from './doc'
import { outlineVaried } from './outline'
import { loadPaper } from './paper'
import { parsePath, serializePath } from './pathdata'
import { flatten, winding } from './polyline'
import { fingerprint } from './textShape'
import { transformShape } from './transform'
import { checkVaried, variedOf, type Varied } from './width'
import { lineOf, variedRings, widthDrag, widthSpot } from './widthLine'

let paper: typeof PaperNS
beforeAll(async () => void (paper = await loadPaper()))

const line = (d: string, stroke = 4, more: Partial<DocPath> = {}): DocPath => ({ id: 'l', d, fill: '#111111', stroke, ...more })
const varied = (d: string, points: Varied['points'], stroke = 4, style?: Varied['style']): Varied => ({ line: d, stroke, points, of: '', ...(style ? { style } : {}) })
const inside = (d: string) => {
  const rings = parsePath(d).map((s) => flatten(s, 24))
  return (x: number, y: number) => winding(rings, { x, y }) !== 0
}
const nodes = (d: string) => parsePath(d).reduce((n, s) => n + s.nodes.length, 0)

describe('a line of varying width', () => {
  it('is as wide as its points say, the line’s own width at its ends, and smooth between', () => {
    const d = outlineVaried(paper, varied('M10 50L110 50', [{ sub: 0, at: 0.5, l: 12, r: 6 }]))!
    const has = inside(d)
    // Left of travel to the right is up.
    expect([has(60, 38.3), has(60, 37.7), has(60, 55.7), has(60, 56.3)]).toEqual([true, false, true, false])
    expect([has(10.5, 48.3), has(10.5, 46.5), has(109.5, 51.7), has(8.3, 50), has(7.7, 50)]).toEqual([true, false, true, true, false])
    // Never wider than its widest, and growing all the way there.
    const top = [20, 35, 50, 60].map((x) => Array.from({ length: 200 }, (_, i) => 50 - i / 10).findLast((y) => has(x, y))!)
    expect(top).toEqual([...top].sort((a, b) => b - a))
    expect(nodes(d)).toBeLessThan(16)
  })
  it('matches the plain stroke when every width is the same', () => {
    const d = outlineVaried(paper, varied('M10 50C40 10 80 90 110 50', [{ sub: 0, at: 0.4, l: 5, r: 5 }], 10))!
    const has = inside(d)
    const [s] = parsePath('M10 50C40 10 80 90 110 50')
    const mid = flatten(s, 64)
    for (let i = 2; i < mid.length - 2; i += 5) {
      const t = { x: mid[i + 1].x - mid[i - 1].x, y: mid[i + 1].y - mid[i - 1].y }
      const k = Math.hypot(t.x, t.y)
      for (const side of [1, -1]) {
        const at = (w: number) => has(mid[i].x + (side * w * t.y) / k, mid[i].y - (side * w * t.x) / k)
        expect([at(4.9), at(5.1)]).toEqual([true, false])
      }
    }
  })
  it('tapers to a point, and keeps its corners and flat ends', () => {
    const point = inside(outlineVaried(paper, varied('M10 50L110 50', [{ sub: 0, at: 0, l: 8, r: 8 }, { sub: 0, at: 1, l: 0, r: 0 }]))!)
    expect([point(105, 50), point(111, 50), point(109, 52)]).toEqual([true, false, false])
    const corner = inside(outlineVaried(paper, varied('M10 50L60 50L60 100', [{ sub: 0, at: 0.5, l: 8, r: 8 }], 4, { join: 'miter', cap: 'butt' }))!)
    expect([corner(67.5, 42.5), corner(69, 41), corner(9, 50)]).toEqual([true, false, false])
  })
  it('goes round a closed line, its hole kept, and a tight bend leaves no pinholes', () => {
    const ring = 'M150 100C150 127.6 127.6 150 100 150C72.4 150 50 127.6 50 100C50 72.4 72.4 50 100 50C127.6 50 150 72.4 150 100Z'
    const d = outlineVaried(paper, varied(ring, [{ sub: 0, at: 0.5, l: 20, r: 20 }]))!
    const has = inside(d)
    expect([parsePath(d).length, has(100, 100), has(31, 100), has(69, 100), has(75, 100), has(150, 100), has(146, 100)]).toEqual([2, false, true, true, false, true, false])
    expect(parsePath(outlineVaried(paper, varied('M20 80C20 20 40 20 40 80', [{ sub: 0, at: 0.5, l: 22, r: 22 }]))!).length).toBe(1)
  })
  it('leaves no bite out of a bend tighter than the line is wide', () => {
    const v = varied('M140.8 101.7C125.2 136.5 116.2 41.9 168.8 141.2', [{ sub: 0, at: 0.3, l: 4, r: 35 }], 6)
    const d = outlineVaried(paper, v)!
    const has = inside(d)
    const [{ covers }] = variedRings(v)
    expect(parsePath(d).length).toBe(1)
    expect(flatten(parsePath(v.line)[0], 99).filter((p) => !has(p.x, p.y))).toEqual([])
    const grid = Array.from({ length: 1600 }, (_, i) => ({ x: 90 + (i % 40) * 2.1, y: 60 + Math.floor(i / 40) * 2.1 }))
    // A place right on the edge can fall either side of it.
    expect(grid.filter((p) => covers(p) && !has(p.x, p.y)).length).toBeLessThan(3)
  })
  it('keeps a hole that’s left where the line is wide, and a part that’s only a dot', () => {
    const square = outlineVaried(paper, varied('M20 20H80V80H20Z', [{ sub: 0, at: 0.125, l: 30, r: 30 }]))!
    expect([parsePath(square).length, inside(square)(40, 60), inside(square)(50, 45)]).toEqual([2, false, true])
    const dots = inside(outlineVaried(paper, varied('M10 10L10 10M30 10L100 10', [{ sub: 1, at: 0.5, l: 9, r: 9 }], 6))!)
    expect([dots(10, 12), dots(65, 18)]).toEqual([true, true])
  })
  it('previews a long line in time with the hand, near what it will be', () => {
    const v = varied(`M0 50${Array.from({ length: 120 }, (_, i) => `C${i * 30 + 10} 48 ${i * 30 + 20} 52 ${i * 30 + 30} 50`).join('')}`, [{ sub: 0, at: 0.5, l: 20, r: 5 }])
    const sketch = variedRings(v, 0, 0.3)
    // Straight steps, with no curve to fit.
    expect(sketch[0].rings[0].nodes.every((n) => !n.in && !n.out)).toBe(true)
    const [rough, exact] = [sketch, variedRings(v)].map((x) => inside(serializePath(x.flatMap((y) => y.rings))))
    for (const [x, y] of [[1800, 31], [1800, 28], [1800, 54], [1800, 57], [900, 50], [900, 70]]) expect([x, y, rough(x, y)]).toEqual([x, y, exact(x, y)])
  })
  it('follows its shape when that’s moved, scaled and flipped, and is a plain shape once its outline changes', () => {
    const v = varied('M10 50L110 50', [{ sub: 0, at: 0.25, l: 12, r: 6 }])
    const d = outlineVaried(paper, v)!
    const shape: DocPath = { id: 'v', d, fill: '#111111', varied: { ...v, of: fingerprint(d) } }
    const flipped = { ...shape, ...transformShape(shape, { a: 2, b: 0, c: 0, d: -2, e: 5, f: 300 }) }
    expect(variedOf(flipped)).toMatchObject({ line: 'M25 200L225 200', stroke: 8, points: [{ l: 12, r: 24 }] })
    // Drawn again from there, it's the same shape.
    const [was, now] = [inside(flipped.d), inside(outlineVaried(paper, flipped.varied!)!)]
    for (const [x, y] of [[75, 176.5], [75, 175], [75, 211], [75, 223], [75, 225], [200, 203]]) expect([x, y, now(x, y)]).toEqual([x, y, was(x, y)])
    expect(variedOf({ ...shape, d: 'M0 0L9 9L0 9Z' })).toBeNull()
  })
  it('is checked when it comes back from storage', () => {
    const v = { ...varied('M10 50L110 50', [{ sub: 0, at: 0.5, l: 12, r: 6 }]), of: 'x' }
    expect(checkVaried(JSON.parse(JSON.stringify(v)))).toEqual(v)
    for (const bad of [null, { ...v, line: '<svg>' }, { ...v, stroke: 0 }, { ...v, points: [] }, { ...v, points: [{ sub: 0, at: 2, l: 1, r: 1 }] }, { ...v, points: [{ sub: 0, at: 0.5, l: -1, r: 1 }] }]) expect(checkVaried(bad)).toBeUndefined()
  })
})

describe('the Width tool', () => {
  const at = (x: number, y: number) => ({ x, y })
  const flat = line('M10 50L110 50') as ShownPath
  it('finds the line under the pointer, and not a filled shape', () => {
    expect(widthSpot([flat], at(60, 55), 6)).toMatchObject({ id: 'l', at: 0.5, l: 2, r: 2, index: null })
    expect(widthSpot([flat], at(60, 60), 6)).toBeNull()
    expect(widthSpot([{ id: 'f', d: 'M0 0L100 0L100 100Z', fill: '#111111' }], at(50, 0), 6)).toBeNull()
    expect(widthSpot([flat, { ...flat, d: 'M60 0L60 100', id: 'm' }], at(60, 50), 6)!.id).toBe('m')
  })
  it('finds the place by a doubled node', () => {
    for (const d of ['M10 50L60 50L60 50L60 90', 'M10 50L60 50L60 50L110 50']) expect(widthSpot([line(d) as ShownPath], at(60, 49), 6)!.p.x).toBeCloseTo(60)
    expect(widthSpot([line('M10 50L60 50L60 50') as ShownPath], at(61, 50), 6)!.p.x).toBeCloseTo(60)
  })
  it('widens by how far it’s dragged out, on one side with Alt, and narrows no further than nothing', () => {
    const spot = widthSpot([flat], at(60, 48), 6)!
    expect(widthDrag(spot, at(60, 48), at(61, 38), 6, false).v.points).toEqual([{ sub: 0, at: 0.5, l: 12, r: 12 }])
    expect(widthDrag(spot, at(60, 48), at(60, 38), 6, true).v.points).toEqual([{ sub: 0, at: 0.5, l: 12, r: 2 }])
    expect(widthDrag(spot, at(60, 48), at(60, 70), 6, false).v.points).toEqual([{ sub: 0, at: 0.5, l: 0, r: 0 }])
    // From the line's middle, either way is out.
    const mid = widthSpot([flat], at(60, 50), 6)!
    for (const y of [40, 60]) expect(widthDrag(mid, at(60, 50), at(60, y), 6, false).v.points[0]).toMatchObject({ l: 12, r: 12 })
  })
  it('takes a point there by its middle to slide it, or a copy with Alt, and by its side to change it', () => {
    const v = varied('M10 50L110 50', [{ sub: 0, at: 0.5, l: 12, r: 6 }])
    const d = outlineVaried(paper, v)!
    const shape: ShownPath = { id: 'v', d, fill: '#111111', varied: { ...v, of: fingerprint(d) } }
    const spot = widthSpot([shape], at(62, 50), 6)!
    expect(spot).toMatchObject({ index: 0, l: 12, r: 6 })
    expect(widthDrag(spot, at(61, 50), at(85, 52), 6, false)).toMatchObject({ index: 0, v: { points: [{ at: 0.75, l: 12, r: 6 }] } })
    expect(widthDrag(spot, at(61, 50), at(85, 52), 6, true)).toMatchObject({ index: 1, v: { points: [{ at: 0.5 }, { at: 0.75, l: 12, r: 6 }] } })
    expect(widthDrag(widthSpot([shape], at(60, 56), 6)!, at(60, 56), at(60, 60), 6, false)).toMatchObject({ index: 0, v: { points: [{ at: 0.5, l: 16, r: 10 }] } })
  })
  it('keeps the line’s ends and corners, and leaves its dashes behind', () => {
    expect(lineOf(line('M0 0L9 0', 4, { line: { cap: 'butt', dash: [2, 2] } }))).toEqual({ line: 'M0 0L9 0', stroke: 4, style: { cap: 'butt' }, points: [], of: '' })
  })
})
