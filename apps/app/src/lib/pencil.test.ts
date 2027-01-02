import { describe, expect, it } from 'vitest'
import type { Doc, DocPath } from './doc'
import { nearestOnPath } from './nodeops'
import { parsePath, type Pt } from './pathdata'
import { drawn, evenly, redrawn } from './pencil'

const arc = (cx: number, cy: number, r: number, from: number, to: number, n = 60): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => ((from + ((to - from) * i) / n) * Math.PI) / 180).map((a) => ({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }))
/** A hand's tremble, the same each run. */
const shaky = (pts: Pt[], by: number) => pts.map((p, i) => (i && i < pts.length - 1 ? { x: p.x + by * Math.sin(i * 2.1), y: p.y + by * Math.cos(i * 1.7) } : p))
const nodes = (d: string) => parsePath(d).reduce((n, s) => n + s.nodes.length, 0)
const doc = (...paths: DocPath[]): Doc => ({ width: 200, height: 200, paths })
const SQUARE = 'M50 50L150 50L150 150L50 150Z'
const go = (d: Doc, track: Pt[], options = {}) => redrawn(d, d.paths.slice(0, 1), track, 1, 3, 6, options)

describe('a new pencil path', () => {
  it('is a few curves near where the hand went', () => {
    const track = shaky(arc(100, 100, 60, 0, 180), 1)
    const r = drawn(track, 1, 3)!
    expect(r.open).toBe(true)
    expect(nodes(r.d)).toBeLessThan(6)
    expect(Math.max(...arc(100, 100, 60, 0, 180).map((p) => nearestOnPath(parsePath(r.d), p)!.dist))).toBeLessThan(3)
    expect(parsePath(r.d)[0].nodes[0]).toMatchObject({ x: 160, y: 100 })
  })
  it('comes out the same shape whatever the drawing’s size', () => {
    const track = shaky(arc(100, 100, 60, 0, 180), 1)
    const small = drawn(track.map((p) => ({ x: p.x / 50, y: p.y / 50 })), 1 / 50, 3)!
    expect(nodes(small.d)).toBe(nodes(drawn(track, 1, 3)!.d))
  })
  it('keeps a sharp corner, and smooths more at a higher setting', () => {
    const zig = [{ x: 0, y: 0 }, { x: 60, y: 80 }, { x: 120, y: 0 }]
    expect(Math.min(...parsePath(drawn(zig, 1, 2)!.d)[0].nodes.map((n) => Math.hypot(n.x - 60, n.y - 80)))).toBeLessThan(2)
    const wobbly = shaky(Array.from({ length: 41 }, (_, i) => ({ x: i * 5, y: 12 * Math.sin(i / 1.5) })), 1.5)
    expect(nodes(drawn(wobbly, 1, 5)!.d)).toBeLessThan(nodes(drawn(wobbly, 1, 1)!.d))
  })
  it('closes when its ends nearly meet, and is nothing for a click', () => {
    expect(drawn(arc(100, 100, 60, 0, 352), 1, 3)).toMatchObject({ open: false })
    expect(drawn([{ x: 5, y: 5 }, { x: 6, y: 5 }], 1, 3)).toBeNull()
  })
  it('spaces a quick hand’s points evenly', () => {
    expect(evenly([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }], 1)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }, { x: 3, y: 2 }])
  })
})

describe('over a selected path', () => {
  const bump = [{ x: 80, y: 51 }, { x: 90, y: 30 }, { x: 110, y: 30 }, { x: 120, y: 49 }]
  const filled = doc({ id: 'f', d: SQUARE, fill: '#cc3300' }, { id: 'n', d: 'M50 0L150 0L150 50L50 50Z', fill: '#0033cc' })

  it('redraws the stretch between its ends, whichever way it’s drawn', () => {
    for (const track of [bump, [...bump].reverse()]) {
      const r = go(filled, track)!
      const [s] = parsePath(r.doc.paths[0].d)
      expect(s.closed).toBe(true)
      expect(Math.min(...s.nodes.map((n) => n.y))).toBeLessThan(36)
      // The corners are all still there.
      for (const c of parsePath(SQUARE)[0].nodes) expect(s.nodes.some((n) => n.x === c.x && n.y === c.y)).toBe(true)
      expect(r.doc.paths[1]).toBe(filled.paths[1])
    }
  })
  it('redraws a shared edge in both shapes, but not in a locked one', () => {
    const r = go(filled, bump, { share: true })!
    const [a, b] = r.doc.paths.map((p) => parsePath(p.d)[0].nodes)
    const top = a.filter((n) => n.y < 50).map((n) => `${n.x},${n.y}`)
    expect(top.length).toBeGreaterThan(0)
    for (const k of top) expect(b.map((n) => `${n.x},${n.y}`)).toContain(k)
    expect(go(filled, bump, { share: true, frozen: new Set(['n']) })!.doc.paths[1]).toBe(filled.paths[1])
  })
  const line = doc({ id: 'l', d: 'M20 100L100 100', fill: '#111111', stroke: 2 })
  it('carries a line on from either end', () => {
    for (const [x, to] of [[101, 180], [19, 5]]) {
      const [s] = parsePath(go(line, [{ x, y: 101 }, { x: (x + to) / 2, y: 120 }, { x: to, y: 140 }])!.doc.paths[0].d)
      expect(s.closed).toBe(false)
      expect(s.nodes.map((n) => n.x).sort((a, b) => a - b)).toEqual(expect.arrayContaining([20, 100, to]))
    }
  })
  it('closes a line drawn from one end to the other', () => {
    const [s] = parsePath(go(line, [{ x: 100, y: 100 }, { x: 60, y: 160 }, { x: 20, y: 100 }])!.doc.paths[0].d)
    expect(s.closed).toBe(true)
  })
  it('finds a line’s end from a little way along it, with no hook left there', () => {
    const [on] = parsePath(go(line, [{ x: 96, y: 101 }, { x: 99, y: 101 }, { x: 103, y: 102 }, { x: 140, y: 120 }, { x: 180, y: 140 }])!.doc.paths[0].d)
    expect([on.closed, on.nodes[0].x, on.nodes.some((n) => n.x === 100), on.nodes.some((n) => n.x > 85 && n.x < 100)]).toEqual([false, 20, true, false])
    for (const [a, b] of [[100, 23], [97, 20], [97, 23]]) {
      const [s] = parsePath(go(line, [{ x: a, y: 100 }, { x: 60, y: 160 }, { x: b, y: 100 }])!.doc.paths[0].d)
      expect([s.closed, s.nodes.some((n) => n.x === 20 && n.y === 100), s.nodes.some((n) => n.x === 100 && n.y === 100)]).toEqual([true, true, true])
    }
  })
  it('redraws the whole outline when it goes all the way round, short of the start or past it, either way', () => {
    const inside = doc({ id: 'f', d: SQUARE, fill: '#cc3300' }, { id: 'n', d: `M0 0L200 0L200 200L0 200ZM50 50L50 150L150 150L150 50Z`, fill: '#0033cc' })
    const edge = (n: number) => [{ x: 50 + n, y: 48 }, { x: 150 - n, y: 48 }]
    const corners = [{ x: 152, y: 48 }, { x: 152, y: 152 }, { x: 48, y: 152 }, { x: 48, y: 48 }]
    for (const stop of [60, 66, 74, 80]) {
      const round = [{ x: 70, y: 48 }, ...edge(25), ...corners, { x: stop, y: 48 }]
      for (const track of [round, [...round].reverse()]) {
        const r = go(inside, track, { share: true })!
        const [s, ...more] = parsePath(r.doc.paths[0].d)
        const xs = s.nodes.flatMap((n) => [n.x, n.y])
        expect([more.length, s.closed, s.nodes.length < 9]).toEqual([0, true, true])
        expect([Math.min(...xs), Math.max(...xs)].map((v) => Math.round(v / 4))).toEqual([12, 38])
        // Going round the same way as before, a shape in a hole stays one.
        const area = s.nodes.reduce((n, p, i) => n + s.nodes.at(i - 1)!.x * p.y - p.x * s.nodes.at(i - 1)!.y, 0) / 2
        expect(area).toBeGreaterThan(10000)
        expect(parsePath(r.doc.paths[1].d)[1].nodes.length).toBe(s.nodes.length)
      }
    }
  })
  it('swaps the long way round when that’s what was traced', () => {
    for (const track of [arc(100, 100, 62, 0, 330), arc(100, 100, 62, 330, 0)]) {
      const circle = doc({ id: 'c', d: 'M160 100C160 133 133 160 100 160C67 160 40 133 40 100C40 67 67 40 100 40C133 40 160 67 160 100Z', fill: '#111111' })
      const [s] = parsePath(go(circle, track)!.doc.paths[0].d)
      const area = s.nodes.reduce((n, p, i) => n + s.nodes.at(i - 1)!.x * p.y - p.x * s.nodes.at(i - 1)!.y, 0) / 2
      expect(area).toBeGreaterThan(5000)
    }
  })
  it('leaves the path alone when the track starts away from it, or only crosses it', () => {
    expect(go(filled, [{ x: 10, y: 10 }, { x: 40, y: 40 }])).toBeNull()
    expect(go(filled, [{ x: 100, y: 50 }, { x: 100, y: 100 }])).toBeNull()
    expect(go(line, [{ x: 60, y: 100 }, { x: 60, y: 160 }])).toBeNull()
  })
})
