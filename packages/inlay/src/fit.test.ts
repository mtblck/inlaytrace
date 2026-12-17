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

/** How far a cubic strays from the circle about `c` with radius `r`. */
const offCircle = (cubic: Cubic, c: Pt, r: number) => Math.max(...Array.from({ length: 51 }, (_, k) => pointAt(cubic, k / 50)).map((p) => Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - r)))

/** The circle through a cubic's start, middle and end. */
function circleOf(cubic: Cubic) {
  const [a, b, d] = [cubic[0], pointAt(cubic, 0.5), cubic[3]]
  const k = 2 * (a.x * (b.y - d.y) + b.x * (d.y - a.y) + d.x * (a.y - b.y))
  const sq = (p: Pt) => p.x * p.x + p.y * p.y
  const c = { x: (sq(a) * (b.y - d.y) + sq(b) * (d.y - a.y) + sq(d) * (a.y - b.y)) / k, y: (sq(a) * (d.x - b.x) + sq(b) * (a.x - d.x) + sq(d) * (b.x - a.x)) / k }
  return { c, r: Math.hypot(a.x - c.x, a.y - c.y) }
}

describe('round stretches are drawn as true arcs', () => {
  it('draws three quarters of a circle as three pieces of one circle', () => {
    const pts: Pt[] = Array.from({ length: 191 }, (_, i) => ({ x: 100 + 40 * Math.cos((i / 190) * 1.5 * Math.PI), y: 100 + 40 * Math.sin((i / 190) * 1.5 * Math.PI) }))
    const cubics = fitChain(pts, false, o)
    // Fitted freely this was four cubics, each a little off round in its own way.
    expect(cubics.length).toBe(3)
    const { c, r } = circleOf(cubics[0])
    for (const cubic of cubics) expect(offCircle(cubic, c, r)).toBeLessThan(0.02)
    expect(Math.abs(r - 40)).toBeLessThan(0.5)
    expect(worst(pts.slice(3, -3), cubics)).toBeLessThan(1)
  })

  it('joins an arc to the lines either side without a kink', () => {
    // A stadium's end: a line, a half circle of radius 30, a line back.
    const pts: Pt[] = [
      ...Array.from({ length: 60 }, (_, x) => ({ x, y: 0 })),
      ...Array.from({ length: 95 }, (_, i) => ({ x: 60 + 30 * Math.sin((i / 94) * Math.PI), y: 30 - 30 * Math.cos((i / 94) * Math.PI) })),
      ...Array.from({ length: 60 }, (_, x) => ({ x: 59 - x, y: 60 })),
    ]
    const cubics = fitChain(pts, false, o)
    const dir = (from: Pt, to: Pt) => Math.atan2(to.y - from.y, to.x - from.x)
    for (let k = 1; k < cubics.length; k++) {
      const [before, after] = [cubics[k - 1], cubics[k]]
      const turn = Math.abs(dir(before[2], before[3]) - dir(after[0], after[1])) % (2 * Math.PI)
      expect(Math.min(turn, 2 * Math.PI - turn)).toBeLessThan((3 * Math.PI) / 180)
    }
    expect(worst(pts.slice(3, -3), cubics)).toBeLessThan(1)
  })

  it('leaves a curve that is not round as it was', () => {
    const pts: Pt[] = Array.from({ length: 241 }, (_, x) => ({ x, y: (x - 120) ** 2 / 200 }))
    const cubics = fitChain(pts, false, o)
    expect(cubics.length).toBe(2)
    const { c, r } = circleOf(cubics[0])
    expect(offCircle(cubics[0], c, r)).toBeGreaterThan(0.1)
  })
})

describe('nodes between cubics settle where the curves fit best', () => {
  /** The root mean square distance of `pts` from the nearest of many samples along `cubics`. */
  const rms = (pts: Pt[], cubics: Cubic[]) => {
    const samples = cubics.flatMap((c) => Array.from({ length: 201 }, (_, k) => pointAt(c, k / 200)))
    return Math.sqrt(pts.reduce((sum, p) => sum + Math.min(...samples.map((s) => (s.x - p.x) ** 2 + (s.y - p.y) ** 2)), 0) / pts.length)
  }
  // A wave whose bends tighten along its length, so no split lands a node well by luck.
  const wave: Pt[] = Array.from({ length: 300 }, (_, x) => ({ x, y: 40 * Math.sin(x / 35 + (x / 300) ** 2) }))

  it('draws a chain placed between pixels closer with the same cubics', () => {
    const grid = fitChain(wave, false, o)
    const placed = fitChain(wave, false, o, wave)
    expect(placed.length).toBe(grid.length)
    // Left where the split put them, the nodes had the curve 0.32 px off on average.
    expect(rms(wave.slice(3, -3), grid)).toBeGreaterThan(0.3)
    expect(rms(wave.slice(3, -3), placed)).toBeLessThan(0.2)
    expect(worst(wave.slice(3, -3), placed)).toBeLessThanOrEqual(worst(wave.slice(3, -3), grid) + 1e-6)
  })

  it('keeps every join smooth', () => {
    const cubics = fitChain(wave, false, o, wave)
    for (let k = 1; k < cubics.length; k++) {
      const a = cubics[k - 1]
      const b = cubics[k]
      const into = Math.atan2(a[3].y - a[2].y, a[3].x - a[2].x)
      const out = Math.atan2(b[1].y - b[0].y, b[1].x - b[0].x)
      expect(Math.abs(Math.atan2(Math.sin(out - into), Math.cos(out - into)))).toBeLessThan(0.04)
    }
  })
})

describe('a tip near a chain\'s end', () => {
  it('is a corner, not cut across', () => {
    // A facet's edge along a thin line, round its tip and 3 px back to the junction: placed points, as bands.ts gives.
    const fine: Pt[] = []
    for (let x = 0; x <= 20; x++) fine.push({ x, y: 0.5 * x })
    fine.push({ x: 20.5, y: 10.5 }, { x: 19.5, y: 11.2 }, { x: 18.5, y: 12 }, { x: 18, y: 13 })
    const pts: Pt[] = [fine[0], { x: 20, y: 10 }, { x: 18, y: 13 }]
    const fit = fitChain(pts, false, { tolerance: 0.3, cornerAngle: 45, shapes: false }, fine)
    // Some node lies at the tip: the fit used to run straight from the first point to the last, 4 px inside it.
    const nearest = Math.min(...fit.map((c: Cubic) => Math.hypot(c[3].x - 20.5, c[3].y - 10.5)))
    expect(nearest).toBeLessThan(1)
  })
})
