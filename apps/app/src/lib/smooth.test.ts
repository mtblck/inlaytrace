import { describe, expect, it } from 'vitest'
import type { Doc, DocPath } from './doc'
import { nearestOnPath } from './nodeops'
import { parsePath, type Pt } from './pathdata'
import { smoothed } from './smooth'

const doc = (...paths: DocPath[]): Doc => ({ width: 300, height: 200, paths })
/** A polyline that wobbles `by` above and below y = 50, from x = 20 to 220. */
const wobble = Array.from({ length: 41 }, (_, i) => ({ x: 20 + i * 5, y: 50 + (i && i < 40 ? 3 * (i % 2 ? 1 : -1) : 0) }))
const L = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('')
const line = (from: number, to: number, y = 50) => Array.from({ length: 30 }, (_, i) => ({ x: from + ((to - from) * i) / 29, y }))
const nodesOf = (d: Doc, id = 'a') => parsePath(d.paths.find((p) => p.id === id)!.d).flatMap((s) => s.nodes)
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
})
