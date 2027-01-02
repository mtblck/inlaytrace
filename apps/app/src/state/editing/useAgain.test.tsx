// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { docOf, NO_EDITS, visiblePaths, type Doc, type Edits } from '../../lib/doc'
import { push, startHistory } from '../../lib/history'
import { pathBounds, translate } from '../../lib/transform'
import type { Tool } from '../../components/Canvas'
import { useCommands } from './useCommands'
import { useSelection } from './useSelection'
import { useShapeEdits } from './useShapeEdits'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const square = (id: string, x: number) => ({ id, fill: '#ff0000', d: `M${x} 0L${x + 10} 0L${x + 10} 10L${x} 10Z` })
const drawing = (): Doc => ({ width: 128, height: 128, paths: [square('a', 0), square('b', 50)] })
let root: Root
let doc: Doc
let steps: number
let selection: ReturnType<typeof useSelection>
let shapes: ReturnType<typeof useShapeEdits>
let commands: ReturnType<typeof useCommands>

function Probe({ traced, tool = 'select' }: { traced: Doc; tool?: Tool }) {
  const [history, setHistory] = useState(() => startHistory(NO_EDITS))
  const edits = history.present
  steps = history.past.length
  doc = docOf(edits, traced)
  const commit = (next: (e: Edits) => Edits, key: string | null = null) => setHistory((h) => push(h, next(h.present), key))
  selection = useSelection({ doc, shown: visiblePaths(doc, edits.inks), edits, tool, onEdit: () => {} })
  shapes = useShapeEdits({ doc, traced, edits, commit, tool, selection })
  const { editDoc, shareEdges, again, remember } = shapes
  commands = useCommands({ doc, selection, editDoc, shareEdges, inks: edits.inks, editing: true, again, remember, onError: vi.fn() })
  return null
}
const first = drawing()
const show = (traced = first, tool: Tool = 'select') => act(() => root.render(<Probe traced={traced} tool={tool} />))
const lefts = () => doc.paths.map((p) => Math.round(pathBounds(p.d)!.x)).sort((a, b) => a - b)
const again = () => act(async () => void (await commands.transformAgain()))

beforeEach(() => {
  root = createRoot(document.createElement('div'))
  show()
  act(() => selection.selectIds(['a']))
})
afterEach(() => act(() => root.unmount()))

it('repeats a drag, on the same shape and on another, each one undo step', async () => {
  act(() => shapes.onTransform(translate(3, 0), 'move'))
  act(() => shapes.onTransform(translate(7, 0), 'end'))
  await again()
  expect([lefts(), steps]).toEqual([[14, 50], 2])
  act(() => selection.selectIds(['b']))
  await again()
  expect(lefts()).toEqual([14, 57])
})

it('repeats a copy, evenly spaced, and with nothing done yet duplicates', async () => {
  expect(shapes.again).toBeNull()
  await again()
  await again()
  expect(lefts()).toEqual([0, 2, 4, 50])
  await act(async () => void (await commands.dropCopy(translate(20, 0))))
  await again()
  expect(lefts()).toEqual([0, 2, 4, 24, 44, 50])
})

it('repeats a turn, a flip, a typed size and a nudge', async () => {
  act(() => shapes.rotateSelection(30))
  expect(shapes.again).toMatchObject({ kind: 'transform' })
  await act(async () => void (await commands.doCommand({ kind: 'flip', axis: 'v' })))
  expect(shapes.again).toEqual({ kind: 'flip', axis: 'v' })
  act(() => selection.selectIds(['b']))
  act(() => shapes.setBox('w', 20, false))
  act(() => shapes.boxDone())
  await again()
  expect(Math.round(pathBounds(doc.paths[1].d)!.w)).toBe(40)
  act(() => shapes.nudge(0, 5, false))
  await again()
  expect(Math.round(pathBounds(doc.paths[1].d)!.y)).toBe(10)
})

it('forgets when nodes are moved or another drawing opens', async () => {
  act(() => shapes.nudge(5, 0, false))
  show(first, 'nodes')
  act(() => shapes.onDragNode({ sub: 0, index: 0 }, 'anchor', { x: 1, y: 1 }, 'end', false))
  expect(shapes.again).toBeNull()
  show()
  act(() => shapes.nudge(5, 0, false))
  expect(shapes.again).not.toBeNull()
  show(drawing())
  expect(shapes.again).toBeNull()
})

it('goes on round one point on another shape, and repeats an align as the move it was', async () => {
  const tri = (id: string, x: number) => ({ id, fill: '#ff0000', d: `M${x} 40L${x + 10} 40L${x} 50Z` })
  show({ width: 128, height: 128, paths: [tri('a', 20), tri('b', 60)] })
  act(() => selection.selectIds(['a']))
  act(() => shapes.rotateSelection(90))
  act(() => selection.selectIds(['b']))
  const start = pathBounds(doc.paths[1].d)!
  for (let i = 0; i < 4; i++) await again()
  const end = pathBounds(doc.paths[1].d)!
  expect([end.x - start.x, end.y - start.y].map((n) => Math.abs(Math.round(n * 100)))).toEqual([0, 0])
  await again()
  act(() => shapes.alignSelection('left'))
  const at = pathBounds(doc.paths[1].d)!
  expect(Math.abs(at.x)).toBeLessThan(0.01)
  await again()
  expect(Math.round(pathBounds(doc.paths[1].d)!.y)).toBe(Math.round(at.y))
  // Typing the place it's at already leaves what there was.
  const was = shapes.again
  act(() => shapes.setBox('x', pathBounds(doc.paths[1].d)!.x, false))
  expect(shapes.again).toEqual(was)
})
