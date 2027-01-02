// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { docOf, NO_EDITS, visiblePaths, type Doc, type Edits } from '../../lib/doc'
import { push, startHistory } from '../../lib/history'
import type { Pt } from '../../lib/pathdata'
import { useFreehand } from './useFreehand'
import { useSelection } from './useSelection'
import { useShapeEdits } from './useShapeEdits'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const traced: Doc = { width: 200, height: 200, paths: [{ id: 'a', d: 'M50 50L150 50L150 150L50 150Z', fill: '#ff0000' }] }
let root: Root
let doc: Doc
let steps: number
let image = 'a.png'
let selection: ReturnType<typeof useSelection>
let free: ReturnType<typeof useFreehand>

function Probe() {
  const [history, setHistory] = useState(() => startHistory(NO_EDITS))
  const edits = history.present
  steps = history.past.length
  doc = docOf(edits, traced)
  const commit = (next: (e: Edits) => Edits, key: string | null = null) => setHistory((h) => push(h, next(h.present), key))
  selection = useSelection({ doc, shown: visiblePaths(doc, edits.inks), edits, tool: 'pencil', onEdit: () => {} })
  const { editDoc, shareEdges } = useShapeEdits({ doc, traced, edits, commit, tool: 'pencil', selection })
  free = useFreehand({ tool: 'pencil', image, selection, editDoc, shareEdges, colour: '#00aa00', width: 3, onEdit: () => {} })
  return null
}
const draw = (...track: Pt[]) => act(async () => void (await free.onPencil(track, 1, 6, selection.onCanvas)))
const smooth = (...track: Pt[]) => act(async () => void (await free.onPencil(track, 1, 12, selection.onCanvas, true)))

beforeEach(() => {
  root = createRoot(document.createElement('div'))
  act(() => root.render(<Probe />))
})
afterEach(() => act(() => root.unmount()))

it('draws a line in the color and width in hand, selected, and nothing for a click', async () => {
  await draw({ x: 10, y: 10 }, { x: 10, y: 11 })
  expect(steps).toBe(0)
  await draw({ x: 10, y: 10 }, { x: 40, y: 20 }, { x: 80, y: 10 })
  expect(doc.paths[1]).toMatchObject({ fill: '#00aa00', stroke: 3 })
  expect([selection.selectedIds, steps]).toEqual([[doc.paths[1].id], 1])
})

it('keeps both of two strokes that waited for it to load, and drops one drawn on another image', async () => {
  act(() => selection.selectIds(['a']))
  const go = (...track: Pt[]) => free.onPencil(track, 1, 6, selection.onCanvas)
  await act(async () => void (await Promise.all([go({ x: 80, y: 50 }, { x: 100, y: 30 }, { x: 120, y: 50 }), go({ x: 80, y: 150 }, { x: 100, y: 170 }, { x: 120, y: 150 })])))
  const ys = [...doc.paths[0].d.matchAll(/[\d.]+[ ,]([\d.]+)/g)].map((m) => Number(m[1]))
  expect([Math.min(...ys) < 45, Math.max(...ys) > 155]).toEqual([true, true])
  const late = go({ x: 10, y: 10 }, { x: 40, y: 20 }, { x: 80, y: 10 })
  image = 'b.png'
  act(() => root.render(<Probe />))
  await act(async () => void (await late))
  image = 'a.png'
  expect(doc.paths.length).toBe(1)
})

it('redraws the selected path along it, unless that’s turned off', async () => {
  const bump = [{ x: 80, y: 50 }, { x: 100, y: 30 }, { x: 120, y: 50 }]
  act(() => selection.selectIds(['a']))
  await draw(...bump)
  expect([doc.paths.length, doc.paths[0].d === traced.paths[0].d, steps]).toEqual([1, false, 1])
  act(() => free.pencil.setRedraws(false))
  await draw(...bump)
  expect([doc.paths.length, steps]).toEqual([2, 2])
})

it('smooths the outline it goes along, selects its shape and says what it did', async () => {
  await draw(...Array.from({ length: 30 }, (_, i) => ({ x: 10 + i * 5, y: 20 + (i % 2) * 8 })))
  const wobbly = doc.paths[1].d
  act(() => selection.selectIds([]))
  await smooth({ x: 30, y: 24 }, { x: 130, y: 24 })
  expect([doc.paths[1].d === wobbly, selection.selectedIds, free.pencil.note, steps]).toEqual([false, [doc.paths[1].id], 'Smoothed.', 2])
  await smooth({ x: 30, y: 190 }, { x: 130, y: 190 })
  expect([free.pencil.note, steps]).toEqual(['Start on an outline.', 2])
  await smooth({ x: 60, y: 150 }, { x: 130, y: 150 })
  expect([free.pencil.note, steps]).toEqual(['Nothing to smooth there.', 2])
})

it('smooths a selected shape before the one on top of it, and forgets what it said once a line is drawn', async () => {
  const zigzag = Array.from({ length: 30 }, (_, i) => ({ x: 10 + i * 5, y: 20 + (i % 2) * 8 }))
  await draw(...zigzag)
  act(() => free.pencil.setRedraws(false))
  await draw(...zigzag)
  const [under, over] = doc.paths.slice(1).map((p) => p.d)
  act(() => selection.selectIds([doc.paths[1].id]))
  await smooth({ x: 30, y: 24 }, { x: 130, y: 24 })
  expect([doc.paths[1].d === under, doc.paths[2].d === over, free.pencil.note]).toEqual([false, true, 'Smoothed.'])
  await draw({ x: 20, y: 180 }, { x: 80, y: 190 })
  expect(free.pencil.note).toBeNull()
})
