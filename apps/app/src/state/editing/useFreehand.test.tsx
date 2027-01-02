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
  free = useFreehand({ tool: 'pencil', selection, editDoc, shareEdges, colour: '#00aa00', width: 3, onEdit: () => {} })
  return null
}
const draw = (...track: Pt[]) => act(async () => void (await free.onPencil(track, 1, 6, selection.onCanvas.filter((p) => selection.selectedIds.includes(p.id)))))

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

it('redraws the selected path along it, unless that’s turned off', async () => {
  const bump = [{ x: 80, y: 50 }, { x: 100, y: 30 }, { x: 120, y: 50 }]
  act(() => selection.selectIds(['a']))
  await draw(...bump)
  expect([doc.paths.length, doc.paths[0].d === traced.paths[0].d, steps]).toEqual([1, false, 1])
  act(() => free.pencil.setRedraws(false))
  await draw(...bump)
  expect([doc.paths.length, steps]).toEqual([2, 2])
})
