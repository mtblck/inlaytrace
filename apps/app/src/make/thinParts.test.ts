import { describe, expect, it } from 'vitest'
import { fill, thinParts } from './thinParts'
import type { Drawable } from '../lib/vectorExport'

const rect = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${y0}L${x1} ${y0}L${x1} ${y1}L${x0} ${y1}Z`
const page = (paths: string[]): Drawable => ({ width: 200, height: 200, background: null, paths: paths.map((d) => ({ d, fill: '#000000' })) })

describe('too thin to cut', () => {
  it('fills by the nonzero rule, a hole left open', () => {
    const ring = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      [{ x: 3, y: 3 }, { x: 3, y: 7 }, { x: 7, y: 7 }, { x: 7, y: 3 }],
    ]
    const m = fill(ring, 10, 10)
    expect(m.reduce((a, b) => a + b, 0)).toBe(100 - 16)
  })

  it('finds nothing in shapes wider than the least width, sharp corners and all', () => {
    expect(thinParts(page([rect(10, 10, 60, 60), 'M100 100L180 100L140 180Z']), 4)).toEqual({ parts: 0, spots: [] })
  })

  it('finds a thin neck between two blobs, where it is', () => {
    // Two squares joined by a bar 1 px tall and 6 long.
    const d = 'M10 10L40 10L40 24L46 24L46 10L76 10L76 40L46 40L46 25L40 25L40 40L10 40Z'
    const { parts, spots } = thinParts(page([d]), 4)
    expect(parts).toBe(1)
    expect(spots.length).toBeGreaterThan(0)
    for (const s of spots) {
      expect(Math.abs(s.x - 43)).toBeLessThan(6)
      expect(Math.abs(s.y - 24.5)).toBeLessThan(2)
    }
  })

  it('finds a whole piece thinner than allowed, and a long strand off a wide one', () => {
    const bar = thinParts(page([rect(10, 10, 90, 11)]), 4)
    expect(bar.parts).toBe(1)
    // Circled along its length, a spot every few widths, not in one ring round the lot.
    expect(bar.spots.length).toBeGreaterThanOrEqual(6)
    expect(Math.max(...bar.spots.map((s) => s.r))).toBeLessThan(10)
    const flag = 'M10 10L40 10L40 40L25 40L25 90L24 90L24 40L10 40Z'
    expect(thinParts(page([flag]), 4).parts).toBe(1)
  })

  it('checks each shape on its own, and leaves strokes out', () => {
    const d: Drawable = { ...page([rect(10, 10, 50, 50), rect(50, 10, 51, 50)]), paths: [{ d: rect(10, 10, 50, 50), fill: '#000' }, { d: rect(50, 10, 51, 50), fill: '#f00' }, { d: rect(0, 100, 100, 101), fill: '#000', stroke: 1 }] }
    expect(thinParts(d, 4).parts).toBe(1)
  })
})
