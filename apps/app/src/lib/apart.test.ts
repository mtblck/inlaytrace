import { describe, expect, it } from 'vitest'
import { areasOf, breakApart, breaksApart } from './apart'
import { parsePath } from './pathdata'
import type { Doc } from './doc'

const square = (x: number, y: number, s: number, cw = true) =>
  cw ? `M${x} ${y}H${x + s}V${y + s}H${x}Z` : `M${x} ${y}V${y + s}H${x + s}V${y}Z`

describe('break apart', () => {
  it('splits far-apart areas, each keeping the holes inside it', () => {
    // A ring (square with a hole) at the top left, a dot inside its hole, and a square far away.
    const d = square(0, 0, 30) + square(10, 10, 10, false) + square(13, 13, 4) + square(200, 200, 5)
    const areas = areasOf(parsePath(d))
    expect(areas.map((a) => a.length)).toEqual([2, 1, 1])
    expect(areas[0][1].nodes[0]).toMatchObject({ x: 10, y: 10 })
  })

  it('leaves one area (even with a hole, or a hole touching its outline at a corner) whole', () => {
    expect(areasOf(parsePath(square(0, 0, 30) + square(10, 10, 10, false)))).toHaveLength(1)
    expect(areasOf(parsePath(square(0, 0, 30) + square(0, 0, 10, false)))).toHaveLength(1)
    expect(breaksApart({ d: square(0, 0, 30) })).toBe(false)
  })

  it('replaces the path in place, the first piece keeping its id, fill and group', () => {
    const doc: Doc = {
      width: 300,
      height: 300,
      paths: [
        { id: 'a', d: square(0, 0, 5), fill: '#000000' },
        { id: 'b', d: square(10, 10, 5) + square(100, 100, 5), fill: '#ff0000', group: 'g1', opacity: 0.5 },
        { id: 'c', d: square(50, 50, 5), fill: '#0000ff' },
      ],
    }
    const { doc: next, selected } = breakApart(doc, ['b'])
    expect(next.paths.map((p) => p.fill)).toEqual(['#000000', '#ff0000', '#ff0000', '#0000ff'])
    expect(next.paths[1]).toMatchObject({ id: 'b', group: 'g1', opacity: 0.5 })
    expect(selected).toEqual(['b', next.paths[2].id])
    expect(breakApart(next, ['a']).doc).toBe(next)
  })

  it('splits a stroke into its lines', () => {
    expect(breaksApart({ d: 'M0 0L10 0M0 20L10 20', stroke: 2 })).toBe(true)
  })
})

describe('contours that cross', () => {
  it('stay one piece: the overlap is a hole only while they are drawn together', () => {
    // Greenland's flag: a band, and a circle half over it wound the other way.
    const d = 'M0 240L640 240L640 480L0 480ZM80 240C80 328 152 400 240 400C328 400 400 328 400 240C400 152 328 80 240 80C152 80 80 152 80 240Z'
    expect(breaksApart({ d })).toBe(false)
  })

  it('stays quick on a frame round many islands, which never cross it', () => {
    // A ring with 300 holes, each with an island: 301 outlines nested in the frame, ~13,000 points.
    const ring = (cx: number, cy: number, r: number, cw: boolean, n: number) => {
      let d = ''
      for (let i = 0; i <= n; i++) {
        const a = ((cw ? 1 : -1) * 2 * Math.PI * i) / n
        d += `${i ? 'L' : 'M'}${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`
      }
      return d + 'Z'
    }
    let d = ring(160, 160, 320, true, 320) + ring(160, 160, 300, false, 320)
    for (let i = 0; i < 300; i++) d += ring((i % 18) * 18, Math.floor(i / 18) * 18, 8.5, false, 40) + ring((i % 18) * 18, Math.floor(i / 18) * 18, 3, true, 40)
    const start = performance.now()
    expect(areasOf(parsePath(d))).toHaveLength(301)
    expect(performance.now() - start).toBeLessThan(1500)
  })
})
