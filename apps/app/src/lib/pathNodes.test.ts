import { describe, expect, it } from 'vitest'
import type { Doc } from './doc'
import { addNodeShared, nodeHit, shapeAt } from './pathNodes'
import { moveNode, parsePath } from './pathdata'
import { followShared } from './shared'

const square = { id: 'a', d: 'M0 0L10 0L10 10L0 10Z' }
const line = { id: 'l', d: 'M0 20L10 20L20 20' }

describe('what a click would do', () => {
  it('takes the nearest node within reach, else adds one on the outline, else nothing', () => {
    expect(nodeHit([square], { x: 9, y: 1 }, 2, 'either')).toMatchObject({ kind: 'remove', ref: { sub: 0, index: 1 } })
    const on = nodeHit([square], { x: 5, y: 1 }, 2, 'either')
    expect(on).toMatchObject({ kind: 'add', sub: 0, seg: 0 })
    expect(on!.at.x).toBeCloseTo(5)
    expect(on!.at.y).toBeCloseTo(0)
    expect(nodeHit([square], { x: 5, y: 5 }, 2, 'either')).toBeNull()
  })

  it('keeps to adding or removing when asked, closing segment included', () => {
    expect(nodeHit([square], { x: 5, y: 0 }, 2, 'remove')).toBeNull()
    expect(nodeHit([square], { x: 0, y: 5 }, 2, 'add')).toMatchObject({ kind: 'add', seg: 3 })
    // Exactly on a node there's nothing to add.
    expect(nodeHit([square], { x: 10, y: 0 }, 2, 'add')).toBeNull()
  })

  it('leaves a line’s open ends to the Pen, but not its other nodes, nor to Delete node', () => {
    expect(nodeHit([line], { x: 0, y: 20 }, 2, 'either')).toBeNull()
    expect(nodeHit([line], { x: 10, y: 20 }, 2, 'either')).toMatchObject({ kind: 'remove', ref: { index: 1 } })
    expect(nodeHit([line], { x: 0, y: 20 }, 2, 'remove')).toMatchObject({ kind: 'remove', ref: { index: 0 } })
  })

  it('finds a curve that bulges out past its nodes, and the topmost of two outlines in one place', () => {
    const arc = { id: 'arc', d: 'M0 0C0 20 20 20 20 0Z' }
    expect(nodeHit([arc], { x: 10, y: 15 }, 1, 'add')).toMatchObject({ id: 'arc', seg: 0 })
    expect(nodeHit([square, { ...square, id: 'b' }], { x: 5, y: 0 }, 1, 'add')!.id).toBe('b')
  })
})

describe('the shape under a click', () => {
  it('is the topmost filled one, not through its hole, and never a line', () => {
    const ring = { id: 'ring', d: 'M0 0H10V10H0ZM3 3H7V7H3Z' }
    const over = { id: 'over', d: 'M0 0H2V2H0Z' }
    const bar = { id: 'bar', d: 'M0 0H10V10', stroke: 1 }
    const at = (x: number, y: number) => shapeAt([ring, over, bar], { x, y })?.id
    expect([at(1, 1), at(2.5, 2.5), at(5, 5), at(20, 1)]).toEqual(['over', 'ring', undefined, undefined])
  })
})

describe('a node added on a shared edge', () => {
  const curved = (stroke?: number): Doc => ({
    width: 20,
    height: 10,
    paths: [
      { id: 'a', fill: '#f00', d: 'M0 0L10 0C12 3 12 7 10 10L0 10Z' },
      { id: 'b', fill: '#0f0', d: 'M10 0L20 0L20 10L10 10C12 7 12 3 10 0Z', ...(stroke ? { stroke } : {}) },
    ],
  })
  const d = (doc: Doc, id: string) => doc.paths.find((p) => p.id === id)!.d

  it('is the neighbor’s too, with the same handles, so moving it opens no gap', () => {
    const doc = addNodeShared(curved(), 'a', { sub: 0, seg: 1, t: 0.3 })
    const mine = parsePath(d(doc, 'a'))[0].nodes
    const theirs = parsePath(d(doc, 'b'))[0].nodes
    expect([mine.length, theirs.length]).toEqual([5, 5])
    const [n, m] = [mine[2], theirs[4]]
    expect([m.x, m.y, m.in, m.out]).toEqual([n.x, n.y, n.out, n.in])
    expect([theirs[0].in, theirs[3].out]).toEqual([mine[1].out, mine[3].in])
    const before = parsePath(d(doc, 'a'))
    const moved = followShared(doc, 'a', before, moveNode(before, { sub: 0, index: 2 }, 'anchor', { x: 15, y: 4 }))
    expect(parsePath(d(moved, 'b'))[0].nodes[4]).toMatchObject({ x: 15, y: 4 })
  })

  it('stays out of a locked neighbor and a line', () => {
    expect(d(addNodeShared(curved(), 'a', { sub: 0, seg: 1, t: 0.3 }, new Set(['b'])), 'b')).toBe(d(curved(), 'b'))
    expect(d(addNodeShared(curved(2), 'a', { sub: 0, seg: 1, t: 0.3 }), 'b')).toBe(d(curved(), 'b'))
  })
})
