import { describe, expect, it } from 'vitest'
import { line, type Cubic } from './fit'
import type { Pt } from './path'
import { finish } from './pause'
import { crossings, crossingSteps, Crossings, splice } from './uncross'

const P = (x: number, y: number): Pt => ({ x, y })
/** A polyline as lines. */
const poly = (...pts: Pt[]): Cubic[] => pts.slice(1).map((p, i) => line(pts[i], p))

describe('crossings', () => {
  it('finds two chains that cross, and where', () => {
    const found = crossings([poly(P(0, 0), P(10, 10)), poly(P(0, 10), P(10, 0)), poly(P(20, 0), P(30, 0))])
    expect([...found.keys()].sort()).toEqual([0, 1])
    expect(found.get(0)![0].x).toBeCloseTo(5)
    expect(found.get(0)![0].y).toBeCloseTo(5)
  })

  it('leaves chains that only meet at their ends (a junction), however narrow the angle', () => {
    const j = P(5, 5)
    expect(crossings([poly(j, P(15, 5.1)), poly(j, P(15, 4.9)), poly(P(0, 0), j)]).size).toBe(0)
  })

  it('finds a chain crossing itself, in a knot however small, but not where its segments meet', () => {
    // A figure eight through (5, 5).
    expect(crossings([poly(P(0, 0), P(10, 10), P(10, 0), P(0, 10), P(0, 0))]).size).toBe(1)
    // A corner whose curve overshoots in a loop of 0.01 px²: its pixels (any two shapes' edges) never do.
    expect(crossings([poly(P(0, 0), P(10, 0), P(10.1, 0.1), P(9.9, 0.1), P(9.95, -1), P(9.95, -10))]).size).toBe(1)
    expect(crossings([poly(P(0, 0), P(10, 0), P(10, 10), P(0, 10), P(0, 0))]).size).toBe(0)
  })

  it('with `only`, just the crossings those chains are in', () => {
    const chains = [poly(P(0, 0), P(10, 10)), poly(P(0, 10), P(10, 0)), poly(P(20, 0), P(30, 10)), poly(P(20, 10), P(30, 0))]
    expect([...crossings(chains, new Set([2])).keys()].sort()).toEqual([2, 3])
  })
})

describe('Crossings, kept between rounds', () => {
  it('a chain set again leaves its old curves behind, and a round looks only where chains changed', () => {
    const grid = new Crossings(3000, 3000)
    const chains = [poly(P(0, 0), P(3000, 3000)), poly(P(0, 3000), P(3000, 0)), poly(P(10, 0), P(20, 10))]
    chains.forEach((c, k) => grid.set(k, c))
    expect([...finish(crossingSteps(grid)).keys()].sort()).toEqual([0, 1])
    // Chain 2 moved across chain 0: found from chain 2 alone.
    grid.set(2, poly(P(10, 0), P(0, 10)))
    expect([...finish(crossingSteps(grid, new Set([2]))).keys()].sort()).toEqual([0, 2])
    // Chain 1 moved off chain 0: the crossing it was in is gone.
    grid.set(1, poly(P(0, 3000), P(100, 2990)))
    expect([...finish(crossingSteps(grid)).keys()].sort()).toEqual([0, 2])
    // A long diagonal is in the cells along it (a few thousand), not every cell of its box (562,500).
    expect(grid.cellLists(new Set([0])).length).toBeLessThan(4000)
  })
})

describe('splice', () => {
  // A straight chain along y = 0 from x = 0 to 60, as two lines, and its pixel points.
  const chain = poly(P(0, 0), P(30, 0), P(60, 0))
  const pts = Array.from({ length: 61 }, (_, x) => P(x, 0))

  it('redraws the chain near a place and keeps the rest as it was, ends included', () => {
    const runs: Pt[][] = []
    const out = splice(chain, false, pts, [P(45, 0)], 5, 0, (run) => (runs.push(run), poly(...run)))!
    expect(runs).toHaveLength(1)
    // From 5 px before where it passes within 1.5 px of the place to 5 px after, through the chain's own points.
    expect(runs[0][0].x).toBeCloseTo(38.5)
    expect(runs[0][runs[0].length - 1].x).toBeCloseTo(51.5)
    expect(runs[0].slice(1, -1).map((p) => p.x)).toEqual([39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51])
    expect(out[0]).toEqual(chain[0])
    expect(out[0][0]).toBe(chain[0][0])
    expect(out[out.length - 1][3]).toBe(chain[1][3])
    // Joined end to end.
    for (let i = 1; i < out.length; i++) expect(out[i][0]).toEqual(out[i - 1][3])
  })

  it('redraws all of a short cubic it was in, but not a long one', () => {
    const runs: Pt[][] = []
    splice(chain, false, pts, [P(45, 0)], 2, 40, (run) => (runs.push(run), poly(...run)))
    expect(runs[0][0].x).toBeCloseTo(28)
    expect(runs[0][runs[0].length - 1].x).toBe(60)
    runs.length = 0
    splice(chain, false, pts, [P(45, 0)], 2, 20, (run) => (runs.push(run), poly(...run)))
    expect(runs[0][0].x).toBeCloseTo(41.5)
  })

  it('starts a stretch at a junction exactly there, through the pixel corner it was moved from', () => {
    const moved = poly(P(0.4, 0.3), P(30, 0), P(60, 0))
    const runs: Pt[][] = []
    splice(moved, false, pts, [P(2, 0)], 4, 0, (run) => (runs.push(run), poly(...run)))
    expect(runs[0][0]).toBe(moved[0][0])
    expect(runs[0][1]).toEqual(P(0, 0))
    expect(runs[0][2]).toEqual(P(1, 0))
  })

  it('turns a loop so no stretch runs over its seam, or gives up when all of it is near', () => {
    const square = poly(P(0, 0), P(20, 0), P(20, 20), P(0, 20), P(0, 0))
    const around = [...Array.from({ length: 20 }, (_, i) => P(i, 0)), ...Array.from({ length: 20 }, (_, i) => P(20, i)), ...Array.from({ length: 20 }, (_, i) => P(20 - i, 20)), ...Array.from({ length: 20 }, (_, i) => P(0, 20 - i))]
    const runs: Pt[][] = []
    const out = splice(square, true, around, [P(1, 0)], 3, 0, (run) => (runs.push(run), poly(...run)))!
    expect(runs).toHaveLength(1)
    // Round the corner at (0, 0), from the left side to the top.
    expect(runs[0][0].x).toBe(0)
    expect(runs[0][runs[0].length - 1].y).toBe(0)
    expect(runs[0]).toContainEqual(P(0, 0))
    expect(out[0][0]).toEqual(out[out.length - 1][3])
    expect(splice(square, true, around, [P(10, 0), P(20, 10), P(10, 20), P(0, 10)], 12, 0, (run) => poly(...run))).toBeNull()
  })
})
