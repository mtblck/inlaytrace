import { describe, expect, it } from 'vitest'
import type { Doc, DocPath } from './doc'
import { nearestOnPath, sample } from './nodeops'
import { parsePath, type Pt } from './pathdata'
import { smoothed as smooth } from './smooth'

const doc = (...paths: DocPath[]): Doc => ({ width: 300, height: 200, paths })
/** A polyline that wobbles `by` above and below y = 50, from x = 20 to 220. */
const wobble = Array.from({ length: 41 }, (_, i) => ({ x: 20 + i * 5, y: 50 + (i && i < 40 ? 3 * (i % 2 ? 1 : -1) : 0) }))
const L = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('')
const line = (from: number, to: number, y = 50) => Array.from({ length: 30 }, (_, i) => ({ x: from + ((to - from) * i) / 29, y }))
const nodesOf = (d: Doc, id = 'a') => parsePath(d.paths.find((p) => p.id === id)!.d).flatMap((s) => s.nodes)
const smoothed = (...how: Parameters<typeof smooth>): Doc | null => {
  const next = smooth(...how)
  expect(next).not.toBe('held')
  return next as Doc | null
}
const offBy = (d: Doc, id: string, x0: number, x1: number, y = 50) => Math.max(...line(x0, x1, y).map((p) => nearestOnPath(parsePath(d.paths.find((q) => q.id === id)!.d), p)!.dist))

describe('Smooth', () => {
  const wobbly = doc({ id: 'a', fill: '#000', stroke: 2, d: L(wobble) })

  it('evens out the stretch the hand went along, and leaves the rest as it was', () => {
    const next = smoothed(wobbly, 'a', line(70, 170, 53), 1, 3, 12)!
    expect(offBy(next, 'a', 90, 150)).toBeLessThan(0.8)
    expect(nodesOf(next).filter((n) => n.x < 65 || n.x > 175)).toEqual(nodesOf(wobbly).filter((n) => n.x < 65 || n.x > 175))
    expect(nodesOf(next).length).toBeLessThan(nodesOf(wobbly).length - 12)
  })

  it('evens out more at a higher strength', () => {
    const bumpy = doc({ id: 'a', fill: '#000', stroke: 2, d: L(Array.from({ length: 201 }, (_, i) => ({ x: 20 + i, y: 50 + 4 * Math.sin(i / 6) }))) })
    const off = [1, 3, 5].map((s) => offBy(smoothed(bumpy, 'a', line(20, 220), 1, s, 12) ?? bumpy, 'a', 70, 170))
    expect(off[1]).toBeLessThan(off[0])
    expect(off[2]).toBeLessThan(1.6)
  })

  it('keeps a round shape round and its size', () => {
    const circle = Array.from({ length: 90 }, (_, i) => ({ x: 100 + 50 * Math.cos((i * Math.PI) / 45) + (i % 2), y: 100 + 50 * Math.sin((i * Math.PI) / 45) }))
    const next = smoothed(doc({ id: 'a', fill: '#000', d: `${L(circle)}Z` }), 'a', [...circle, ...circle.slice(0, 12)], 1, 3, 12)!
    const radii = nodesOf(next).map((n) => Math.hypot(n.x - 100.5, n.y - 100))
    expect([Math.min(...radii) > 48.5, Math.max(...radii) < 51.5, nodesOf(next).length < 20]).toEqual([true, true, true])
  })

  it('runs on into the rest without a kink', () => {
    const curve = doc({ id: 'a', fill: '#000', stroke: 2, d: 'M20 100C80 20 160 20 220 100C240 130 260 130 280 100' })
    const next = smoothed(curve, 'a', [{ x: 100, y: 45 }, { x: 150, y: 42 }, { x: 200, y: 75 }, { x: 222, y: 103 }], 1, 5, 14)
    for (const n of next ? nodesOf(next).slice(1, -1) : []) {
      if (!n.in || !n.out) continue
      const turn = Math.atan2(n.out.y - n.y, n.out.x - n.x) - Math.atan2(n.y - n.in.y, n.x - n.in.x)
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.12)
    }
  })

  it('changes the neighbor along a shared edge too, and holds where three shapes meet', () => {
    const up = [...wobble].reverse()
    const mid = wobble[20]
    const tiled = doc(
      { id: 'a', fill: '#f00', d: `M20 0L220 0${L(up).replace('M', 'L')}Z` },
      { id: 'b', fill: '#0f0', d: `${L(wobble.slice(0, 21))}L${mid.x} 100L20 100Z` },
      { id: 'c', fill: '#00f', d: `${L(wobble.slice(20))}L220 100L${mid.x} 100Z` },
    )
    const next = smoothed(tiled, 'a', line(40, 200), 1, 3, 12, { share: true })!
    const has = (id: string) => new Set(nodesOf(next, id).map((n) => `${n.x},${n.y}`))
    const [b, c] = [has('b'), has('c')]
    for (const n of nodesOf(next).filter((n) => n.y > 20)) expect(b.has(`${n.x},${n.y}`) || c.has(`${n.x},${n.y}`)).toBe(true)
    expect(b.has(`${mid.x},${mid.y}`) && c.has(`${mid.x},${mid.y}`)).toBe(true)
    expect(nodesOf(next, 'b').length).toBeLessThan(20)
    // Locked, the neighbor keeps its edge and so does this shape along it.
    const held = smoothed(tiled, 'a', line(40, 200), 1, 3, 12, { share: true, frozen: new Set(['b']) })!
    expect(held.paths[1].d).toBe(tiled.paths[1].d)
    const kept = new Set(nodesOf(held).map((n) => `${n.x},${n.y}`))
    expect(wobble.slice(0, 21).every((n) => kept.has(`${n.x},${n.y}`))).toBe(true)
  })

  it('does nothing away from the outline, or where it’s smooth', () => {
    expect(smoothed(wobbly, 'a', line(70, 170, 120), 1, 3, 12)).toBeNull()
    expect(smoothed(doc({ id: 'a', fill: '#000', stroke: 2, d: 'M20 50L220 50' }), 'a', line(50, 150), 1, 3, 12)).toBeNull()
  })

  // ---- Round a closed outline, and where it comes back on itself ----
  const ring = (r: number, turns = 1, from = 0, n = 200) => Array.from({ length: n }, (_, i) => ({ x: 100 + r * Math.cos(from + (i / (n - 1)) * turns * 2 * Math.PI), y: 100 + r * Math.sin(from + (i / (n - 1)) * turns * 2 * Math.PI) }))
  /** A circle of radius `r` with `by` of wobble, from 24 points. */
  const circle = (r: number, by = 0) => `${L(Array.from({ length: 24 }, (_, i) => ({ x: 100 + (r + by * (i % 2)) * Math.cos((i * Math.PI) / 12), y: 100 + (r + by * (i % 2)) * Math.sin((i * Math.PI) / 12) })))}Z`
  const area = (d: Doc, id = 'a') =>
    parsePath(d.paths.find((p) => p.id === id)!.d).reduce((all, s) => {
      const pts = sample(s)
      return all + pts.reduce((n, p, i) => n + pts[(i || pts.length) - 1].x * p.y - p.x * pts[(i || pts.length) - 1].y, 0) / 2
    }, 0)

  it('goes round a closed outline either way, past the start, from anywhere on it, however small', () => {
    for (const r of [3, 10, 50])
      for (const turns of [-1.3, -1, 1, 1.3])
        for (const from of [0, 0.4, 3]) {
          const d = doc({ id: 'a', fill: '#000', d: circle(r, r / 25) })
          const next = smoothed(d, 'a', ring(r, turns, from), 1, 3, 12) ?? d
          expect(Math.abs(area(next) / area(d) - 1)).toBeLessThan(r === 3 ? 0.2 : 0.08)
        }
  })

  it('keeps a small shape’s size at every strength, once round', () => {
    for (const r of [10, 15, 20, 30, 50])
      for (const strength of [1, 3, 5]) {
        const d = doc({ id: 'a', fill: '#000', d: circle(r, 1) })
        expect(Math.abs(area(smoothed(d, 'a', ring(r), 1, strength, 10) ?? d) / area(d) - 1)).toBeLessThan(0.06)
      }
  })

  it('smooths a shape that fills a hole with the hole, gap-free', () => {
    const hole = [...parsePath(circle(40, 3))[0].nodes].reverse()
    const d = doc({ id: 'b', fill: '#0f0', d: `M0 0L200 0L200 200L0 200Z${L(hole)}Z` }, { id: 'a', fill: '#f00', d: circle(40, 3) })
    const next = smoothed(d, 'a', ring(41), 1, 3, 12, { share: true })!
    const key = (n: Pt) => `${n.x},${n.y}`
    const island = nodesOf(next).map(key).sort()
    expect(island.length).toBeLessThan(20)
    expect(parsePath(next.paths[0].d)[1].nodes.map(key).sort()).toEqual(island)
  })

  it('leaves the other side alone where the outline passes one place twice', () => {
    // Two wobbly squares that touch at a corner, one outline.
    const side = (x0: number, y0: number, x1: number, y1: number) => Array.from({ length: 18 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / 18 + (i && y0 !== y1 ? (i % 2) * 2 : 0), y: y0 + ((y1 - y0) * i) / 18 + (i && x0 !== x1 ? (i % 2) * 2 : 0) }))
    const pts = [...side(20, 20, 100, 20), ...side(100, 20, 100, 100), ...side(100, 100, 180, 100), ...side(180, 100, 180, 180), ...side(180, 180, 100, 180), ...side(100, 180, 100, 100), ...side(100, 100, 20, 100), ...side(20, 100, 20, 20)]
    const d = doc({ id: 'a', fill: '#000', d: `${L(pts)}Z` })
    const next = smoothed(d, 'a', Array.from({ length: 20 }, (_, i) => ({ x: 101, y: 30 + (70 * i) / 19 })), 1, 3, 10)!
    const far = (n: Pt) => n.x > 101 && n.y > 101
    expect(nodesOf(next).filter(far)).toHaveLength(nodesOf(d).filter(far).length)
    expect(nodesOf(next).length).toBeLessThan(nodesOf(d).length)
  })

  it('goes on past a notch, a slip of the hand and a run of close nodes', () => {
    const notched = [...wobble.slice(0, 15), { x: 92, y: 50 }, { x: 92, y: 80 }, { x: 96, y: 80 }, { x: 96, y: 50 }, ...wobble.slice(16)]
    const past = (d: Doc | null) => nodesOf(d!).filter((n) => n.x > 130 && n.x < 195).length
    expect(past(smoothed(doc({ id: 'a', fill: '#000', stroke: 2, d: L(notched) }), 'a', line(30, 210), 1, 3, 12))).toBeLessThan(6)
    const slip = [...line(30, 70), ...line(75, 110, 66), ...line(115, 210)]
    expect(past(smoothed(wobbly, 'a', slip, 1, 3, 12))).toBeLessThan(6)
    const dense = Array.from({ length: 1700 }, (_, i) => ({ x: 20 + i * 0.12, y: 50 + (i % 2) * 0.1 }))
    expect(nodesOf(smoothed(doc({ id: 'a', fill: '#000', stroke: 2, d: L(dense) }), 'a', line(30, 210), 1, 3, 12)!).length).toBeLessThan(260)
  })

  it('says so where a locked neighbor holds all of it', () => {
    const d = doc({ id: 'a', fill: '#f00', d: `M20 0L220 0${L([...wobble].reverse()).replace('M', 'L')}Z` }, { id: 'b', fill: '#0f0', d: `${L(wobble)}L220 100L20 100Z` })
    expect(smooth(d, 'a', line(60, 180), 1, 3, 12, { share: true, frozen: new Set(['b']) })).toBe('held')
    expect(smooth(d, 'a', line(60, 180), 1, 3, 12, { frozen: new Set(['b']) })).toMatchObject({ width: 300 })
  })
})
