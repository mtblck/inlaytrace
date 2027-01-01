import { describe, expect, it } from 'vitest'
import { quickEnough, runCommand } from './commands'
import type { Doc } from './doc'
import { parsePath } from './pathdata'

const square = (x: number, y: number, s: number) => `M${x} ${y}L${x + s} ${y}L${x + s} ${y + s}L${x} ${y + s}Z`
// A lumpy circle: 48 points round (50, 50) at radius 30, every other one pushed out a little.
const lumpy = Array.from({ length: 48 }, (_, i) => {
  const t = (2 * Math.PI * i) / 48
  const r = 30 + (i % 2 ? 0.8 : -0.8)
  return `${i ? 'L' : 'M'}${(50 + r * Math.cos(t)).toFixed(2)} ${(50 + r * Math.sin(t)).toFixed(2)}`
}).join('') + 'Z'
const doc: Doc = {
  width: 100,
  height: 100,
  paths: [
    { id: 'a', d: square(0, 0, 20), fill: '#ff0000' },
    { id: 'b', d: lumpy, fill: '#00ff00' },
    { id: 'c', d: `${square(60, 60, 10)}${square(80, 80, 10)}`, fill: '#0000ff' },
    { id: 'line', d: 'M0 0L100 100', fill: '#000000', stroke: 2 },
  ],
}

describe('quickEnough', () => {
  it('draws an offset or outline on a hover only for shapes of few nodes', () => {
    // 400 nodes 5 px apart, zigzagging along.
    const wavy = Array.from({ length: 400 }, (_, i) => `${i ? 'L' : 'M'}${i * 5} ${i % 2}`).join('')
    const big = { ...doc, paths: [...doc.paths, { id: 'big', d: `${wavy}Z`, fill: '#000000' }, { id: 'pen', d: wavy, fill: '#000000', stroke: 40 }] }
    const offset = { kind: 'offset', by: 5, join: 'round', keep: true, together: true } as const
    expect(quickEnough(offset, big, ['a', 'b', 'line'])).toBe(true)
    expect(quickEnough(offset, big, ['a', 'big'])).toBe(true)
    expect(quickEnough({ ...offset, by: -20 }, big, ['a', 'big'])).toBe(false)
    expect(quickEnough({ kind: 'outline' }, big, ['line'])).toBe(true)
    expect(quickEnough({ kind: 'outline' }, big, ['pen'])).toBe(false)
    expect(quickEnough({ kind: 'delete' }, big, ['big'])).toBe(true)
  })
})

describe('runCommand', () => {
  it('says why when nothing is selected', () => {
    expect(runCommand(doc, ['nope'], { kind: 'delete' })).toEqual({ error: 'Select a shape first.' })
  })
  it('deletes and empties the selection', () => {
    const r = runCommand(doc, ['a', 'b'], { kind: 'delete' })
    expect('doc' in r && r.doc.paths.map((p) => p.id)).toEqual(['c', 'line'])
    expect('selected' in r && r.selected).toEqual([])
  })
  it('changes paint order', () => {
    const r = runCommand(doc, ['a'], { kind: 'arrange', how: 'front' })
    expect('doc' in r && r.doc.paths.at(-1)!.id).toBe('a')
  })
  it('breaks a shape of two areas apart, and says when there is nothing to break', () => {
    const r = runCommand(doc, ['c'], { kind: 'apart' })
    expect('doc' in r && r.doc.paths.filter((p) => p.fill === '#0000ff')).toHaveLength(2)
    expect(runCommand(doc, ['a'], { kind: 'apart' })).toHaveProperty('error')
  })
  it('tidies the lumpy circle into a circle, leaving lines and other shapes alone', () => {
    const r = runCommand(doc, ['b', 'line'], { kind: 'tidy', shape: 'best' })
    if (!('doc' in r)) throw new Error(r.error)
    const b = r.doc.paths.find((p) => p.id === 'b')!
    expect(parsePath(b.d)[0].nodes).toHaveLength(4)
    expect(r.doc.paths.find((p) => p.id === 'line')).toBe(doc.paths[3])
    expect(r.doc.paths[0]).toBe(doc.paths[0])
  })
  it('has nothing to tidy in a line', () => {
    expect(runCommand(doc, ['line'], { kind: 'tidy', shape: 'best' })).toHaveProperty('error')
  })
  it('simplifies with or without shared edges', () => {
    for (const shareEdges of [true, false]) {
      const r = runCommand(doc, ['b'], { kind: 'simplify', tolerance: 2 }, { shareEdges })
      if (!('doc' in r)) throw new Error(r.error)
      expect(parsePath(r.doc.paths[1].d)[0].nodes.length).toBeLessThan(48)
    }
  })
  it('needs paper.js to combine', () => {
    expect(runCommand(doc, ['a', 'b'], { kind: 'combine', op: 'unite' })).toHaveProperty('error')
  })
})

describe('the Shape builder’s merge', () => {
  it('unites in the first shape’s color, painted where the backmost one was', async () => {
    const inert: unknown = new Proxy(function () {}, {
      get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'canvas' ? undefined : inert),
      apply: () => inert,
    })
    HTMLCanvasElement.prototype.getContext = (() => inert) as unknown as HTMLCanvasElement['getContext']
    const m = await import('paper/dist/paper-core')
    const paper = ((m as unknown as { default?: unknown }).default ?? m) as NonNullable<Parameters<typeof runCommand>[3]>['paper']
    // face, nose, eye: the eye sits on the face, the nose between them in paint order.
    const face: Doc = {
      width: 100,
      height: 100,
      paths: [
        { id: 'face', d: square(0, 0, 60), fill: '#eecc99' },
        { id: 'nose', d: square(25, 25, 10), fill: '#cc6644' },
        { id: 'eye', d: square(5, 5, 10), fill: '#111111' },
      ],
    }
    const r = runCommand(face, ['eye', 'face'], { kind: 'merge', keep: 'face' }, { paper })
    if (!('doc' in r)) throw new Error(r.error)
    expect(r.doc.paths.map((p) => [p.id, p.fill])).toEqual([
      ['face', '#eecc99'],
      ['nose', '#cc6644'],
    ])
    expect(r.selected).toEqual(['face'])
    const eye = runCommand(face, ['eye', 'face'], { kind: 'merge', keep: 'eye' }, { paper })
    expect('doc' in eye && eye.doc.paths.map((p) => [p.id, p.fill])).toEqual([
      ['eye', '#111111'],
      ['nose', '#cc6644'],
    ])
  })
})

describe('flip and duplicate', () => {
  const doc: Doc = { width: 640, height: 640, paths: [{ id: 'a', d: 'M0 0L10 0L0 10Z', fill: '#000000' }] }
  it('flip the selection in place, and copy it a step on, selected', () => {
    const f = runCommand(doc, ['a'], { kind: 'flip', axis: 'h' })
    expect('doc' in f && f.doc.paths[0].d).toBe('M10 0L0 0L10 10Z')
    const r = runCommand(doc, ['a'], { kind: 'duplicate' })
    if (!('doc' in r)) throw new Error(r.error)
    expect(r.doc.paths[1].d).toBe('M10 10L20 10L10 20Z')
    expect(r.selected).toEqual([r.doc.paths[1].id])
  })
  it('need a shape', () => {
    expect(runCommand(doc, [], { kind: 'duplicate' })).toEqual({ error: 'Select a shape first.' })
  })
})
