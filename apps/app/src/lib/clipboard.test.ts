import { describe, expect, it } from 'vitest'
import { clipOf, clipOfImported, copyStep, duplicate, flipPaths, pasteClip } from './clipboard'
import { groupMembers, type Doc } from './doc'
import { pathBounds, translate } from './transform'
import { NO_INKS } from './edits'

const square = (x: number, y: number, s: number) => `M${x} ${y}H${x + s}V${y + s}H${x}Z`

const doc: Doc = {
  width: 640,
  height: 640,
  paths: [
    { id: 'bg', d: square(0, 0, 640), fill: '#ffffff' },
    { id: 'a', d: square(10, 10, 20), fill: '#000000', group: 'g1' },
    { id: 'b', d: square(40, 10, 20), fill: '#ff0000', group: 'g1', opacity: 0.5, name: 'Eye' },
    { id: 'top', d: square(300, 300, 20), fill: '#00ff00' },
  ],
  groups: { g1: { name: 'Face' } },
}

describe('duplicate', () => {
  it('copies a shape with a new id, moved, painted just above the original', () => {
    const r = duplicate(doc, ['top'], translate(10, 10))!
    expect(r.doc.paths.map((p) => p.id).slice(0, 4)).toEqual(['bg', 'a', 'b', 'top'])
    const copy = r.doc.paths[4]
    expect(r.selected).toEqual([copy.id])
    expect(copy.id).not.toBe('top')
    expect(pathBounds(copy.d)).toEqual({ x: 310, y: 310, w: 20, h: 20 })
    expect(copy.fill).toBe('#00ff00')
  })

  it('copies a whole group as a new group with its name, style and order', () => {
    const r = duplicate(doc, ['a', 'b'], translate(0, 0))!
    const ids = r.doc.paths.map((p) => p.id)
    expect(ids.slice(0, 3)).toEqual(['bg', 'a', 'b'])
    const [ca, cb] = r.doc.paths.slice(3, 5)
    expect(ids[5]).toBe('top')
    expect(ca.group).toBe(cb.group)
    expect(ca.group).not.toBe('g1')
    expect(r.doc.groups![ca.group!]).toEqual({ name: 'Face' })
    expect(cb).toMatchObject({ opacity: 0.5, name: 'Eye', fill: '#ff0000' })
    expect(groupMembers(r.doc, 'g1')).toEqual(['a', 'b'])
  })

  it('puts a copy of one shape out of a group into that same group', () => {
    const r = duplicate(doc, ['a'], translate(5, 5))!
    const copy = r.doc.paths.find((p) => p.id === r.selected[0])!
    expect(copy.group).toBe('g1')
    expect(r.doc.paths.map((p) => p.id).indexOf(copy.id)).toBe(2)
    expect(Object.keys(r.doc.groups!)).toEqual(['g1'])
  })

  it('keeps a copied group inside the layer it was in, never copying the layer', () => {
    const layered: Doc = { ...doc, groups: { L: { layer: true, name: 'Art' }, g1: { name: 'Face', parent: 'L' } } }
    const r = duplicate(layered, ['a', 'b'], translate(0, 0))!
    const g = r.doc.paths.find((p) => p.id === r.selected[0])!.group!
    expect(r.doc.groups![g]).toEqual({ name: 'Face', parent: 'L' })
    expect(Object.keys(r.doc.groups!)).toHaveLength(3)
  })

  it('steps by about 1.5% of the drawing', () => {
    expect(copyStep({ width: 640, height: 200 })).toBe(10)
    expect(copyStep({ width: 40, height: 40 })).toBe(2)
  })
})

describe('paste', () => {
  it('goes on top, out of groups that are gone, once its originals are deleted', () => {
    const clip = clipOf(doc, ['a'])!
    const without: Doc = { ...doc, paths: doc.paths.filter((p) => p.id !== 'a' && p.id !== 'b'), groups: {} }
    const r = pasteClip(without, clip)
    const last = r.doc.paths[r.doc.paths.length - 1]
    expect(last.id).toBe(r.selected[0])
    expect(last.group).toBeUndefined()
  })

  it('gives new ids each time, so pasting twice makes two shapes', () => {
    const clip = clipOf(doc, ['top'])!
    const once = pasteClip(doc, clip)
    const twice = pasteClip(once.doc, clip)
    expect(new Set(twice.doc.paths.map((p) => p.id)).size).toBe(6)
  })

  it('brings another program’s shapes in centered, scaled to fit, in colors of their own', () => {
    const imported: Doc = { width: 2000, height: 2000, paths: [{ id: 'x', d: square(0, 0, 2000), fill: '#000000' }], groups: { q: { layer: true } } }
    const inks = { ...NO_INKS, removed: ['#000000'] }
    const clip = clipOfImported(doc, imported, inks)!
    expect(clip.box).toEqual({ x: 32, y: 32, w: 576, h: 576 })
    expect(clip.paths[0].fill).not.toBe('#000000')
    expect(clip.groups.q).toEqual({})
  })
})

describe('flip', () => {
  it('mirrors the selection across the middle of its box, which stays put', () => {
    const two: Doc = { width: 100, height: 100, paths: [{ id: 'l', d: square(0, 0, 10), fill: '#000000' }, { id: 'r', d: 'M30 0L50 0L50 30Z', fill: '#000000' }] }
    const h = flipPaths(two, ['l', 'r'], 'h')
    expect(pathBounds(h.paths[0].d)).toEqual({ x: 40, y: 0, w: 10, h: 10 })
    expect(pathBounds(h.paths[1].d)).toEqual({ x: 0, y: 0, w: 20, h: 30 })
    const v = flipPaths(two, ['r'], 'v')
    expect(v.paths[1].d).toContain('30')
    expect(flipPaths(flipPaths(two, ['r'], 'v'), ['r'], 'v').paths[1].d).toBe(two.paths[1].d.replace(/Z$/, 'Z'))
  })
})
