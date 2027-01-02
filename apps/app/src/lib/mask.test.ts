/** Clip masks (lib/mask.ts), and a drawing with them cropped for its files (maskFlat.ts) on the real paper.js. */
import { beforeAll, describe, expect, it } from 'vitest'
import type PaperNS from 'paper/dist/paper-core'
import { pasteClip, clipOf, flipPaths } from './clipboard'
import { eraseDoc } from './cut'
import { runCommand } from './commands'
import { buildSvg, docFromTrace, groupPaths, ungroupPaths, visiblePaths, type Doc } from './doc'
import { pathsInLasso } from './lasso'
import { boxOfShapes, canMask, hiddenWith, isMask, moveClip, pruneMasks, withCopies, withMasks } from './mask'
import { flattenMasks } from './maskFlat'
import { mirrorDoc } from './mirror'
import { importSvg } from './svgImport'
import { pathBounds, translate } from './transform'

let paper: typeof PaperNS
beforeAll(async () => {
  const inert: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'canvas' ? undefined : inert),
    apply: () => inert,
  })
  HTMLCanvasElement.prototype.getContext = (() => inert) as unknown as HTMLCanvasElement['getContext']
  paper = (await import('paper/dist/paper-core')).default
})

const INKS = { recolor: {}, removed: [] }
const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`
const doc: Doc = {
  width: 100,
  height: 100,
  paths: [
    { id: 'p1', d: rect(0, 0, 60, 60), fill: '#ff0000' },
    { id: 'p2', d: 'M0 50L100 50', fill: '#00ff00', stroke: 4 },
    { id: 'p3', d: rect(20, 20, 60, 60), fill: '#0000ff' },
    { id: 'p4', d: rect(90, 90, 5, 5), fill: '#000000' },
  ],
}
const run = (d: Doc, ids: string[], kind: 'mask' | 'unmask') => {
  const r = runCommand(d, ids, { kind })
  if ('error' in r) throw new Error(r.error)
  return r
}
const masked = () => run(doc, ['p1', 'p2', 'p3'], 'mask')
const box = (d: string) => {
  const b = pathBounds(d)!
  return [b.x, b.y, b.w, b.h].map((v) => Math.round(v * 100) / 100)
}

describe('clip masks', () => {
  it('crops the selection to its top shape, in one group, and isn’t painted', () => {
    const r = masked()
    const mask = r.doc.paths.find((p) => p.id === 'p3')!
    expect(isMask(mask)).toBe(true)
    expect(r.doc.paths.filter((p) => p.group === mask.group).map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    const shown = visiblePaths(r.doc, INKS)
    expect(shown.map((p) => [p.id, p.clip?.masks[0].id])).toEqual([['p1', 'p3'], ['p2', 'p3'], ['p4', undefined]])
    expect(withMasks(r.doc, shown).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4'])
    // The box round it is what shows, not what's cropped away.
    expect(boxOfShapes(r.doc, r.doc.paths.slice(0, 3))).toEqual({ x: 20, y: 20, w: 60, h: 60 })
  })

  it('needs two things, and something with an inside on top', () => {
    expect(canMask(doc, ['p1'])).toBe(false)
    expect(canMask(doc, ['p1', 'p3'])).toBe(true)
    expect(canMask(masked().doc, ['p1', 'p2', 'p3'])).toBe(false)
    expect(runCommand(doc, ['p1'], { kind: 'mask' })).toHaveProperty('error')
    expect(runCommand(doc, ['p1', 'p2'], { kind: 'mask' })).toHaveProperty('error')
  })

  it('takes a whole group on top as the mask, and refuses what it couldn’t give back', () => {
    const word = groupPaths({ ...doc, paths: [doc.paths[0], { ...doc.paths[2], id: 'a' }, { id: 'b', d: rect(5, 5, 5, 5), fill: '#000000' }] }, ['a', 'b'])
    expect(run(word, ['p1', 'a', 'b'], 'mask').doc.paths.filter(isMask).map((p) => p.id)).toEqual(['a', 'b'])
    const withLine = groupPaths({ ...doc, paths: [doc.paths[0], doc.paths[2], { ...doc.paths[1], id: 'l' }] }, ['p3', 'l'])
    expect(runCommand(withLine, ['p1', 'p3', 'l'], { kind: 'mask' })).toHaveProperty('error')
    const maskOnTop = masked().doc
    expect(runCommand({ ...maskOnTop, paths: [doc.paths[3], ...maskOnTop.paths.slice(0, 3)] }, ['p4', 'p1', 'p2', 'p3'], { kind: 'mask' })).toHaveProperty('error')
  })

  it('released, leaves a named group a group', () => {
    const { doc: d } = masked()
    const g = d.paths[0].group!
    const back = run({ ...d, groups: { ...d.groups, [g]: { name: 'Badge' } } }, ['p1'], 'unmask').doc
    expect(back.paths.slice(0, 3).map((p) => [p.group, p.mask])).toEqual([[g, undefined], [g, undefined], [g, undefined]])
  })

  it('moves only the masks in the selection, and nothing when there are none', () => {
    const clip = visiblePaths(masked().doc, INKS)[0].clip!
    expect(moveClip(clip, new Set(['p1']), translate(5, 0))).toBe(clip)
    expect(box(moveClip(clip, new Set(['p3']), translate(5, 0)).masks[0].d)).toEqual([25, 20, 60, 60])
  })

  it('goes, with what it cropped, when the Eraser or Mirror takes all of it', () => {
    const small = run({ ...doc, paths: [{ id: 'art', d: rect(0, 0, 100, 100), fill: '#ff0000' }, { id: 'm', d: rect(80, 10, 10, 10), fill: '#000000' }] }, ['art', 'm'], 'mask').doc
    expect(mirrorDoc(paper, small, { orientation: 'vertical', position: 50, keep: 'start' } as never).paths).toEqual([])
    const erased = eraseDoc(paper, small, ['art', 'm'], [{ x: 78, y: 15 }, { x: 92, y: 15 }], 30)
    expect('doc' in erased && erased.doc.paths).toEqual([])
  })

  it('stays as it is when what it crops is offset', () => {
    const { doc: d } = masked()
    for (const o of [{ by: -3, keep: false }, { by: -3, keep: true }, { by: 3, keep: false }]) {
      const r = runCommand(d, ['p1', 'p3'], { kind: 'offset', join: 'miter', together: true, ...o } as never, { paper } as never)
      if ('error' in r) throw new Error(r.error)
      expect(r.doc.paths.filter(isMask).map((p) => p.d)).toEqual([doc.paths[2].d])
      expect(r.doc.paths.filter((p) => !isMask(p)).length).toBeGreaterThan(2)
    }
  })

  it('is hidden only when all it crops is, so it moves with what shows', () => {
    const { doc: d } = masked()
    expect([...hiddenWith(d, ['p3', 'p1'])]).toEqual(['p1'])
    expect([...hiddenWith(d, ['p1', 'p2'])].sort()).toEqual(['p1', 'p2', 'p3'])
  })

  it('lets the Lasso take only what shows', () => {
    const shown = visiblePaths(masked().doc, INKS)
    const loop = (x: number, y: number, r: number) => [{ x: x - r, y: y - r }, { x: x + r, y: y - r }, { x: x + r, y: y + r }, { x: x - r, y: y + r }]
    expect(pathsInLasso(shown, loop(0, 0, 5))).toEqual([]) // p1's corner, cropped away
    expect(pathsInLasso(shown, loop(60, 60, 5))).toEqual(['p1']) // its corner inside the mask
    expect(pathsInLasso(shown, loop(20, 20, 5))).toEqual(['p1', 'p2']) // the mask's own corner
    // Where a clip's own shapes overlap, it still shows.
    const overlap = { group: 'g1', masks: [{ id: 'm', d: rect(0, 0, 50, 50) + rect(30, 30, 50, 50) }] }
    expect(pathsInLasso([{ id: 'a', d: rect(40, 40, 100, 100), clip: overlap }], loop(40, 40, 2))).toEqual(['a'])
  })

  it('keeps a run of shapes together while a copy is dragged out', () => {
    const { doc: d } = masked()
    const shown = withMasks(d, visiblePaths(d, INKS))
    expect(withCopies(shown, new Set(['p1', 'p2', 'p3']), (p) => p).map((p) => p.id)).toEqual(['p1-was', 'p2-was', 'p1', 'p2', 'p3-was', 'p3', 'p4'])
  })

  it('is a shape again once released, ungrouped, or left with nothing to crop', () => {
    const r = masked()
    const back = run(r.doc, ['p1'], 'unmask')
    expect(back.doc.paths).toEqual(doc.paths)
    expect(back.selected).toEqual(['p1', 'p2', 'p3'])
    expect(visiblePaths(ungroupPaths(r.doc, ['p1', 'p2', 'p3']), INKS).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4'])
    expect(pruneMasks({ ...r.doc, paths: r.doc.paths.slice(2) }).paths.map((p) => p.id)).toEqual(['p4'])
  })

  it('crops a masked group by another mask round it', () => {
    const one = masked().doc
    const two = run({ ...one, paths: [...one.paths, { id: 'p5', d: rect(30, 30, 10, 10), fill: '#123456' }] }, ['p1', 'p2', 'p3', 'p5'], 'mask').doc
    expect(visiblePaths(two, INKS).find((p) => p.id === 'p1')!.clip).toMatchObject({ masks: [{ id: 'p3' }], up: { masks: [{ id: 'p5' }] } })
    expect(flattenMasks(paper, two).paths.map((p) => [p.id, ...box(p.d)])).toEqual([['p4', 90, 90, 5, 5], ['p1', 30, 30, 10, 10]])
  })

  it('goes with a copy of its group, and not with a copy of it alone', () => {
    const { doc: d } = masked()
    const whole = pasteClip(d, clipOf(d, ['p1', 'p2', 'p3'])!)
    expect(whole.doc.paths.filter(isMask)).toHaveLength(2)
    expect(new Set(whole.doc.paths.filter(isMask).map((p) => p.group)).size).toBe(2)
    expect(pasteClip(d, clipOf(d, ['p3'])!).doc.paths.filter(isMask)).toHaveLength(1)
    // Locked, it still comes along.
    expect(pasteClip(d, clipOf(d, ['p1', 'p2'], new Set(['p3']))!).doc.paths.filter(isMask)).toHaveLength(2)
    // Flipped across the middle of what shows.
    expect(box(flipPaths(d, ['p1', 'p2', 'p3'], 'h').paths[0].d)).toEqual([40, 0, 60, 60])
  })

  it('is written as a clip path, and read back as the same mask', () => {
    const { doc: d } = masked()
    const svg = buildSvg(d, INKS)
    expect(svg).toMatch(/<clipPath id="(mask-g\d+)">/)
    expect(svg).not.toContain('#0000ff')
    const back = docFromTrace(importSvg(svg).trace)
    expect(back.paths.filter(isMask).map((p) => box(p.d))).toEqual([[20, 20, 60, 60]])
    expect(visiblePaths(back, INKS).map((p) => !!p.clip)).toEqual([true, true, false])
  })

  it('crops the shapes for a file, a line to the area that shows, or along its length', () => {
    const { doc: d } = masked()
    const flat = flattenMasks(paper, d)
    expect(flat.paths.map((p) => [p.id, p.stroke, ...box(p.d)])).toEqual([
      ['p1', undefined, 20, 20, 40, 40],
      ['p2', undefined, 20, 48, 60, 4],
      ['p4', undefined, 90, 90, 5, 5],
    ])
    const lines = flattenMasks(paper, d, true).paths[1]
    expect([lines.stroke, ...box(lines.d)]).toEqual([4, 20, 50, 60, 0])
    expect(flattenMasks(paper, doc)).toBe(doc)
  })

  it('leaves a shape that shows whole as it was, and drops one that doesn’t show', () => {
    const d = run({ ...doc, paths: [{ id: 'a', d: 'M30 30L50 50', fill: '#111111', stroke: 2 }, { id: 'b', d: rect(0, 0, 5, 5), fill: '#222222' }, doc.paths[2]] }, ['a', 'b', 'p3'], 'mask').doc
    const flat = flattenMasks(paper, d)
    expect(flat.paths).toEqual([d.paths[0]])
  })
})

describe('clip paths in an opened SVG', () => {
  const open = (body: string) => importSvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">${body}</svg>`)
  const masks = (body: string) => docFromTrace(open(body).trace).paths.filter(isMask).map((p) => box(p.d))
  const art = `<path d="${rect(0, 0, 50, 50)}" fill="red"/><path d="${rect(50, 50, 50, 50)}" fill="blue"/>`

  it('become masks, on a group or a shape, by attribute or style', () => {
    const clip = `<clipPath id="c"><circle cx="50" cy="50" r="20"/></clipPath>`
    expect(masks(`${clip}<g clip-path="url(#c)">${art}</g>`)).toEqual([[30, 30, 40, 40]])
    expect(masks(`${clip}<g style="clip-path:url('#c')">${art}</g>`)).toEqual([[30, 30, 40, 40]])
    expect(masks(`${clip}<path clip-path="url(#c)" d="${rect(0, 0, 50, 50)}" fill="red"/>`)).toEqual([[30, 30, 40, 40]])
    expect(open(`${clip}<g clip-path="url(#c)">${art}</g>`).notes).toEqual([])
  })

  it('follow the element’s transform, the clip’s own, and a shape brought in by <use>', () => {
    const defs = `<defs><rect id="r" width="10" height="10"/></defs><clipPath id="c" transform="translate(5 0)"><use xlink:href="#r" x="1" y="2"/></clipPath>`
    expect(masks(`${defs}<g clip-path="url(#c)" transform="scale(2)">${art}</g>`)).toEqual([[12, 4, 20, 20]])
  })

  it('show the whole of overlapping shapes, drawn whichever way', () => {
    const { trace } = open(`<clipPath id="c"><path d="M10 10H60V60H10Z"/><path d="M40 40V80H80V40Z"/></clipPath><g clip-path="url(#c)">${art}</g>`)
    const d = docFromTrace(trace)
    const at = (x: number, y: number) => new paper.CompoundPath({ pathData: d.paths.find(isMask)!.d, insert: false, fillRule: 'nonzero' }).contains(new paper.Point(x, y))
    expect([at(20, 20), at(50, 50), at(70, 70)]).toEqual([true, true, true])
  })

  it('are left out when they crop nothing, and hide everything when empty', () => {
    expect(masks(`<clipPath id="c"><rect width="100" height="100"/></clipPath><g clip-path="url(#c)">${art}</g>`)).toEqual([])
    expect(open(`<clipPath id="c"/><g clip-path="url(#c)">${art}</g><path d="${rect(1, 1, 5, 5)}"/>`).trace.paths).toHaveLength(1)
  })

  it('on a named group make it a group that moves as one, not a layer', () => {
    const d = docFromTrace(open(`<clipPath id="c"><circle cx="50" cy="50" r="20"/></clipPath><g id="Photo" clip-path="url(#c)">${art}</g><path d="M0 0H5V5H0Z"/>`).trace)
    expect(Object.values(d.groups ?? {})).toEqual([{ name: 'Photo' }])
    const all = pasteClip(d, clipOf(d, d.paths.map((p) => p.id))!)
    expect(all.doc.paths.filter(isMask)).toHaveLength(2)
    expect(visiblePaths(all.doc, INKS)).toHaveLength(6)
  })

  it('keep a shape they hide from counting as off the artboard', () => {
    const r = open(`<clipPath id="c"><rect width="50" height="50"/></clipPath><g clip-path="url(#c)">${art}<path d="${rect(500, 0, 10, 10)}"/></g>`)
    expect(r.outside).toBe(0)
  })

  it('that can’t be read leave the shapes whole, and say so', () => {
    for (const clip of ['<clipPath id="c" clipPathUnits="objectBoundingBox"><rect width=".5" height=".5"/></clipPath>', '<clipPath id="c"><text>A</text></clipPath>', '<clipPath id="c"><rect width="100%" height="100%"/></clipPath>']) {
      const r = open(`${clip}<g clip-path="url(#c)">${art}</g>`)
      expect(r.trace.paths).toHaveLength(2)
      expect(r.notes).toEqual(['clip path (drawn unclipped)'])
    }
  })
})
