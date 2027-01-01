import { describe, expect, it } from 'vitest'
import { addLassoPoint, lassoNodes, nodesInLasso, pathsInLasso } from './lasso'
import { parsePath } from './pathdata'

// A loop round the left half of a 100 × 100 sheet.
const left = [{ x: -1, y: -1 }, { x: 50, y: -1 }, { x: 50, y: 101 }, { x: -1, y: 101 }]
const paths = [
  { id: 'a', d: 'M10 10H20V20H10Z' }, // wholly inside
  { id: 'b', d: 'M40 40H60V60H40Z' }, // two nodes inside
  { id: 'c', d: 'M70 70H90V90H70Z' }, // outside
  { id: 'line', d: 'M45 5L95 5' }, // a stroke with one end inside
  { id: 'round', d: 'M-10 -10H110V110H-10Z' }, // round the loop: no node inside
]

describe('the lasso', () => {
  it('picks every shape with at least one node inside, none it only lies within', () => {
    expect(pathsInLasso(paths, left)).toEqual(['a', 'b', 'line'])
  })

  it('picks nothing for a click or a two-point scribble', () => {
    expect(pathsInLasso(paths, left.slice(0, 2))).toEqual([])
  })

  it('follows the loop, not its box', () => {
    // A triangle over the top left: (40, 40) is inside its box, not inside it.
    const tri = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }]
    expect(pathsInLasso([{ id: 'b', d: 'M40 40H60V60H40Z' }, { id: 'c', d: 'M70 70H90V90H70Z' }], tri)).toEqual(['b'])
    expect(nodesInLasso(parsePath('M40 40H60V60H40Z'), tri)).toEqual([{ sub: 0, index: 0 }])
  })

  it('skips points closer than a step', () => {
    let pts = addLassoPoint([], { x: 0, y: 0 }, 2)
    pts = addLassoPoint(pts, { x: 1, y: 0 }, 2)
    pts = addLassoPoint(pts, { x: 3, y: 0 }, 2)
    expect(pts).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }])
  })
})

describe('the node lasso', () => {
  it('works on the shape being edited when the loop holds any of its nodes', () => {
    expect(lassoNodes(paths, left, 'b')).toEqual({ id: 'b', refs: [{ sub: 0, index: 0 }, { sub: 0, index: 3 }] })
  })

  it('otherwise takes the shape it holds the most nodes of', () => {
    expect(lassoNodes(paths, left, 'c')?.id).toBe('a')
    expect(lassoNodes(paths, left, null)?.refs).toHaveLength(4)
  })

  it('finds nothing where the loop holds no node', () => {
    expect(lassoNodes(paths, [{ x: 30, y: 30 }, { x: 35, y: 30 }, { x: 30, y: 35 }], null)).toBeNull()
  })
})
