import { describe, expect, it } from 'vitest'
import { clampGuide, guideText, placeGuide, tickLabel, ticks, tickSteps } from './rulers'

describe('rulers', () => {
  it('labels ticks at a 1, 2 or 5 step at least 56 px apart', () => {
    expect(tickSteps(1)).toEqual({ major: 100, minor: 20 })
    expect(tickSteps(0.5).major).toBe(200)
    expect(tickSteps(0.2).major).toBe(500)
    expect(tickSteps(10).major).toBe(10)
    expect(tickSteps(60).major).toBe(1)
    expect(tickSteps(200).major).toBe(0.5)
    for (const ppu of [0.013, 0.31, 1, 2.7, 9, 44, 300]) {
      const s = tickSteps(ppu)
      expect(s.major * ppu).toBeGreaterThanOrEqual(56 - 1e-9)
      expect(s.minor * ppu).toBeGreaterThanOrEqual(5 - 1e-9)
      expect(Math.abs(s.major / s.minor - Math.round(s.major / s.minor))).toBeLessThan(1e-9)
    }
  })

  it('lists ticks across a range, flagging the labeled ones', () => {
    const t = ticks(-15, 45, { major: 20, minor: 10 })
    expect(t.map((x) => x.at)).toEqual([-10, 0, 10, 20, 30, 40])
    expect(t.filter((x) => x.major).map((x) => x.at)).toEqual([0, 20, 40])
  })

  it('writes labels without -0 or float noise', () => {
    expect(tickLabel(-0, 100)).toBe('0')
    expect(tickLabel(0.30000000000000004, 0.1)).toBe('0.3')
    expect(tickLabel(250, 50)).toBe('250')
  })

  it('soft-snaps a guide to the center within 6 px on screen', () => {
    // 2 SVG units per screen px: 6 px is 12 units.
    expect(placeGuide(510, 500, 2)).toEqual({ at: 500, snapped: true })
    expect(placeGuide(513.4, 500, 2)).toEqual({ at: 513, snapped: false })
    // Zoomed far in, a guide lands on tenths.
    expect(placeGuide(103.26, 500, 0.1)).toEqual({ at: 103.3, snapped: false })
  })

  it('reads a guide as Center or its position', () => {
    expect(guideText({ axis: 'x', at: 400 }, 400)).toBe('Center')
    expect(guideText({ axis: 'y', at: 120 }, 400)).toBe('Y 120')
    expect(guideText({ axis: 'x', at: 12.5 }, 400)).toBe('X 12.5')
  })

  it('keeps a guide within one drawing size of the drawing', () => {
    expect(clampGuide(-900, 400)).toBe(-400)
    expect(clampGuide(1200, 400)).toBe(800)
    expect(clampGuide(10, 400)).toBe(10)
  })
})
