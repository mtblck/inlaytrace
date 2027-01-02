import { describe, expect, it } from 'vitest'
import { counted, parseTrace, statsOf } from './svg'
import {
  arrange,
  groupPaths,
  ungroupPaths,
  ancestry,
  checkGroups,
  dissolveGroup,
  groupMembers,
  nameOfSvgId,
  renameGroup,
  renamePath,
  svgIdOf,
  withGroups,
  type Doc,
  buildSvg,
  deletePath,
  docFromTrace,
  inksOf,
  NO_INKS,
  recolorInk,
  removeInk,
  replacePath,
  restoreInk,
  visiblePaths,
  isLineTrace,
} from './doc'
import { layerFiles } from './layerFiles'
import { hasEdits, NO_EDITS } from './edits'
import { HISTORY_LIMIT, push, redo, startHistory, undo } from './history'

const RAW = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32">
<path d="M0,0L64,0L64,32L0,32Z" fill="#FAFAF5"/>
<path d="M4,4C8,4,8,8,4,8Z" fill="#DC3C1E"/>
<path d="M20,4L24,4L24,8Z" fill="#dc3c1e" transform="translate(1,2)"/>
</svg>`

const doc = docFromTrace(parseTrace(RAW))

describe('document', () => {
  it('gives every path an id and bakes transforms in', () => {
    expect(new Set(doc.paths.map((p) => p.id)).size).toBe(3)
    expect(doc.paths.every((p) => /^p\d+$/.test(p.id))).toBe(true)
    expect(doc.paths[2].d).toBe('M21 6L25 6L25 10Z')
  })

  it('counts inks, most used first', () => {
    expect(inksOf(doc)).toEqual([
      { hex: '#dc3c1e', count: 2 },
      { hex: '#fafaf5', count: 1 },
    ])
  })

  it('adds a viewBox so the output scales', () => {
    expect(buildSvg(doc)).toContain('viewBox="0 0 64 32"')
  })

  it('never writes markup from an unchecked d, fill or id', () => {
    const evil = {
      ...doc,
      paths: [
        { id: 'p1', d: 'M0 0Z"/><script>', fill: '#000000' },
        { id: 'x" onload="', d: 'M0 0L1 1Z', fill: '#000000' },
        { id: 'p3', d: 'M0 0L1 1Z', fill: '#000000' },
      ],
    }
    const svg = buildSvg(evil, { recolor: { '#000000': 'red;}' }, removed: [] })
    expect(svg).not.toContain('script')
    expect(svg).not.toContain('onload')
    expect(statsOf(svg).paths).toBe(1)
    expect(svg).toContain('fill="#000000"') // invalid recolour ignored
  })
})

describe('remove and replace', () => {
  it('recolors without reordering paths', () => {
    const svg = buildSvg(doc, recolorInk(NO_INKS, '#dc3c1e', '#0000FF'))
    expect(svg.match(/#0000ff/g)).toHaveLength(2)
    expect(svg.indexOf('M4,4')).toBeLessThan(svg.indexOf('M21'))
  })

  it('removing the background leaves nothing behind the shapes', () => {
    const svg = buildSvg(doc, removeInk(NO_INKS, '#fafaf5'))
    expect(svg).not.toContain('#fafaf5')
    expect(statsOf(svg).paths).toBe(2)
    // No background rect, style or fill on the root: transparent in any viewer.
    expect(svg).not.toMatch(/<rect|style=|<svg[^>]*fill=/)
  })

  it('replace with transparent is the same as remove', () => {
    expect(recolorInk(NO_INKS, '#fafaf5', null)).toEqual(removeInk(NO_INKS, '#fafaf5'))
  })

  it('replacing a removed ink brings it back in the new color', () => {
    const inks = recolorInk(removeInk(NO_INKS, '#fafaf5'), '#fafaf5', '#ffffff')
    expect(inks.removed).toEqual([])
    expect(visiblePaths(doc, inks)[0].fill).toBe('#ffffff')
  })

  it('restore undoes both a replace and a remove', () => {
    const inks = removeInk(recolorInk(NO_INKS, '#dc3c1e', '#000000'), '#fafaf5')
    expect(restoreInk(restoreInk(inks, '#dc3c1e'), '#fafaf5')).toEqual(NO_INKS)
  })

  it('writes one layer per remaining ink, named by its shown color', () => {
    const files = layerFiles(doc, removeInk(recolorInk(NO_INKS, '#fafaf5', '#ffffff'), '#dc3c1e'), 'logo')
    expect(files.map((f) => f.name)).toEqual(['logo-01-ffffff.svg'])
    expect(files[0].svg).toContain('fill="#ffffff"')
  })
})

describe('background', () => {
  it('sits behind every shape and is the first element', () => {
    const svg = buildSvg(doc, NO_INKS, undefined, '#FFAA00')
    expect(svg.indexOf('<rect')).toBeLessThan(svg.indexOf('<path'))
    expect(svg).toContain('<rect width="64" height="32" fill="#ffaa00"/>')
  })

  it('is left out when transparent, and malformed colors are ignored', () => {
    expect(buildSvg(doc)).not.toContain('<rect')
    expect(buildSvg(doc, NO_INKS, undefined, 'red;}')).not.toContain('<rect')
  })

  it('is its own layer in the zip, first', () => {
    const files = layerFiles(doc, NO_INKS, 'logo', '#ffffff')
    expect(files[0].name).toBe('logo-00-background-ffffff.svg')
    expect(files[0].svg).toContain('<rect')
    expect(files[0].svg).not.toContain('<path')
    expect(files.slice(1).every((f) => !f.svg.includes('<rect'))).toBe(true)
  })
})

describe('geometry edits', () => {
  it('replace and delete touch only the named path', () => {
    const id = doc.paths[1].id
    const next = replacePath(doc, id, 'M0 0L2 2Z')
    expect(next.paths[1].d).toBe('M0 0L2 2Z')
    expect(next.paths[0]).toBe(doc.paths[0])
    expect(deletePath(next, id).paths.map((p) => p.id)).toEqual([doc.paths[0].id, doc.paths[2].id])
  })
})

describe('undo and redo', () => {
  it('steps back and forward through snapshots', () => {
    let h = startHistory('a')
    h = push(h, 'b')
    h = push(h, 'c')
    h = undo(h)
    expect(h.present).toBe('b')
    h = undo(h)
    expect(h.present).toBe('a')
    h = undo(h) // nothing further back
    expect(h.present).toBe('a')
    h = redo(redo(h))
    expect(h.present).toBe('c')
  })

  it('a new edit after undo drops the redo branch', () => {
    let h = push(push(startHistory(1), 2), 3)
    h = push(undo(h), 4)
    expect(h.future).toEqual([])
    expect(redo(h).present).toBe(4)
  })

  it('coalesces a burst of same-keyed edits into one step', () => {
    let h = startHistory(0)
    for (let i = 1; i <= 30; i++) h = push(h, i, 'drag-1')
    expect(h.present).toBe(30)
    expect(undo(h).present).toBe(0)
    // A new key starts a new step.
    h = push(h, 31, 'drag-2')
    expect(undo(h).present).toBe(30)
  })

  it('caps the stack', () => {
    let h = startHistory(0)
    for (let i = 1; i <= HISTORY_LIMIT + 50; i++) h = push(h, i)
    expect(h.past).toHaveLength(HISTORY_LIMIT)
    for (let i = 0; i < 500; i++) h = undo(h)
    expect(h.present).toBe(50)
  })
})

describe('centerline strokes', () => {
  const t = parseTrace('<svg width="10" height="10"><path d="M1 1L9 9" fill="none" stroke="#123456" stroke-width="2.5"/></svg>')
  it('export as round-capped strokes, and recolor like any ink', () => {
    const doc = docFromTrace(t)
    expect(buildSvg(doc)).toContain('<path d="M1 1L9 9" fill="none" stroke="#123456" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>')
    expect(buildSvg(doc, { recolor: { '#123456': '#ff0000' }, removed: [] })).toContain('stroke="#ff0000"')
    expect(inksOf(doc)).toEqual([{ hex: '#123456', count: 1 }])
  })
})

describe('groups and paint order', () => {
  const doc = (ids: string): Doc => ({ width: 10, height: 10, paths: ids.split('').map((id) => ({ id, d: 'M0 0L1 0L1 1Z', fill: '#000000' })) })
  const order = (d: Doc) => d.paths.map((p) => p.id).join('')

  it('group gathers the members where the topmost was, and selecting one selects all', () => {
    const g = groupPaths(doc('abcde'), ['b', 'd'])
    expect(order(g)).toBe('acbde')
    expect(new Set(g.paths.filter((p) => p.group).map((p) => p.group)).size).toBe(1)
    expect(withGroups(g, ['b']).sort()).toEqual(['b', 'd'])
    expect(order(ungroupPaths(g, ['d']))).toBe('acbde')
    expect(ungroupPaths(g, ['d']).paths.every((p) => !p.group)).toBe(true)
  })

  it('exports a group as a <g> around its paths, in paint order', () => {
    const svg = buildSvg(groupPaths(doc('abc'), ['a', 'b']))
    expect(svg).toMatch(/<g id="g\d+">\n {2}<path[^>]*\/>\n {2}<path[^>]*\/>\n<\/g>\n<path/)
  })

  it('moves paths forward, backward, to the front and to the back', () => {
    expect(order(arrange(doc('abcde'), ['b'], 'forward'))).toBe('acbde')
    expect(order(arrange(doc('abcde'), ['b', 'c'], 'forward'))).toBe('adbce') // a run moves as one
    expect(order(arrange(doc('abcde'), ['d'], 'backward'))).toBe('abdce')
    expect(order(arrange(doc('abcde'), ['b', 'd'], 'front'))).toBe('acebd')
    expect(order(arrange(doc('abcde'), ['b', 'd'], 'back'))).toBe('bdace')
    expect(order(arrange(doc('abcde'), ['e'], 'forward'))).toBe('abcde') // already on top
  })

  it('groups a group with a shape as a group inside a group, and ungroups one level at a time', () => {
    const inner = groupPaths(doc('abcde'), ['b', 'c']) // a [b c] d e
    const outer = groupPaths(inner, ['b', 'e']) // a d [[b c] e]
    expect(order(outer)).toBe('adbce')
    const [gb, ge] = [outer.paths.find((p) => p.id === 'b')!.group!, outer.paths.find((p) => p.id === 'e')!.group!]
    expect(gb).not.toBe(ge)
    expect(outer.groups![gb].parent).toBe(ge)
    expect(withGroups(outer, ['c']).sort()).toEqual(['b', 'c', 'e'])
    expect(groupMembers(outer, ge).sort()).toEqual(['b', 'c', 'e'])
    expect(groupPaths(outer, ['b', 'e'])).toBe(outer) // already one group
    expect(buildSvg(outer)).toMatch(/<g id="g\d+">\n {2}<g id="g\d+">\n {4}<path[^>]*\/>\n {4}<path[^>]*\/>\n {2}<\/g>\n {2}<path[^>]*\/>\n<\/g>/)
    const once = ungroupPaths(outer, ['e'])
    expect(withGroups(once, ['c']).sort()).toEqual(['b', 'c']) // the inner group comes out whole
    expect(withGroups(once, ['e'])).toEqual(['e'])
    expect(arrange(outer, ['a'], 'forward').paths.map((p) => p.id).join('')).toBe('dabce')
    expect(order(arrange(outer, ['a'], 'front'))).toBe('dbcea')
  })

  it('a layer holds groups and shapes without selecting as one, and names are written as ids', () => {
    const d: Doc = {
      width: 10,
      height: 10,
      paths: [
        { id: 'a', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: 'g1', name: 'Sun & "moon"' },
        { id: 'b', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: 'g2' },
        { id: 'c', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: 'g2' },
        { id: 'e', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: 'g3' },
      ],
      groups: { g1: { name: 'Layer 1', layer: true }, g2: { parent: 'g1' }, g3: { name: 'Layer 1', layer: true } },
    }
    expect(withGroups(d, ['a'])).toEqual(['a'])
    expect(withGroups(d, ['b']).sort()).toEqual(['b', 'c'])
    const tree = ancestry(d)
    expect([tree.layer('g2'), tree.unit('g2'), tree.unit('g1'), tree.isLayer('g1'), tree.isLayer('g2')]).toEqual(['g1', 'g2', undefined, true, false])
    const svg = buildSvg(d)
    expect(svg).toContain('<g id="Layer_x20_1" data-name="Layer 1">')
    expect(svg).toContain('<g id="Layer_x20_1_2" data-name="Layer 1">') // a second layer of the same name, its id still its own
    expect(svg).toContain('data-name="Sun &amp; &quot;moon&quot;"')
    expect(nameOfSvgId('Layer_x20_1')).toBe('Layer 1')
    // The second layer's one shape has an id, so an optimizer can't fold the layer into it.
    expect(svg).toMatch(/<g id="Layer_x20_1_2" data-name="Layer 1">\n {2}<path id="shape1"/)
    expect(nameOfSvgId(svgIdOf('1 día ☀'))).toBe('1 día ☀')
    // Grouping two shapes of a layer keeps the group in that layer; a new shape lands in the layer under it.
    const g = groupPaths(d, ['a', 'b'])
    const made = g.paths.find((p) => p.id === 'a')!.group!
    expect(g.groups![made].parent).toBe('g1')
    expect(renameGroup(d, 'g2', '  Peaks\n ').groups!.g2).toEqual({ parent: 'g1', name: 'Peaks' })
    expect(renamePath(d, 'a', '').paths[0].name).toBeUndefined()
    expect(dissolveGroup(d, 'g2').paths.map((p) => p.group)).toEqual(['g1', 'g1', 'g1', 'g3'])
    expect(checkGroups({ g1: { name: '<b>x', parent: 'g1', layer: true }, bad: {}, g9: {} }, d.paths)).toEqual({ g1: { name: '<b>x', layer: true } })
  })

  it('moves a group as one, and steps past a whole group', () => {
    const g = groupPaths(doc('abcde'), ['b', 'c']) // a [b c] d e
    expect(order(arrange(g, ['b'], 'forward'))).toBe('adbce')
    expect(order(arrange(g, ['d'], 'backward'))).toBe('adbce') // past the whole group, not into it
    expect(order(arrange(g, ['a'], 'forward'))).toBe('bcade')
  })
})

describe('what opening another image would lose', () => {
  it('counts every kind of edit, not only shape edits', () => {
    expect(hasEdits(NO_EDITS)).toBe(false)
    expect(hasEdits({ ...NO_EDITS, doc })).toBe(true)
    expect(hasEdits({ ...NO_EDITS, inks: { recolor: { '#dc3c1e': '#000000' }, removed: [] } })).toBe(true)
    expect(hasEdits({ ...NO_EDITS, inks: { recolor: {}, removed: ['#dc3c1e'] } })).toBe(true)
    expect(hasEdits({ ...NO_EDITS, background: '#ffffff' })).toBe(true)
    expect(hasEdits({ ...NO_EDITS, cleanup: [{ kind: 'rotate', turns: 1 } as never] })).toBe(true)
    expect(hasEdits({ ...NO_EDITS, hidden: ['p1'] })).toBe(true)
    expect(hasEdits({ ...NO_EDITS, cleanup: [], hidden: [], locked: [], sticker: null })).toBe(false)
  })
})

describe('a trace drawn in lines', () => {
  const lines = (n: number, fills: number): Doc => ({
    ...doc,
    paths: [...Array.from({ length: n }, (_, i) => ({ ...doc.paths[0], id: `l${i}`, stroke: 1.6 })), ...Array.from({ length: fills }, (_, i) => ({ ...doc.paths[0], id: `f${i}` }))],
  })
  it('is mostly lines; a lone hairline in a filled trace is not one', () => {
    expect(isLineTrace(lines(1, 40))).toBe(false)
    expect(isLineTrace(lines(30, 2))).toBe(true)
    expect(isLineTrace(lines(0, 3))).toBe(false)
  })
  it('counts in words', () => {
    expect(counted(1, 'path')).toBe('1 path')
    expect(counted(2762, 'path')).toBe('2,762 paths')
  })
})
