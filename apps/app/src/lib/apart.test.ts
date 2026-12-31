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
})
