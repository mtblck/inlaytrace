import { describe, expect, it } from 'vitest'
import type { Doc, DocPath } from './doc'
import { fillHas, nodeHit } from './pathNodes'
import { parsePath, type Pt } from './pathdata'
import { scissorCut, type CutMark } from './scissors'

const doc = (...paths: DocPath[]): Doc => ({ width: 100, height: 100, paths })
const line = (d: string): DocPath => ({ id: 'l', d, fill: '#111111', stroke: 2 })
const fill = (d: string, id = 'f'): DocPath => ({ id, d, fill: '#cc3300', name: 'Box' })
const SQUARE = 'M0 0L40 0L40 40L0 40Z'

/** A click at `p`, as the tool makes it: on whatever outline is within 2 units. */
function click(d: Doc, p: Pt, mark: CutMark | null = null, options = {}) {
  const hit = nodeHit(d.paths, p, 2, 'cut')
  return hit ? scissorCut(d, hit, mark, options) : { error: 'nothing there' }
}
const done = (r: ReturnType<typeof click>) => {
  if (!('doc' in r)) throw new Error(JSON.stringify(r))
  return r.doc
}
/** Two clicks on a filled shape. */
function twice(d: Doc, a: Pt, b: Pt, options = {}) {
  const first = click(d, a, null, options)
  if (!('mark' in first)) throw new Error(JSON.stringify(first))
  return click(d, b, first.mark, options)
}

describe('scissors on a line', () => {
  it('cuts between two nodes, into two lines that meet there', () => {
    const out = done(click(doc(line('M0 10L80 10')), { x: 30, y: 11 }))
    expect(out.paths.map((p) => p.d)).toEqual(['M0 10L30 10', 'M30 10L80 10'])
    expect(out.paths.every((p) => p.stroke === 2)).toBe(true)
  })
  it('cuts a curve without moving it', () => {
    const out = done(click(doc(line('M0 0C0 40 60 40 60 0')), { x: 30, y: 30 }))
    const [a, b] = out.paths.map((p) => parsePath(p.d)[0].nodes)
    expect(a.at(-1)).toMatchObject({ x: b[0].x, y: b[0].y })
    expect(a.at(-1)!.y).toBeCloseTo(30, 1)
    expect([a.at(-1)!.out, b[0].in]).toEqual([null, null])
  })
  it('opens a closed line at the first cut and parts it at the second', () => {
    const open = click(doc(line(SQUARE)), { x: 20, y: 0 })
    expect('note' in open && open.note).toMatch(/open/)
    expect(done(open).paths).toHaveLength(1)
    expect(done(click(done(open), { x: 20, y: 40 })).paths).toHaveLength(2)
  })
  it('has nothing to cut at a loose end', () => {
    expect(click(doc(line('M0 10L80 10')), { x: 0, y: 10 })).toEqual({ error: 'nothing there' })
  })
})

describe('scissors on a filled shape', () => {
  it('marks the first cut, and parts the shape straight across at the second', () => {
    const d = doc(fill(SQUARE))
    expect('mark' in click(d, { x: 20, y: 0 })).toBe(true)
    const out = done(twice(d, { x: 20, y: 0 }, { x: 20, y: 40 }))
    expect(out.paths.map((p) => p.d)).toEqual(['M20 0L40 0L40 40L20 40Z', 'M20 40L0 40L0 0L20 0Z'])
    expect(out.paths.map((p) => [p.fill, p.name])).toEqual([['#cc3300', 'Box'], ['#cc3300', undefined]])
  })
  it('cuts at nodes, too', () => {
    expect(done(twice(doc(fill(SQUARE)), { x: 0, y: 0 }, { x: 40, y: 40 })).paths.map((p) => p.d)).toEqual(['M0 0L40 0L40 40Z', 'M40 40L0 40L0 0Z'])
  })
  it('keeps each hole with the piece round it', () => {
    const out = done(twice(doc(fill(`${SQUARE}M25 15L25 25L35 25L35 15Z`)), { x: 20, y: 0 }, { x: 20, y: 40 }))
    expect(out.paths.map((p) => parsePath(p.d).length)).toEqual([2, 1])
  })
  it('won’t cut through a hole, along an edge, or outside the shape', () => {
    const holed = doc(fill(`${SQUARE}M15 15L15 25L25 25L25 15Z`))
    expect('error' in twice(holed, { x: 20, y: 0 }, { x: 20, y: 40 })).toBe(true)
    expect('error' in twice(doc(fill(SQUARE)), { x: 10, y: 0 }, { x: 30, y: 0 })).toBe(true)
    const notched = doc(fill('M0 0L40 0L40 40L30 40L30 10L10 10L10 40L0 40Z'))
    expect('error' in twice(notched, { x: 5, y: 40 }, { x: 35, y: 40 })).toBe(true)
  })
  it('cuts on from a straight edge: an arm off an L, a stem off a T', () => {
    const areas = (d: string, a: Pt, b: Pt) => done(twice(doc(fill(d)), a, b)).paths.map((p) => p.d)
    expect(areas('M0 0L60 0L60 30L30 30L30 60L0 60Z', { x: 30, y: 30 }, { x: 0, y: 30 })).toEqual(['M30 30L30 60L0 60L0 30Z', 'M0 30L0 0L60 0L60 30L30 30Z'])
    expect(areas('M0 0L90 0L90 30L60 30L60 80L30 80L30 30L0 30Z', { x: 30, y: 30 }, { x: 60, y: 30 })).toHaveLength(2)
  })
  it('cut on a hole’s outline, takes away what juts into it, and the hole grows', () => {
    const d = `M0 0L100 0L100 100L0 100ZM20 20L20 80L80 80L80 60L40 60L40 40L80 40L80 20Z`
    const out = done(twice(doc(fill(d)), { x: 80, y: 40 }, { x: 80, y: 60 }))
    const inside = (p: Pt) => out.paths.map((s) => fillHas(s, p))
    expect([inside({ x: 60, y: 50 }), inside({ x: 30, y: 50 }), inside({ x: 90, y: 50 })]).toEqual([[false, true], [false, false], [true, false]])
  })
  it('starts over on another shape or another outline of the same one', () => {
    const two = doc(fill(SQUARE), fill('M60 0L90 0L90 40L60 40Z', 'g'))
    const next = twice(two, { x: 20, y: 0 }, { x: 75, y: 0 })
    expect('mark' in next && next.mark.id).toBe('g')
    const hole = twice(doc(fill(`${SQUARE}M15 15L15 25L25 25L25 15Z`)), { x: 20, y: 0 }, { x: 20, y: 15 })
    expect('mark' in hole && hole.mark.at).toMatchObject({ x: 20, y: 15 })
  })
  it('puts the new nodes on a shared edge in the neighbor, unless it’s locked', () => {
    const side = doc(fill(SQUARE), fill('M40 0L80 0L80 40L40 40Z', 'n'))
    const nodes = (d: Doc) => parsePath(d.paths.find((p) => p.id === 'n')!.d)[0].nodes.length
    const cut = (options: object) => nodes(done(twice({ ...side, paths: [...side.paths].reverse() }, { x: 40, y: 20 }, { x: 0, y: 20 }, options)))
    expect(cut({ share: true })).toBe(5)
    expect(cut({ share: false })).toBe(4)
    expect(cut({ share: true, frozen: new Set(['n']) })).toBe(4)
  })
})
