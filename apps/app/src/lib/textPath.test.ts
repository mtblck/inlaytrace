import { readFileSync } from 'node:fs'
import paper from 'paper/dist/paper-core'
import { describe, expect, it, vi } from 'vitest'
import type { ShownPath } from './doc'
import { parsePath, type Pt } from './pathdata'
import { handleOf, pathSpot as spotOn, slid, startOf } from './textPath'
import { loadFont, renderText } from './textRender'
import { checkText, fingerprint, TEXT_DEFAULT, textOf, type TextAlong, type TextInfo } from './textShape'
import { pathBounds, rotateAbout, transformShape } from './transform'

vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync('apps/app/public/models/fonts/' + url.slice(url.lastIndexOf('/') + 1))))
const pathSpot = (shapes: ShownPath[], p: Pt, reach: number) => spotOn(shapes, p, reach, { width: 200, height: 200 })
const P = paper as unknown as Parameters<typeof renderText>[0]

/** A circle of radius 50 round 100,100, clockwise from its left. */
const K = 27.614
const RING = `M50 100C50 ${100 - K} ${100 - K} 50 100 50C${100 + K} 50 150 ${100 - K} 150 100C150 ${100 + K} ${100 + K} 150 100 150C${100 - K} 150 50 ${100 + K} 50 100Z`
/** The same, the other way round. */
const BACK = `M50 100C50 ${100 + K} ${100 - K} 150 100 150C${100 + K} 150 150 ${100 + K} 150 100C150 ${100 - K} ${100 + K} 50 100 50C${100 - K} 50 50 ${100 - K} 50 100Z`
const LINE = 'M0 100L200 100'
const shape = (d: string, over: Partial<ShownPath> = {}): ShownPath => ({ id: 'a', d, fill: '#000000', ...over })
const along = (over: Partial<TextAlong> = {}): TextAlong => ({ d: LINE, start: 0, off: 0, flip: false, ...over })
const draft = (t: Partial<TextInfo> = {}) => ({ ...TEXT_DEFAULT, size: 10, words: 'HHH', at: [1, 0, 0, 1, 0, 0] as TextInfo['at'], along: along(), ...t })
const set = async (t: Partial<TextInfo> = {}) => renderText(P, await loadFont(TEXT_DEFAULT.font), draft(t))
const middles = (d: string): Pt[] =>
  parsePath(d).map(({ nodes }) => {
    const [xs, ys] = [nodes.map((n) => n.x), nodes.map((n) => n.y)]
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
  })
const out = (p: Pt) => Math.hypot(p.x - 100, p.y - 100)

describe('where words can start', () => {
  it('is the nearest line or edge within reach', () => {
    const shapes = [shape(RING), shape('M0 200L200 200', { id: 'b', stroke: 20 })]
    expect(pathSpot(shapes, { x: 100, y: 48 }, 5)).toMatchObject({ id: 'a', at: { x: expect.closeTo(100, 3) }, closed: true, half: 0, along: { start: 0.25, flip: false } })
    // Anywhere on a thick line is on it.
    expect(pathSpot(shapes, { x: 50, y: 191 }, 0.5)).toMatchObject({ id: 'b', at: { x: expect.closeTo(50, 3), y: expect.closeTo(200, 3) }, closed: false, half: 10, along: { start: 0.25 } })
    expect(pathSpot(shapes, { x: 100, y: 100 }, 5)).toBeNull()
  })
  it('is outside a shape whichever way it was drawn, and upright on a line', () => {
    for (const d of [RING, BACK]) expect(pathSpot([shape(d)], { x: 100, y: 50 }, 5)!.up.y).toBeCloseTo(-1, 3)
    for (const d of [LINE, 'M200 100L0 100']) expect(pathSpot([shape(d, { stroke: 1 })], { x: 50, y: 100 }, 5)!.up.y).toBeCloseTo(-1, 3)
  })
  it('is inside a background, whose outside is off the drawing', () => {
    expect(pathSpot([shape('M0 0L200 0L200 200L0 200Z')], { x: 50, y: 1 }, 5)!.up.y).toBeCloseTo(1, 3)
  })
  it('takes one outline of a shape, and never a letter', async () => {
    const hole = 'M90 90L110 90L110 110L90 110Z'
    expect(parsePath(pathSpot([shape(RING + hole)], { x: 100, y: 90 }, 3)!.along.d)).toHaveLength(1)
    const { d } = await set()
    const text = shape(d, { text: { ...draft(), of: fingerprint(d) } })
    const on = parsePath(d)[0].nodes[0]
    expect(pathSpot([text], on, 3)).toBeNull()
    // A click on a letter picks its text, whatever line is under it.
    const ink = middles(d)[0]
    const line = shape(`M0 ${ink.y}L200 ${ink.y}`, { id: 'b', stroke: 1 })
    expect(pathSpot([line], ink, 3)).not.toBeNull()
    expect(pathSpot([line, text], ink, 3)).toBeNull()
  })
  it('isn’t an edge that another shape hides', () => {
    expect(pathSpot([shape(RING), shape('M0 0L200 0L200 200L0 200Z', { id: 'b' })], { x: 100, y: 50 }, 5)).toBeNull()
  })
})

describe('words along a line', () => {
  it('are drawn as they’d be with no line, on a straight one', async () => {
    const there = await set({ along: along({ start: 0.1 }) })
    const plain = await set({ along: undefined, at: [1, 0, 0, 1, 20, 100] })
    const [a, b] = [pathBounds(there.d)!, pathBounds(plain.d)!]
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(a[k]).toBeCloseTo(b[k], 1)
  })
  it('stand on a circle, each letter turned to it, as far out all round', async () => {
    const { d, left } = await set({ words: 'HHHHHHHHHH', along: along({ d: RING, off: 2 }) })
    expect(left).toBeUndefined()
    const ms = middles(d)
    expect(ms).toHaveLength(10)
    // Half a capital's height (0.7 of the size) past the 2 they stand off.
    for (const m of ms) expect(out(m)).toBeCloseTo(50 + 2 + 3.5, 0)
    // Clockwise, from the left.
    expect(ms[0].y).toBeLessThan(100)
    expect(ms[0].x).toBeLessThan(60)
  })
  it('go inside, running the other way, when flipped', async () => {
    const ms = middles((await set({ along: along({ d: RING, flip: true }) })).d)
    for (const m of ms) expect(out(m)).toBeCloseTo(50 - 3.5, 0)
    expect(ms[0].y).toBeGreaterThan(100)
  })
  it('start from the same place when flipped', async () => {
    const b = pathBounds((await set({ along: along({ start: 0.25, flip: true }) })).d)!
    // From 50, back the way they came, under the line.
    expect(b.x + b.w).toBeCloseTo(50, -1)
    expect(b.x + b.w).toBeLessThanOrEqual(50)
    expect(b.y).toBeCloseTo(100, 1)
  })
  it('center on the place they start from', async () => {
    const b = pathBounds((await set({ align: 'center', along: along({ d: RING, start: 0.25 }) })).d)!
    expect(b.x + b.w / 2).toBeCloseTo(100, 0)
  })
  it('leave out what has no room round a shape, and say how much; past a line’s end they run straight on', async () => {
    const r = await set({ words: 'H'.repeat(50), along: along({ d: RING }) })
    const n = middles(r.d).length
    expect(n).toBeLessThan(50)
    expect(r.left).toBe(50 - n)
    // What's left still centers.
    const mid = pathBounds((await set({ words: 'H'.repeat(50), align: 'center', along: along({ d: RING, start: 0.25 }) })).d)!
    const ends = middles((await set({ words: 'H'.repeat(50), align: 'center', along: along({ d: RING, start: 0.25 }) })).d)
    expect(mid.x + mid.w / 2).toBeCloseTo(100, 0)
    expect((ends[0].x + ends.at(-1)!.x) / 2).toBeCloseTo(100, 0)
    // The cut is at the first that has no room, though a narrower one after it would fit.
    const tight = 'M0 0L3 0Z'
    expect(await set({ words: 'T.', spacing: -20, along: along({ d: tight }) })).toMatchObject({ d: '', left: 2 })
    const on = await set({ along: along({ start: 1 }) })
    expect(on.left).toBeUndefined()
    const b = pathBounds(on.d)!
    expect(b.x).toBeGreaterThan(199)
    expect(b.y + b.h).toBeCloseTo(100, 1)
  })
  it('put a second line of words under the first', async () => {
    const ms = middles((await set({ words: 'H\nH', leading: 2, along: along() })).d)
    expect(Math.abs(ms[0].y - ms[1].y)).toBeCloseTo(20, 1)
  })
  it('keep their shape at a sharp corner', async () => {
    const { d } = await set({ along: along({ d: 'M0 100L50 100L50 200', start: 0.28 }) })
    for (const s of parsePath(d)) {
      const b = Math.hypot(...(['x', 'y'] as const).map((k) => Math.max(...s.nodes.map((n) => n[k])) - Math.min(...s.nodes.map((n) => n[k]))) as [number, number])
      expect(b).toBeLessThan(13)
    }
  })
  it('draw nothing on a line of no length', async () => {
    expect((await set({ along: along({ d: 'M5 5L5 5' }) })).d).toBe('')
  })
})

describe('sliding', () => {
  const t = { ...draft({ along: along({ d: RING, start: 0.25 }) }) }
  const size = { width: 200, height: 200 }
  it('follows the pointer along the line, and goes over to the other side past the reach', () => {
    expect(startOf(t)).toMatchObject({ p: { x: expect.closeTo(100, 1), y: expect.closeTo(50, 1) }, up: { y: expect.closeTo(-1, 2) }, run: { x: expect.closeTo(1, 2) } })
    // Held inside the circle, and taken out past it.
    expect(slid(t, { x: 155, y: 100 }, -1, 10)).toMatchObject({ along: { start: expect.closeTo(0.5, 2), flip: false }, side: -1 })
    const over = slid(t, { x: 165, y: 100 }, -1, 10)!
    expect(over).toMatchObject({ along: { start: expect.closeTo(0.5, 2), flip: true }, side: 1 })
    // And stays there until it's pulled back as far.
    expect(slid({ ...t, along: over.along }, { x: 145, y: 100 }, over.side, 10)).toMatchObject({ along: { flip: true }, side: 1 })
    expect(slid({ ...t, along: over.along }, { x: 135, y: 100 }, over.side, 10)).toMatchObject({ along: { flip: false }, side: -1 })
  })
  it('has a handle whose nearest place on the line is where the words start, however tight the bend', () => {
    for (const r of [8, 15, 20, 30, 50, 90])
      for (const flip of [false, true]) {
        const k = r * 0.55228
        const d = `M${100 - r} 100C${100 - r} ${100 - k} ${100 - k} ${100 - r} 100 ${100 - r}C${100 + k} ${100 - r} ${100 + r} ${100 - k} ${100 + r} 100C${100 + r} ${100 + k} ${100 + k} ${100 + r} 100 ${100 + r}C${100 - k} ${100 + r} ${100 - r} ${100 + k} ${100 - r} 100Z`
        const text = { ...t, along: along({ d, start: 0.3, flip }) }
        const h = handleOf(text, 36, size)!
        expect(slid(text, h.at, h.side, 12)).toMatchObject({ along: { start: expect.closeTo(0.3, 2), flip }, side: h.side })
      }
  })
  it('has its handle on the drawing, over the letters if need be', () => {
    const edge = (y: number, flip = false) => handleOf({ ...t, along: along({ d: `M0 ${y}L200 ${y}`, start: 0.5, flip }) }, 36, size)!
    expect(edge(100)).toMatchObject({ at: { x: expect.closeTo(100, 2), y: expect.closeTo(136, 5) }, side: -1 })
    // Nearer the line where there's no room for more, and above it at the very edge.
    expect(edge(180).at.y).toBeLessThanOrEqual(200)
    expect(edge(180).side).toBe(-1)
    expect(edge(200)).toMatchObject({ at: { y: expect.closeTo(164, 5) }, side: 1 })
    expect(edge(0, true)).toMatchObject({ at: { y: expect.closeTo(36, 5) }, side: -1 })
  })
  it('works on a text that’s been turned, scaled or mirrored', async () => {
    const { d } = await set({ along: t.along })
    const text = { ...t, of: fingerprint(d) }
    const turned = textOf(transformShape({ d, text }, rotateAbout({ x: 100, y: 100 }, 90)))!
    expect(startOf(turned)).toMatchObject({ p: { x: expect.closeTo(150, 1), y: expect.closeTo(100, 1) }, up: { x: expect.closeTo(1, 2) } })
    expect(slid(turned, { x: 100, y: 148 }, -1, 10)).toMatchObject({ along: { start: expect.closeTo(0.5, 2), flip: false } })
    const mirrored = textOf(transformShape({ d, text }, { a: -1, b: 0, c: 0, d: 1, e: 200, f: 0 }))!
    expect(startOf(mirrored)).toMatchObject({ p: { x: expect.closeTo(100, 1), y: expect.closeTo(50, 1) }, up: { y: expect.closeTo(-1, 2) } })
    const h = handleOf(mirrored, 20, size)!
    expect(h.at.y).toBeCloseTo(70, 0)
    expect(slid(mirrored, h.at, h.side, 10)).toMatchObject({ along: { start: expect.closeTo(0.25, 2), flip: false } })
  })
})

it('keeps its line in a saved session, and is a plain shape when that isn’t right', async () => {
  const text = { ...draft({ along: along({ d: RING, flip: true }) }), of: 'x' }
  expect(checkText(JSON.parse(JSON.stringify(text)))).toEqual(text)
  for (const bad of [{ d: '<svg>' }, { start: 2 }, { off: null }, { flip: 'yes' }]) expect(checkText({ ...text, along: { ...text.along, ...bad } })).toBeUndefined()
})
