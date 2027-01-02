/** Outline stroke and Offset path on the real paper.js core, loaded as boolean.test.ts does; areas are measured with paper too. */
import { beforeAll, describe, expect, it } from 'vitest'
import type PaperNS from 'paper/dist/paper-core'
import { outlineStrokes, offsetShapes, type OffsetOptions } from './outline'
import { scopeFor } from './mirror'
import { pathBounds } from './transform'
import { nodeCount, parsePath, serializePath } from './pathdata'
import { strokeRings } from './strokeOutline'
import type { Doc, DocPath } from './doc'

let paper: typeof PaperNS
beforeAll(async () => {
  const inert: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'canvas' ? undefined : inert),
    apply: () => inert,
  })
  HTMLCanvasElement.prototype.getContext = (() => inert) as unknown as HTMLCanvasElement['getContext']
  const m = await import('paper/dist/paper-core')
  paper = ((m as unknown as { default?: typeof PaperNS }).default ?? m) as typeof PaperNS
})

const area = (d: string) => Math.abs((new (scopeFor(paper).CompoundPath)({ pathData: d, insert: false }) as unknown as { area: number }).area)
const square = (x: number, y: number, s: number) => `M${x} ${y}L${x + s} ${y}L${x + s} ${y + s}L${x} ${y + s}Z`
const K = 0.5522847498
const circle = (x: number, y: number, r: number) =>
  `M${x + r} ${y}C${x + r} ${y + K * r} ${x + K * r} ${y + r} ${x} ${y + r}C${x - K * r} ${y + r} ${x - r} ${y + K * r} ${x - r} ${y}C${x - r} ${y - K * r} ${x - K * r} ${y - r} ${x} ${y - r}C${x + K * r} ${y - r} ${x + r} ${y - K * r} ${x + r} ${y}Z`
const drawing = (...paths: Partial<DocPath>[]): Doc => ({ width: 200, height: 200, paths: paths.map((p, i) => ({ id: 'abcdef'[i], d: '', fill: '#000000', ...p })) })
const outlined = (d: string, stroke: number) => {
  const r = outlineStrokes(paper, drawing({ d, stroke }), ['a'])
  if ('error' in r) throw new Error(r.error)
  return r.doc.paths[0]
}
const off = (doc: Doc, ids: string[], o: Partial<OffsetOptions>) => {
  const r = offsetShapes(paper, doc, ids, { by: 5, join: 'round', keep: false, together: false, ...o })
  if ('error' in r) throw new Error(r.error)
  return r
}

describe('a line with its own ends, corners and dashes', () => {
  const shape = (p: Partial<DocPath>) => {
    const r = outlineStrokes(paper, drawing({ fill: '#123456', ...p }), ['a'])
    if ('error' in r) throw new Error(r.error)
    return r.doc.paths[0]
  }
  it('becomes exactly the area it’s drawn as', () => {
    const flat = shape({ d: 'M10 50L60 50', stroke: 10, line: { cap: 'butt' } })
    expect(pathBounds(flat.d)).toEqual({ x: 10, y: 45, w: 50, h: 10 })
    expect(flat).not.toHaveProperty('line')
    const sharp = shape({ d: 'M10 10L60 10L60 60', stroke: 10, line: { cap: 'butt', join: 'miter' } })
    expect(pathBounds(sharp.d)).toEqual({ x: 10, y: 5, w: 55, h: 55 })
    expect(area(sharp.d)).toBeCloseTo(1000, 3)
    const bars = shape({ d: 'M0 50L60 50', stroke: 10, line: { cap: 'butt', dash: [2, 1] } })
    expect(parsePath(bars.d)).toHaveLength(2)
    expect(area(bars.d)).toBeCloseTo(400, 3)
  })
  it('moves out from that area', () => {
    const r = off(drawing({ d: 'M50 50L100 50', stroke: 10, line: { cap: 'butt' } }), ['a'], { by: 5, join: 'miter' })
    expect(pathBounds(r.doc.paths[0].d)).toEqual({ x: 45, y: 40, w: 60, h: 20 })
    expect(r.doc.paths[0]).not.toHaveProperty('line')
  })
  it('says so when it has too many dashes', () => {
    const r = outlineStrokes(paper, drawing({ d: 'M0 50L200 50', stroke: 0.02, line: { dash: [1, 1] } }), ['a'])
    expect(r).toEqual({ error: expect.stringContaining('more than 2,000 dashes') })
  })
})

describe('outline stroke', () => {
  it('makes a straight line a bar with round ends', () => {
    const p = outlined('M50 50L150 50', 10)
    expect(p.stroke).toBeUndefined()
    expect(area(p.d)).toBeCloseTo(1000 + Math.PI * 25, 0)
    expect(pathBounds(p.d)).toMatchObject({ x: 45, y: 45 })
  })
  it('rounds the outside of a corner and keeps the inside sharp', () => {
    const p = outlined('M50 150L50 50L150 50', 10)
    // Two bars sharing a quarter disc, and a square inside the corner counted once.
    expect(area(p.d)).toBeCloseTo(2000 - 25 + (Math.PI * 25) / 4 + Math.PI * 25, 0)
    expect(parsePath(p.d)).toHaveLength(1)
  })
  it('makes a closed line a ring, and fills it where it closes on itself', () => {
    const ring = outlined(circle(100, 100, 40), 10)
    expect(parsePath(ring.d)).toHaveLength(2)
    expect(area(ring.d) / (Math.PI * (45 ** 2 - 35 ** 2))).toBeCloseTo(1, 2)
    expect(nodeCount(parsePath(ring.d))).toBeLessThanOrEqual(16)
    const disc = outlined(circle(100, 100, 4), 10)
    expect(area(disc.d) / (Math.PI * 81)).toBeCloseTo(1, 2)
  })
  it('follows a tight S and a line over itself within a whisker', () => {
    for (const d of ['M20 100C60 20 80 180 120 100C140 60 160 60 180 100', 'M20 20L150 150L150 20L20 150', 'M50 50C150 50 150 52 50 52', 'M60 60C70 52 70 68 60 60L150 150C158 158 142 158 150 150', 'M100 100C106 100 106 106 100 106C94 106 94 100 100 100']) {
      const p = outlined(d, 12)
      const s = scopeFor(paper)
      const line = new s.CompoundPath({ pathData: d, insert: false })
      const shape = new s.CompoundPath({ pathData: p.d, insert: false })
      // Against the definition of a round stroke: inside is within half a width of the line.
      let wrong = 0
      for (let x = 2; x < 200; x += 5)
        for (let y = 2; y < 200; y += 5) {
          const at = new s.Point(x, y)
          const dist = (line.getNearestPoint(at) as unknown as { getDistance: (q: unknown) => number }).getDistance(at)
          if (Math.abs(dist - 6) > 0.1 && dist < 6 !== shape.contains(at)) wrong++
        }
      expect(wrong).toBe(0)
    }
  })
  it('keeps a hairline gap inside a very large line', () => {
    const R = 3000
    const gap = 1.5
    const k = K * R
    const d = `M0 ${R}C0 ${R - k} ${R - k} 0 ${R} 0L${R} ${10 + gap}C${R - k + 6} ${10 + gap} ${10 + gap} ${R - k + 6} ${10 + gap} ${R}Z`
    expect(parsePath(outlined(d, 10).d)).toHaveLength(2)
  })
  it('leaves filled shapes, and says so when there is no line', () => {
    expect(outlineStrokes(paper, drawing({ d: square(0, 0, 10) }), ['a'])).toHaveProperty('error')
  })
  it('caps and joins as SVG does', () => {
    const ring = (d: string, o: Parameters<typeof strokeRings>[2]) => pathBounds(serializePath(strokeRings(parsePath(d), 10, o)))!
    expect(ring('M50 50L150 50', { cap: 'butt' })).toEqual({ x: 50, y: 45, w: 100, h: 10 })
    expect(ring('M50 50L150 50', { cap: 'square' })).toEqual({ x: 45, y: 45, w: 110, h: 10 })
    expect(ring('M50 150L50 50L150 50', { cap: 'butt', join: 'miter' })).toEqual({ x: 45, y: 45, w: 105, h: 105 })
  })
})

describe('offset path', () => {
  const one = drawing({ d: square(50, 50, 40), name: 'Eye' })
  it('grows with round or sharp corners, and shrinks keeping them', () => {
    expect(area(off(one, ['a'], {}).doc.paths[0].d)).toBeCloseTo(1600 + 4 * 40 * 5 + Math.PI * 25, 0)
    expect(area(off(one, ['a'], { join: 'miter' }).doc.paths[0].d)).toBeCloseTo(2500, 1)
    expect(off(one, ['a'], { join: 'miter' }).doc.paths[0].d.match(/[LMC]/g)).toHaveLength(4)
    expect(area(off(one, ['a'], { by: -5 }).doc.paths[0].d)).toBeCloseTo(900, 1)
  })
  it('offsets a filled shape left open as if it were closed', () => {
    const open = drawing({ d: 'M50 50L90 50L90 90L50 90' })
    expect(area(off(open, ['a'], { join: 'miter' }).doc.paths[0].d)).toBeCloseTo(2500, 1)
  })
  it('shrinks the area a shape fills, where its line crosses itself', () => {
    const plus = drawing({ d: 'M50 80L150 80L150 120L50 120ZM80 50L120 50L120 150L80 150Z' })
    const p = off(plus, ['a'], { by: -5 }).doc.paths[0]
    expect(parsePath(p.d)).toHaveLength(1)
    expect(area(p.d)).toBeCloseTo(4500, 1)
  })
  it('shrinks overlapping shapes as one, in the front one’s color and place', () => {
    const two = drawing({ d: square(50, 50, 40), fill: '#ff0000' }, { d: square(70, 50, 40), fill: '#00ff00' }, { d: square(0, 0, 5) })
    const r = off(two, ['a', 'b'], { by: -5, together: true })
    expect(r.doc.paths.map((p) => p.id)).toEqual(['b', 'c'])
    expect(r.doc.paths[0].fill).toBe('#00ff00')
    expect(area(r.doc.paths[0].d)).toBeCloseTo(50 * 30, 1)
  })
  it('runs no point out of a corner inside another shape', () => {
    const two = drawing({ d: square(50, 50, 100) }, { d: 'M100 98L149 100L100 102Z' })
    const r = off(two, ['a', 'b'], { by: 10, together: true, join: 'miter', keep: true })
    expect(pathBounds(r.doc.paths[0].d)).toEqual({ x: 40, y: 40, w: 120, h: 120 })
  })
  it('says so when there is no area to grow', () => {
    const r = offsetShapes(paper, drawing({ d: 'M10 10L90 10' }), ['a'], { by: 5, join: 'round', keep: false, together: false })
    expect('error' in r && r.error).toMatch(/no area/)
  })
  it('leaves a shape too small to shrink that far', () => {
    const r = off(drawing({ d: square(0, 0, 40) }, { d: square(60, 0, 6) }), ['a', 'b'], { by: -5 })
    expect(r.doc.paths.map((p) => Math.round(area(p.d)))).toEqual([900, 36])
    expect(r.selected).toEqual(['a', 'b'])
  })
  it('keeps a shape’s gradient, but not one a line only remembers', () => {
    const gradient = { type: 'linear', x1: 0, y1: 0, x2: 10, y2: 0, stops: [] } as unknown as DocPath['gradient']
    const r = off(drawing({ d: square(0, 0, 40), gradient }, { d: 'M10 60L60 60', stroke: 4, gradient }), ['a', 'b'], {})
    expect(r.doc.paths.map((p) => !!p.gradient)).toEqual([true, false])
  })
  it('closes a small hole, and shrinks a shape away only with a reason', () => {
    const holed = drawing({ d: `${square(50, 50, 40)}M68 68L68 72L72 72L72 68Z` })
    expect(parsePath(off(holed, ['a'], {}).doc.paths[0].d)).toHaveLength(1)
    expect(offsetShapes(paper, one, ['a'], { by: -30, join: 'round', keep: false, together: false })).toHaveProperty('error')
    expect(offsetShapes(paper, one, ['a'], { by: 150, join: 'round', keep: false, together: false })).toHaveProperty('error')
  })
  it('keeps the original, the offset selected behind it or, going in, in front', () => {
    const out = off(one, ['a'], { keep: true })
    expect(out.doc.paths[1].id).toBe('a')
    expect(out.selected).toEqual([out.doc.paths[0].id])
    expect(out.doc.paths[0].name).toBeUndefined()
    expect(off(one, ['a'], { keep: true, by: -5 }).doc.paths[0].id).toBe('a')
  })
  it('goes once round several shapes and lines, or round each', () => {
    const many = drawing({ d: square(10, 10, 20), fill: '#ff0000' }, { d: square(32, 10, 20) }, { d: 'M10 60L60 60', stroke: 4 })
    const all = off(many, ['a', 'b', 'c'], { keep: true, together: true })
    expect(all.doc.paths).toHaveLength(4)
    expect(all.doc.paths[0].fill).toBe('#ff0000')
    expect(parsePath(all.doc.paths[0].d)).toHaveLength(2)
    expect(off(many, ['a', 'b', 'c'], { keep: true }).doc.paths).toHaveLength(6)
    expect(pathBounds(off(many, ['c'], {}).doc.paths[2].d)).toMatchObject({ x: 3, y: 53, w: 64, h: 14 })
  })
})
