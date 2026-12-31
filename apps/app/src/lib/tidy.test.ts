import { describe, expect, it } from 'vitest'
import { parsePath, serializePath, type Pt } from './pathdata'
import { flatten, signedArea } from './svgShapes'
import { tidyFits, tidyPath } from './tidy'

/** A closed polyline through `pts`, with a little wobble added so nothing is exact. */
const wobbly = (pts: Pt[], amount = 0.6) => serializePath([{ closed: true, nodes: pts.map((p, i) => ({ x: p.x + amount * Math.sin(i * 1.7), y: p.y + amount * Math.cos(i * 2.3), in: null, out: null })) }])
const around = (n: number, r: (t: number) => number, cx = 100, cy = 100, turn = 0) =>
  Array.from({ length: n }, (_, i) => {
    const t = turn + (2 * Math.PI * i) / n
    return { x: cx + r(t) * Math.cos(t), y: cy + r(t) * Math.sin(t) }
  })
const best = (d: string) => tidyFits(d)![0]

describe('tidyFits', () => {
  it('knows a wobbly circle', () => {
    const fit = best(wobbly(around(90, () => 40)))
    expect(fit.kind).toBe('circle')
    expect(fit.off).toBeLessThan(0.02)
  })
  it('knows a long ellipse, turned', () => {
    const pts = around(120, () => 1).map((p) => ({ x: (p.x - 100) * 60, y: (p.y - 100) * 25 }))
    const turned = pts.map(({ x, y }) => ({ x: 150 + x * Math.cos(0.5) - y * Math.sin(0.5), y: 150 + x * Math.sin(0.5) + y * Math.cos(0.5) }))
    expect(best(wobbly(turned)).kind).toBe('ellipse')
  })
  it('knows a rectangle, and keeps it level', () => {
    const rect: Pt[] = []
    for (let x = 20; x < 180; x += 4) rect.push({ x, y: 30 })
    for (let y = 30; y < 90; y += 4) rect.push({ x: 180, y })
    for (let x = 180; x > 20; x -= 4) rect.push({ x, y: 90 })
    for (let y = 90; y > 30; y -= 4) rect.push({ x: 20, y })
    const fit = best(wobbly(rect, 0.5))
    expect(fit.kind).toBe('rectangle')
    const xs = parsePath(fit.d)[0].nodes.map((n) => n.x)
    expect(Math.min(...xs)).toBeCloseTo(20, 0)
    expect(Math.max(...xs)).toBeCloseTo(180, 0)
  })
  it('knows a five-pointed star and a hexagon', () => {
    const sampled = (corners: Pt[], k = 10) =>
      corners.flatMap((a, i) => {
        const b = corners[(i + 1) % corners.length]
        return Array.from({ length: k }, (_, j) => ({ x: a.x + ((b.x - a.x) * j) / k, y: a.y + ((b.y - a.y) * j) / k }))
      })
    const star = best(wobbly(sampled(around(10, (t) => (Math.round(((t + Math.PI / 2) * 5) / Math.PI) % 2 ? 20 : 50), 100, 100, -Math.PI / 2)), 0.3))
    expect(star.kind).toBe('star')
    expect(star.points).toBe(5)
    const edges = sampled(around(6, () => 50, 100, 100, 0.2))
    const fit = best(wobbly(edges, 0.4))
    expect(fit.kind).toBe('polygon')
    expect(fit.points).toBe(6)
  })
  it('keeps holes and the outline’s direction', () => {
    const outer = wobbly(around(80, () => 40))
    const hole = serializePath([{ closed: true, nodes: around(4, () => 10).reverse().map((p) => ({ ...p, in: null, out: null })) }])
    const out = parsePath(tidyPath(`${outer}${hole}`, 'circle')!)
    expect(out).toHaveLength(2)
    expect(signedArea(flatten(out[0])) > 0).toBe(signedArea(flatten(parsePath(outer)[0])) > 0)
    expect(serializePath([out[1]])).toBe(hole)
  })
  it('has nothing to tidy in an open line', () => {
    expect(tidyFits('M0 0L10 10')).toBeNull()
  })
})
