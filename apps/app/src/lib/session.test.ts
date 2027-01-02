import { describe, expect, it } from 'vitest'
import { fromStored, toStored } from './session'
import { checkEdits, checkSettings, checkTitle } from './sessionCheck'
import { settingsFor } from '../engine/presets'
import { buildSvg, flagIds, groupPaths, reserveGroups } from './doc'
import { ownFill, stylePath } from './shapeStyle'

describe('the saved image', () => {
  const file = new Blob(['<svg/>'], { type: 'image/svg+xml' })
  it('is stored as bytes, which Safari’s private windows take, and comes back as the same file', async () => {
    const stored = await toStored({ id: 'a', name: 'logo', file, outside: 'keep' })
    expect(Object.values(stored).some((v) => v instanceof Blob)).toBe(false)
    const back = fromStored(stored)!
    expect(back).toMatchObject({ id: 'a', name: 'logo', outside: 'keep' })
    expect(back.file.type).toBe('image/svg+xml')
    expect(await back.file.text()).toBe('<svg/>')
  })
  it('still opens one stored as a file, and nothing malformed', () => {
    expect(fromStored({ v: 1, id: 'a', name: 'logo', file, outside: 'odd' })).toEqual({ v: 1, id: 'a', name: 'logo', file })
    for (const bad of [undefined, 'x', { v: 1, id: 'a', name: 'logo' }, { v: 2, id: 'a', name: 'logo', file }, { v: 1, id: 'a', name: 'logo', bytes: 'text' }]) expect(fromStored(bad)).toBeNull()
  })
})

describe('restoring a saved session', () => {
  it('fills settings from the preset and keeps only well-typed saved fields', () => {
    expect(checkSettings(null)).toEqual(settingsFor('logo'))
    expect(checkSettings({ preset: 'nope', colors: 3 })).toMatchObject({ preset: 'logo', colors: 3 })
    const s = checkSettings({ preset: 'illustration', colors: 'many', smoothing: 2, shapes: 'weird', merge: { '#ff0000': '#00ff00', bad: '#000000', '#0000ff': 5 } })
    expect(s.preset).toBe('illustration')
    expect(s.colors).toBe(settingsFor('illustration').colors)
    expect(s.smoothing).toBe(2)
    expect(s.shapes).toBe(settingsFor('illustration').shapes)
    expect(s.merge).toEqual({ '#ff0000': '#00ff00' })
    expect(checkSettings({ preset: 'logo', recogniseText: true }).recogniseText).toBe(true)
    // Saved before noisy images were smoothed by themselves: the key is missing, and it starts on.
    expect(checkSettings({ preset: 'logo', smoothShading: false }).autoSmooth).toBe(true)
    expect(checkSettings({ preset: 'logo', autoSmooth: false }).autoSmooth).toBe(false)
    expect(checkSettings({ preset: 'logo', autoSmooth: 'no' }).autoSmooth).toBe(true)
    expect(checkSettings({ preset: 'logo', recogniseText: 'yes' }).recogniseText).toBe(false)
    // 2× set by the guide follows the look; saved before it did, it is as set.
    expect(checkSettings({ preset: 'logo', fineDetail: true }).autoFine).toBe(false)
    expect(checkSettings({ preset: 'logo', fineDetail: true, autoFine: true })).toMatchObject({ fineDetail: true, autoFine: true })
    expect(checkSettings({ preset: 'logo', autoFine: 'yes' }).autoFine).toBe(false)
  })
  it('keeps Tiled for the flat-art looks, which are the ones that offer it', () => {
    expect(checkSettings({ preset: 'logo', shapes: 'tiled' }).shapes).toBe('tiled')
    expect(checkSettings({ preset: 'photo', shapes: 'tiled' }).shapes).toBe('stacked')
    for (const preset of ['pixel', 'lineart', 'centerline']) expect(checkSettings({ preset, shapes: 'tiled' }).shapes).toBe(settingsFor(preset as 'pixel').shapes)
  })
  it('keeps Gradients, and turns them off for a cut-out session saved before they were a setting', () => {
    expect(checkSettings({ preset: 'illustration', shapes: 'cutout' }).gradients).toBe(false)
    expect(checkSettings({ preset: 'illustration', shapes: 'cutout', gradients: true }).gradients).toBe(true)
    expect(checkSettings({ preset: 'illustration', shapes: 'stacked' }).gradients).toBe(settingsFor('illustration').gradients)
    expect(checkSettings({ preset: 'illustration', shapes: 'stacked', gradients: false }).gradients).toBe(false)
  })
  it('keeps Gradients turned off by hand in Logo and Poster, and leaves the tracer to decide in a session saved before it did', () => {
    expect(checkSettings({ preset: 'logo' }).autoGradients).toBe(true)
    expect(checkSettings({ preset: 'logo', autoGradients: false }).autoGradients).toBe(false)
    expect(checkSettings({ preset: 'photo', autoGradients: 'no' }).autoGradients).toBe(true)
  })
  it("keeps Line art's threshold mode: Auto, a level, or Uneven light", () => {
    expect(checkSettings({ preset: 'lineart', threshold: 'auto' }).threshold).toBe('auto')
    expect(checkSettings({ preset: 'lineart', threshold: 90 }).threshold).toBe(90)
    expect(checkSettings({ preset: 'lineart', threshold: null }).threshold).toBeNull()
    expect(checkSettings({ preset: 'lineart', threshold: 'dark' }).threshold).toBe('auto')
    expect(checkSettings({ preset: 'lineart', linesOnly: true }).linesOnly).toBe(true)
    expect(checkSettings({ preset: 'lineart' }).linesOnly).toBe(false)
  })
  it('drops malformed edits rather than letting them into markup or files', () => {
    expect(checkEdits('x')).toEqual({ inks: { recolor: {}, removed: [] }, doc: null, background: null })
    const e = checkEdits({
      inks: { recolor: { '#ff0000': '#00ff00', '#00ff00': 'red"/><script>' }, removed: ['#0000ff', 7] },
      background: 'not a color',
      doc: { width: 10, height: 10, paths: [{ id: 'p1', d: 'M0 0L1 1Z', fill: '#ff0000' }, { id: 2 }] },
    })
    expect(e.inks).toEqual({ recolor: { '#ff0000': '#00ff00' }, removed: ['#0000ff'] })
    expect(e.background).toBeNull()
    expect(e.doc!.paths).toHaveLength(1)
  })

  it('checks each saved shape the way a fresh trace is checked, since it goes into markup as it is', () => {
    const shape = { id: 'p1', d: 'M0 0L1 1Z', fill: '#FF0000' }
    const e = checkEdits({
      doc: {
        width: 10,
        height: 10,
        paths: [shape, { ...shape, id: 'p2', d: 'M0 0"/><script>alert(1)</script><path d="' }, { ...shape, id: 'p3', fill: 'red" onload="x' }, { ...shape, id: 'p"4' }],
      },
    })
    expect(e.doc!.paths.map((p) => [p.id, p.fill])).toEqual([['p1', '#ff0000']])
  })
})

it('keeps the widths of a line of varying width', () => {
  const varied = { line: 'M10 50L110 50', stroke: 4, points: [{ sub: 0, at: 0.5, l: 12, r: 6 }], of: 'x' }
  const saved = { doc: { width: 200, height: 100, paths: [{ id: 'p1', d: 'M0 0L1 0L1 1Z', fill: '#000000', varied }] } }
  expect(checkEdits(JSON.parse(JSON.stringify(saved))).doc!.paths[0].varied).toEqual(varied)
})

describe('groups in a saved session', () => {
  it('keep their ids, drop malformed ones, and new groups get fresh ids', () => {
    const saved = {
      inks: { recolor: {}, removed: [] },
      background: null,
      doc: {
        width: 10,
        height: 10,
        paths: [
          { id: 'p1', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: 'g7' },
          { id: 'p2', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: 'g7' },
          { id: 'p3', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: '"><script>' },
          { id: 'p4', d: 'M0 0L1 0L1 1Z', fill: '#000000' },
        ],
      },
    }
    const doc = checkEdits(saved).doc!
    expect(doc.paths.map((p) => p.group)).toEqual(['g7', 'g7', undefined, undefined])
    reserveGroups(doc)
    const regrouped = groupPaths(doc, ['p3', 'p4'])
    expect(regrouped.paths.find((p) => p.id === 'p3')!.group).not.toBe('g7')
    expect(Number(regrouped.paths.find((p) => p.id === 'p3')!.group!.slice(1))).toBeGreaterThan(7)
  })

  it('keep a clip mask of their own, and drop one that isn’t', () => {
    const d = 'M0 0L1 0L1 1Z'
    const paths = [
      { id: 'p1', d, fill: '#000000', group: 'g7', mask: 'g7' },
      { id: 'p2', d, fill: '#000000', group: 'g7', mask: 'g8' },
      { id: 'p3', d, fill: '#000000', mask: 'g7' },
      { id: 'p4', d, fill: '#000000', group: '"><script>', mask: '"><script>' },
    ]
    const doc = checkEdits({ inks: { recolor: {}, removed: [] }, background: null, doc: { width: 10, height: 10, paths } }).doc!
    expect(doc.paths.map((p) => p.mask)).toEqual(['g7', undefined, undefined, undefined])
  })

  it('a group left with one shape exports as just that shape', () => {
    const doc = checkEdits({ inks: { recolor: {}, removed: [] }, background: null, doc: { width: 10, height: 10, paths: [{ id: 'p1', d: 'M0 0L1 0L1 1Z', fill: '#000000', group: 'g3' }] } }).doc!
    expect(buildSvg(doc)).not.toContain('<g')
  })

  it('keeps a clean-up list, and drops one with anything in it that isn’t ours', () => {
    const base = { inks: { recolor: {}, removed: [] }, background: null, doc: null }
    const cleanup = [{ kind: 'crop', x: 0.1, y: 0.2, width: 0.5, height: 0.5 }, { kind: 'threshold', level: 120 }]
    expect(checkEdits({ ...base, cleanup }).cleanup).toEqual(cleanup)
    expect(checkEdits({ ...base, cleanup: [...cleanup, { kind: 'script', src: 'x' }] })).not.toHaveProperty('cleanup')
    expect(checkEdits({ ...base, cleanup: [] })).not.toHaveProperty('cleanup')
  })

  it('keeps hidden and locked shapes and each shape’s opacity (#209), and they export as usual', () => {
    const base = { inks: { recolor: {}, removed: [] }, background: null }
    const doc = { width: 10, height: 10, paths: [{ id: 'p1', d: 'M0 0L1 0L1 1Z', fill: '#000000', opacity: 0.5 }, { id: 'p2', d: 'M0 0L2 0L2 2Z', fill: '#ff0000', opacity: 7 }] }
    const e = checkEdits({ ...base, doc, hidden: ['p1', 'p1', '<bad>', 3, 'p9'], locked: ['p2'] })
    expect(e.hidden).toEqual(['p1'])
    expect(e.locked).toEqual(['p2'])
    expect(e.doc!.paths[0].opacity).toBe(0.5)
    expect(e.doc!.paths[1]).not.toHaveProperty('opacity')
    // Hidden is editing state: the export still has both shapes, the first see-through.
    const svg = buildSvg(e.doc!)
    expect(svg.match(/<path/g)).toHaveLength(2)
    expect(svg).toContain('fill="#000000" opacity="0.5"')
    expect(checkEdits({ ...base, doc: null, hidden: [], locked: 'p1' })).not.toHaveProperty('hidden')
    expect(checkEdits({ ...base, doc: null, locked: 'p1' })).not.toHaveProperty('locked')
  })

  it('gives a shape its own fill, stepping off a color that has been replaced or removed', () => {
    const inks = { recolor: { '#ff0000': '#0000ff' }, removed: ['#00ff00'] }
    expect(ownFill('#123456', inks)).toBe('#123456')
    expect(ownFill('#ff0000', inks)).toBe('#ff0001')
    expect(ownFill('#00ff00', inks)).toBe('#00ff01')
    expect(ownFill('#0000ff', { recolor: { '#0000ff': '#000000' }, removed: [] })).toBe('#0000fe')
  })

  it('styles a shape: fill out of its ink, outline on and off, opacity back to full drops the field', () => {
    const p = { id: 'p1', d: 'M0 0L1 0L1 1Z', fill: '#000000', gradient: { kind: 'linear' } } as unknown as Parameters<typeof stylePath>[0]
    const filled = stylePath(p, { fill: '#AABBCC' }, { recolor: {}, removed: [] })
    expect(filled).toEqual({ id: 'p1', d: 'M0 0L1 0L1 1Z', fill: '#aabbcc' })
    const outlined = stylePath(filled, { stroke: 3, opacity: 0.4 }, { recolor: {}, removed: [] })
    expect(outlined).toMatchObject({ stroke: 3, opacity: 0.4 })
    const back = stylePath(outlined, { stroke: null, opacity: 1 }, { recolor: {}, removed: [] })
    expect(back).toEqual(filled)
  })

  it('flags just the shapes asked for, and only shapes that exist', () => {
    const doc = { width: 10, height: 10, paths: [{ id: 'a', d: 'M0 0Z', fill: '#000000', group: 'g1' }, { id: 'b', d: 'M0 0Z', fill: '#000000', group: 'g1' }, { id: 'c', d: 'M0 0Z', fill: '#000000' }] }
    expect(flagIds(doc, [], ['a'], true).sort()).toEqual(['a'])
    expect(flagIds(doc, ['a', 'b', 'c', 'gone'], ['a', 'b'], false)).toEqual(['c'])
    expect(flagIds(doc, ['gone'], ['c'], true)).toEqual(['c'])
  })
})

describe('a saved name for the image', () => {
  it('comes back made safe, or not at all', () => {
    expect(checkTitle('Shop-sign-v2')).toBe('Shop-sign-v2')
    expect(checkTitle('<script>x</script>.svg')).toBe('script-x-script')
    expect(checkTitle('')).toBeNull()
    expect(checkTitle(42)).toBeNull()
    expect(checkTitle(undefined)).toBeNull()
  })
})
