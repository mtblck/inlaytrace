import { describe, expect, it } from 'vitest'
import type { Doc, DocPath } from './doc'
import { cutAtNodes, joinEnds, joinOffer } from './pathEnds'

const draw = (...paths: Partial<DocPath>[]): Doc => ({ width: 100, height: 100, paths: paths.map((p, i) => ({ id: 'abcd'[i], d: '', fill: '#000000', stroke: 2, ...p })) })
const ds = (r: ReturnType<typeof joinEnds>) => {
  if ('error' in r) throw new Error(r.error)
  return r.doc.paths.map((p) => p.d)
}
const at = (...index: number[]) => index.map((i) => ({ sub: 0, index: i }))

describe('cutting a line at its nodes', () => {
  it('opens a closed line at one node, as the same line', () => {
    const r = cutAtNodes(draw({ d: 'M0 0L10 0L10 10L0 10Z', name: 'Box' }), 'a', at(1))
    expect(ds(r)).toEqual(['M10 0L10 10L0 10L0 0L10 0'])
    expect('doc' in r && r.doc.paths[0].name).toBe('Box')
  })
  it('makes a line of each piece, in the same style and group, behind what was in front', () => {
    const r = cutAtNodes(draw({ d: 'M0 0L10 0L10 10L0 10Z', group: 'g1', name: 'Box' }, { d: 'M50 50L60 60' }), 'a', at(3, 1))
    expect(ds(r)).toEqual(['M10 0L10 10L0 10', 'M0 10L0 0L10 0', 'M50 50L60 60'])
    if ('doc' in r) expect(r.doc.paths[1]).toEqual({ id: expect.not.stringMatching(/^[ab]$/), d: 'M0 10L0 0L10 0', fill: '#000000', stroke: 2, group: 'g1' })
  })
  it('keeps the curves on both sides of the cut', () => {
    expect(ds(cutAtNodes(draw({ d: 'M0 0C0 5 5 10 10 10C15 10 20 5 20 0' }), 'a', at(1)))).toEqual(['M0 0C0 5 5 10 10 10', 'M10 10C15 10 20 5 20 0'])
  })
  it('leaves the shape’s other lines with its first piece', () => {
    expect(ds(cutAtNodes(draw({ d: 'M0 0L5 0L10 0M0 50L9 50' }), 'a', at(1)))).toEqual(['M0 0L5 0M0 50L9 50', 'M5 0L10 0'])
  })
  it('says why for an end, no node, or a filled shape', () => {
    const line = draw({ d: 'M0 0L5 0L10 0' })
    expect(cutAtNodes(line, 'a', at(0))).toEqual({ error: expect.stringContaining('end already') })
    expect(cutAtNodes(line, 'a', [])).toEqual({ error: expect.stringContaining('Pick the node') })
    expect(cutAtNodes(draw({ d: 'M0 0L5 0L5 5Z', stroke: undefined }), 'a', at(1))).toEqual({ error: expect.stringContaining('Knife') })
  })
})

describe('joining ends', () => {
  it('closes one line, its touching ends made one node', () => {
    expect(ds(joinEnds(draw({ d: 'M0 0L10 0L10 10' }), ['a']))).toEqual(['M0 0L10 0L10 10Z'])
    expect(ds(joinEnds(draw({ d: 'M0 0L10 0L10 10L0 0.01' }), ['a']))).toEqual(['M0 0L10 0L10 10Z'])
  })
  it('undoes a cut', () => {
    const cut = cutAtNodes(draw({ d: 'M0 0C0 5 5 10 10 10C15 10 20 5 20 0C20 -5 0 -5 0 0Z' }), 'a', at(1))
    if ('error' in cut) throw new Error(cut.error)
    expect(ds(joinEnds(cut.doc, ['a']))).toEqual(['M10 10C15 10 20 5 20 0C20 -5 0 -5 0 0C0 5 5 10 10 10Z'])
  })
  it('makes one line of several, nearest ends first, whichever way each runs, in the front one’s style', () => {
    const r = joinEnds(draw({ d: 'M0 0L10 0', fill: '#ff0000' }, { d: 'M50 0L30 0', fill: '#00ff00' }, { d: 'M20 0L12 0', fill: '#0000ff' }, { d: 'M0 90L1 1' }), ['a', 'b', 'c'])
    expect(ds(r).sort()).toEqual(['M0 90L1 1', 'M50 0L30 0L20 0L12 0L10 0L0 0'].sort())
    if ('doc' in r) expect(r.doc.paths[0]).toMatchObject({ id: 'c', fill: '#0000ff' })
  })
  it('joins the two ends picked, in one line or between two', () => {
    const two = draw({ d: 'M0 0L10 0M0 20L10 20M50 50L60 60L70 50Z' })
    const r = joinEnds(two, ['a'], [{ sub: 0, index: 1 }, { sub: 1, index: 1 }])
    expect(ds(r)).toEqual(['M0 0L10 0L10 20L0 20M50 50L60 60L70 50Z'])
    expect(ds(joinEnds(draw({ d: 'M0 0L10 0L10 10' }), ['a'], at(2, 0)))).toEqual(['M0 0L10 0L10 10Z'])
    expect(joinEnds(draw({ d: 'M0 0L10 0L10 10' }), ['a'], at(0, 1))).toEqual({ error: expect.stringContaining('two loose ends') })
  })
  it('leaves closed lines and filled shapes out of it, and says when nothing is loose', () => {
    const r = joinEnds(draw({ d: 'M0 0L9 0L9 9Z' }, { d: 'M20 0L30 0L30 5' }, { d: 'M40 0L50 0L50 5', stroke: undefined }), ['a', 'b', 'c'])
    expect(ds(r)).toEqual(['M0 0L9 0L9 9Z', 'M20 0L30 0L30 5Z', 'M40 0L50 0L50 5'])
    expect(joinEnds(draw({ d: 'M0 0L9 0L9 9Z' }), ['a'])).toEqual({ error: expect.stringContaining('closed') })
    expect(joinEnds(draw({ d: 'M0 0L9 0' }), ['a'])).toEqual({ error: expect.stringContaining('straight line') })
    expect(joinEnds(draw({ d: 'M0 0L9 0', stroke: undefined }), ['a'])).toHaveProperty('error')
  })
  it('joins hundreds of lines at once', () => {
    const d = Array.from({ length: 300 }, (_, i) => `M${i * 3} 0L${i * 3 + 2} 0`).join('')
    const r = ds(joinEnds({ ...draw({ d }), width: 900 }, ['a']))[0]
    expect(r.match(/M/g)).toHaveLength(1)
    expect(r.match(/L/g)).toHaveLength(599)
  })
  it('joins into the front line that has a loose end, not a closed one in front of it', () => {
    const r = joinEnds(draw({ d: 'M0 0L9 0' }, { d: 'M12 0L20 0' }, { d: 'M50 50L60 50L60 60Z', fill: '#ff0000', stroke: 9 }), ['a', 'b', 'c'])
    expect(ds(r)).toEqual(['M0 0L9 0L12 0L20 0', 'M50 50L60 50L60 60Z'])
    expect('selected' in r && r.selected).toEqual(['b'])
  })
  it('closes pieces that meet all the way around, as they were before a cut', () => {
    const cut = cutAtNodes(draw({ d: 'M0 0L10 0L10 10L0 10Z' }), 'a', at(1, 3))
    if ('error' in cut) throw new Error(cut.error)
    expect(ds(joinEnds(cut.doc, cut.doc.paths.map((p) => p.id)))[0]).toMatch(/^M[^M]*Z$/)
  })
  it('in Direct select, closes the line one picked node is on, and never joins lines nobody picked', () => {
    const three = draw({ d: 'M0 0L9 0L9 9M50 0L60 0M0 90L9 90' })
    expect(ds(joinEnds(three, ['a'], at(0)))).toEqual(['M0 0L9 0L9 9ZM50 0L60 0M0 90L9 90'])
    for (const nodes of [[], at(0, 1, 2)]) expect(joinEnds(three, ['a'], nodes)).toEqual({ error: expect.stringContaining('two loose ends') })
    expect(ds(joinEnds(draw({ d: 'M0 0L9 0L9 9' }), ['a'], []))).toEqual(['M0 0L9 0L9 9Z'])
    expect(joinEnds(draw({ d: 'M0 0L9 0L9 9Z' }), ['a'], at(1))).toEqual({ error: expect.stringContaining('closed') })
  })
  it('opens a closed loop of one node', () => {
    expect(ds(cutAtNodes(draw({ d: 'M0 0C20 20 -20 20 0 0Z' }), 'a', at(0)))).toEqual(['M0 0C20 20 -20 20 0 0'])
  })
  it('offers only what it can do', () => {
    const offer = (d: string, nodes?: { sub: number; index: number }[]) => joinOffer(draw({ d }).paths, nodes)
    expect(offer('M0 0L9 0M0 5L9 5')).toBe('join')
    expect(offer('M0 0L9 0L9 9')).toBe('close')
    expect(offer('M0 0L9 0')).toBeNull()
    expect(offer('M0 0L9 0L9 9Z')).toBeNull()
    expect(joinOffer(draw({ d: 'M0 0L9 0L9 9', stroke: undefined }).paths)).toBeNull()
    // In Direct select, by the nodes picked.
    const two = 'M0 0L9 0L9 9M50 0L60 0'
    expect(offer(two, [])).toBeNull()
    expect(offer(two, at(1))).toBe('close')
    expect(offer(two, at(0, 2))).toBe('close')
    expect(offer(two, [{ sub: 0, index: 2 }, { sub: 1, index: 0 }])).toBe('join')
    expect(offer(two, [{ sub: 0, index: 1 }, { sub: 1, index: 0 }])).toBeNull()
  })
})
