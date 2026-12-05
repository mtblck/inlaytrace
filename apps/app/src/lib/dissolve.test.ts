import { describe, expect, it } from 'vitest'
import type { Doc } from './doc'
import { cubicOf, dissolveNodes, nearestOnPath, pointAt, sample } from './nodeops'
import { deleteNodes, parsePath, serializePath, type Subpath } from './pathdata'
import { dissolveShared } from './shared'

/** How far the outline `after` strays from points along `before`, at worst (px). */
const stray = (before: Subpath[], after: Subpath[]) => Math.max(...before.flatMap((s) => sample(s)).map((p) => nearestOnPath(after, p)!.dist))

// A circle of radius 50 drawn with eight smooth nodes (k ≈ 0.1989 for 45° arcs).
const circle = (cx: number, cy: number, r: number, n = 8): string => {
  const k = (4 / 3) * Math.tan(Math.PI / (2 * n))
  const pt = (a: number) => ({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) })
  const nodes = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI
    const p = pt(a)
    const t = { x: -Math.sin(a), y: Math.cos(a) }
    return { x: p.x, y: p.y, in: { x: p.x - t.x * r * k, y: p.y - t.y * r * k }, out: { x: p.x + t.x * r * k, y: p.y + t.y * r * k } }
  })
  return serializePath([{ closed: true, nodes }])
}

describe('delete a node, keeping the outline', () => {
  it('re-fits the curve across the gap, where plain removal pulls the outline in', () => {
    const subs = parsePath(circle(100, 100, 50))
    const fitted = dissolveNodes(subs, [{ sub: 0, index: 2 }])
    const plain = deleteNodes(subs, [{ sub: 0, index: 2 }])
    expect(fitted[0].nodes).toHaveLength(7)
    // The old way leaves the neighbors' short handles: the arc sags several px inside the circle.
    expect(stray(subs, plain)).toBeGreaterThan(4)
    expect(stray(subs, fitted)).toBeLessThan(1.5)
  })

  it('keeps the neighbors’ handle directions, so smooth stays smooth', () => {
    const subs = parsePath(circle(100, 100, 50))
    const out = dissolveNodes(subs, [{ sub: 0, index: 2 }])
    const before = subs[0].nodes[1]
    const after = out[0].nodes[1]
    const dir = (n: typeof before, h: 'in' | 'out') => Math.atan2(n[h]!.y - n.y, n[h]!.x - n.x)
    expect(dir(after, 'out')).toBeCloseTo(dir(before, 'out'), 3)
    expect(dir(after, 'in')).toBeCloseTo(dir(before, 'in'), 3)
  })

  it('a node in the middle of a straight run goes without adding handles', () => {
    const out = dissolveNodes(parsePath('M0 0L5 0L10 0L10 10L0 10Z'), [{ sub: 0, index: 1 }])
    expect(serializePath(out)).toBe('M0 0L10 0L10 10L0 10Z')
  })

  it('a run of several nodes goes in one fit, wrapping round the start of a closed outline', () => {
    const subs = parsePath(circle(0, 0, 40, 12))
    const out = dissolveNodes(subs, [0, 1, 11].map((index) => ({ sub: 0, index })))
    expect(out[0].nodes).toHaveLength(9)
    expect(stray(subs, out)).toBeLessThan(2.5)
  })

  it('an open path’s end node just goes, and the new end has no loose handle', () => {
    const out = dissolveNodes(parsePath('M0 0C5 -5 10 -5 15 0C20 5 25 5 30 0'), [{ sub: 0, index: 0 }])
    expect(out[0].nodes).toHaveLength(2)
    expect(out[0].nodes[0].in).toBeNull()
    expect(out[0].nodes[0]).toMatchObject({ x: 15, y: 0 })
  })

  it('drops a subpath left with one node', () => {
    const out = dissolveNodes(parsePath('M0 0L10 0L5 8ZM20 20L30 20L25 28Z'), [0, 1].map((index) => ({ sub: 1, index })))
    expect(out).toHaveLength(1)
  })
})

describe('delete a node on a shared edge', () => {
  // Two shapes sharing a curved edge from (10,0) through (12,5) to (10,10); c is apart.
  const doc: Doc = {
    width: 40,
    height: 20,
    paths: [
      { id: 'a', fill: '#ff0000', d: 'M0 0L10 0C11 1.5 12 3 12 5C12 7 11 8.5 10 10L0 10Z' },
      { id: 'b', fill: '#00ff00', d: 'M10 0L20 0L20 10L10 10C11 8.5 12 7 12 5C12 3 11 1.5 10 0Z' },
      { id: 'c', fill: '#0000ff', d: 'M30 0L40 0L40 10L30 10Z' },
    ],
  }
  const d = (x: Doc, id: string) => x.paths.find((p) => p.id === id)!.d

  it('takes the node out of both shapes, with the same curve running each way', () => {
    const { doc: out, kept } = dissolveShared(doc, 'a', [{ sub: 0, index: 2 }])
    expect(kept).toEqual([])
    const a = parsePath(d(out, 'a'))[0].nodes
    const b = parsePath(d(out, 'b'))[0].nodes
    expect(a).toHaveLength(4)
    expect(b).toHaveLength(4)
    // a runs (10,0) → (10,10); b runs (10,10) → (10,0) on the very same cubic.
    const ca = cubicOf(a[1], a[2])
    const cb = cubicOf(b[3], b[0])
    expect(ca).toEqual([cb[3], cb[2], cb[1], cb[0]])
    expect(pointAt(ca, 0.5).x).toBeGreaterThan(11)
    expect(d(out, 'c')).toBe(d(doc, 'c'))
  })

  it('keeps a node where the neighbor changes, since deleting it would open a gap', () => {
    // a's node (10,0) has the top edge (shared with no one) on one side and b's edge on the other.
    const { doc: out, kept } = dissolveShared(doc, 'a', [
      { sub: 0, index: 1 },
      { sub: 0, index: 2 },
    ])
    expect(kept).toEqual([{ sub: 0, index: 1 }])
    expect(parsePath(d(out, 'a'))[0].nodes).toHaveLength(4)
    expect(parsePath(d(out, 'b'))[0].nodes).toHaveLength(4)
  })

  it('leaves a locked neighbor’s edge alone, and keeps the node', () => {
    const { doc: out, kept } = dissolveShared(doc, 'a', [{ sub: 0, index: 2 }], new Set(['b']))
    expect(kept).toHaveLength(1)
    expect(out).toBe(doc)
  })
})
