import { describe, expect, it } from 'vitest'
import { fitChain, pointAt, type Cubic } from './fit'
import type { Pt } from './path'

const o = { speckle: 0, tolerance: 1, cornerAngle: 45 }

/** The furthest any of `pts` is from the nearest of many samples along `cubics`. */
function worst(pts: Pt[], cubics: Cubic[]) {
  const samples = cubics.flatMap((c) => Array.from({ length: 201 }, (_, k) => pointAt(c, k / 200)))
  return Math.max(...pts.map((p) => Math.min(...samples.map((s) => Math.hypot(s.x - p.x, s.y - p.y)))))
}

describe('curve pieces the fit split are joined back where one cubic does', () => {
  it('draws a parabola with two cubics, not three', () => {
    const pts: Pt[] = Array.from({ length: 241 }, (_, x) => ({ x, y: (x - 120) ** 2 / 200 }))
    const cubics = fitChain(pts, false, o)
    expect(cubics.length).toBe(2)
    expect(worst(pts.slice(3, -3), cubics)).toBeLessThan(1)
  })

  it('draws a sine wave and a flat ellipse with fewer, inside the tolerance', () => {
    const wave: Pt[] = Array.from({ length: 300 }, (_, x) => ({ x, y: 40 * Math.sin(x / 35) }))
    const w = fitChain(wave, false, o)
    // Split only, these were 7 and 8.
    expect(w.length).toBeLessThanOrEqual(5)
    expect(worst(wave.slice(3, -3), w)).toBeLessThan(1.05)
    const ellipse: Pt[] = Array.from({ length: 300 }, (_, k) => ({ x: 100 + 80 * Math.cos((k / 300) * 2 * Math.PI), y: 100 + 20 * Math.sin((k / 300) * 2 * Math.PI) }))
    const e = fitChain(ellipse, true, o)
    expect(e.length).toBeLessThanOrEqual(6)
    expect(worst(ellipse, e)).toBeLessThan(1)
  })

  it('still spends a cubic per quarter turn on a circle', () => {
    const circle: Pt[] = Array.from({ length: 252 }, (_, k) => ({ x: 60 + 40 * Math.cos(k / 40), y: 60 + 40 * Math.sin(k / 40) }))
    const cubics = fitChain(circle, true, o)
    expect(cubics.length).toBeGreaterThanOrEqual(4)
    expect(cubics.length).toBeLessThanOrEqual(5)
    expect(worst(circle, cubics)).toBeLessThan(1)
  })
})
