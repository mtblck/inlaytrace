// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { docOf, NO_EDITS, visiblePaths, type Doc, type Edits } from '../../lib/doc'
import { push, startHistory, undo } from '../../lib/history'
import { drawnAs, variedOf } from '../../lib/width'
import { lineOf } from '../../lib/widthLine'
import { useSelection } from './useSelection'
import { useShapeEdits } from './useShapeEdits'
import { useWidth } from './useWidth'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const traced: Doc = { width: 200, height: 200, paths: [{ id: 'a', d: 'M10 50L110 50', fill: '#ff0000', stroke: 4, line: { cap: 'butt', dash: [2, 2] }, name: 'Stem' }] }
let root: Root
let doc: Doc
let steps: number
let back: () => void
let w: ReturnType<typeof useWidth>

function Probe() {
  const [history, setHistory] = useState(() => startHistory(NO_EDITS))
  const edits = history.present
  steps = history.past.length
  doc = docOf(edits, traced)
  back = () => setHistory(undo)
  const commit = (next: (e: Edits) => Edits, key: string | null = null) => setHistory((h) => push(h, next(h.present), key))
  const selection = useSelection({ doc, shown: visiblePaths(doc, edits.inks), edits, tool: 'width', onEdit: () => {} })
  const { editDoc } = useShapeEdits({ doc, traced, edits, commit, tool: 'width', selection })
  w = useWidth({ tool: 'width', selection, editDoc })
  return null
}
const change = (f: () => void, done: () => boolean) =>
  act(async () => {
    f()
    for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 10))
  })
const widen = () => change(() => w.onWidth.draw('a', { ...lineOf(doc.paths[0])!, points: [{ sub: 0, at: 0.5, l: 9, r: 3 }] }, 0), () => steps > 0)

beforeEach(() => {
  root = createRoot(document.createElement('div'))
  act(() => root.render(<Probe />))
})
afterEach(() => act(() => root.unmount()))

it('draws the line as its area, in one undo step, and says its dashes are gone', async () => {
  await widen()
  expect(doc.paths[0]).toMatchObject({ id: 'a', fill: '#ff0000', name: 'Stem' })
  expect([doc.paths[0].stroke, doc.paths[0].line, steps]).toEqual([undefined, undefined, 1])
  expect(w.width.point).toMatchObject({ l: 9, r: 3 })
  expect(w.width.note).toMatch(/dashes/)
  act(back)
  expect([doc.paths[0], w.width.point]).toEqual([traced.paths[0], undefined])
})

it('takes a width by number, its sides in proportion, or one side’s', async () => {
  await widen()
  const was = doc.paths[0].d
  await change(() => w.width.set(null, 24), () => doc.paths[0].d !== was)
  expect(w.width.point).toMatchObject({ l: 18, r: 6 })
  const then = doc.paths[0].d
  await change(() => w.width.set('r', 1), () => doc.paths[0].d !== then)
  expect(w.width.point).toMatchObject({ l: 18, r: 1 })
})

it('is a plain line again once its last point goes, or when made even', async () => {
  for (const f of [() => w.width.removePoint(), () => w.width.evenOut()]) {
    await widen()
    expect(variedOf(doc.paths[0])).not.toBeNull()
    await change(f, () => !!doc.paths[0].stroke)
    expect(doc.paths[0]).toEqual({ id: 'a', d: 'M10 50L110 50', fill: '#ff0000', name: 'Stem', stroke: 4, line: { cap: 'butt' } })
  }
})

it('keeps the sides in proportion typed through 0, and the last of numbers typed quickly', async () => {
  await widen()
  await change(() => w.width.set(null, 0), () => w.width.point?.l === 0)
  await change(() => w.width.set(null, 8), () => w.width.point?.l === 6)
  expect(w.width.point).toMatchObject({ l: 6, r: 2 })
  await change(
    () => [1, 12, 120].forEach((n) => w.width.set(null, n)),
    () => w.width.point?.l === 90,
  )
  expect(w.width.point).toMatchObject({ l: 90, r: 30 })
})

it('leaves a line that changed since the drag began as it is, and says so', async () => {
  const from = drawnAs(doc.paths[0])
  await widen()
  const was = doc.paths[0]
  await change(() => w.onWidth.draw('a', { ...lineOf(traced.paths[0])!, points: [{ sub: 0, at: 0.8, l: 5, r: 5 }] }, 0, from), () => /during that drag/.test(w.width.note ?? ''))
  expect([doc.paths[0], w.width.loud]).toEqual([was, true])  // Its stroke alone counts too: the outline is the same, the line isn't.
  expect(drawnAs({ ...traced.paths[0], stroke: 9 })).not.toBe(drawnAs(traced.paths[0]))
})
