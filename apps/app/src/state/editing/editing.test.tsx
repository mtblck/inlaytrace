// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tool } from '../../components/Canvas'
import { docOf, NO_EDITS, visiblePaths, type Doc, type DocPath, type Edits } from '../../lib/doc'
import { push, startHistory, undo } from '../../lib/history'
import { pathBounds, translate } from '../../lib/transform'
import { useSelection } from './useSelection'
import { useShapeEdits } from './useShapeEdits'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const square = (id: string, x: number, extra: Partial<DocPath> = {}): DocPath => ({ id, fill: '#ff0000', d: `M${x} 0L${x + 10} 0L${x + 10} 10L${x} 10Z`, ...extra })
const drawing = (...paths: DocPath[]): Doc => ({ width: 100, height: 20, paths })
const three = drawing(square('a', 0), square('b', 20), square('c', 40))

let root: Root
let selection: ReturnType<typeof useSelection>
let shapes: ReturnType<typeof useShapeEdits>
let edits: Edits
let back: () => void
let steps: number
const onEdit = vi.fn()

function Probe({ traced, tool }: { traced: Doc; tool: Tool }) {
  const [history, setHistory] = useState(() => startHistory(NO_EDITS))
  edits = history.present
  steps = history.past.length
  back = () => setHistory(undo)
  const doc = docOf(edits, traced)
  const shown = visiblePaths(doc, edits.inks)
  const commit = (next: (e: Edits) => Edits, key: string | null = null) => setHistory((h) => push(h, next(h.present), key))
  selection = useSelection({ doc, shown, edits, tool, onEdit })
  shapes = useShapeEdits({ doc, traced, edits, commit, tool, selection })
  return null
}
const show = (traced = three, tool: Tool = 'select') => act(() => root.render(<Probe traced={traced} tool={tool} />))
const left = (id: string) => pathBounds(edits.doc!.paths.find((p) => p.id === id)!.d)!.x

beforeEach(() => {
  onEdit.mockClear()
  root = createRoot(document.createElement('div'))
})
afterEach(() => act(() => root.unmount()))

describe('selecting', () => {
  it('sets, adds, takes away and toggles, and opens Edit mode', () => {
    show()
    act(() => selection.select('a'))
    act(() => selection.select('b', 'add'))
    expect(selection.selectedIds).toEqual(['a', 'b'])
    act(() => selection.select('a', 'toggle'))
    act(() => selection.select('c', 'toggle'))
    expect(selection.selectedIds).toEqual(['b', 'c'])
    act(() => selection.select('b', 'subtract'))
    expect(selection.selectedIds).toEqual(['c'])
    expect(onEdit).toHaveBeenCalled()
    act(() => selection.select(null))
    expect(selection.selectedIds).toEqual([])
  })

  it('takes a whole group, and one shape of it by name', () => {
    show(drawing(square('a', 0, { group: 'g1' }), square('b', 20, { group: 'g1' }), square('c', 40)))
    act(() => selection.select('a'))
    expect(selection.selectedIds).toEqual(['a', 'b'])
    act(() => selection.selectIds(['b']))
    expect(selection.selectedIds).toEqual(['b'])
  })

  it('picks one shape inside nested groups with Direct select, and edits the one clicked', () => {
    const nested: Doc = { ...drawing(square('a', 0, { group: 'g2' }), square('b', 20, { group: 'g2' }), square('c', 40, { group: 'g1' })), groups: { g1: {}, g2: { parent: 'g1' } } }
    show(nested)
    act(() => selection.select('b'))
    expect(selection.selectedIds).toEqual(['b', 'a', 'c'])
    show(nested, 'nodes')
    act(() => selection.select('b'))
    expect(selection.selectedIds).toEqual(['b'])
    expect(selection.editing?.id).toBe('b')
  })

  const loop = (x0: number, x1: number) => [{ x: x0, y: -1 }, { x: x1, y: -1 }, { x: x1, y: 11 }, { x: x0, y: 11 }]

  it('lassoes shapes on their own, adding with ⇧ and taking out with ⌥', () => {
    show(drawing(square('a', 0, { group: 'g1' }), square('b', 20, { group: 'g1' }), square('c', 40)), 'lasso')
    act(() => selection.onLasso(loop(-1, 5), 'set'))
    expect(selection.selectedIds).toEqual(['a'])
    act(() => selection.onLasso(loop(18, 55), 'add'))
    expect(selection.selectedIds).toEqual(['a', 'b', 'c'])
    act(() => selection.onLasso(loop(18, 35), 'subtract'))
    expect(selection.selectedIds).toEqual(['a', 'c'])
    act(() => selection.onLasso(loop(70, 80), 'set'))
    expect(selection.selectedIds).toEqual([])
  })

  it('node lassoes one shape’s nodes, staying on it while adding or taking out', () => {
    show(three, 'nodeLasso')
    act(() => selection.onLasso(loop(-1, 5), 'set'))
    expect([selection.selectedIds, selection.selectedNodes.map((r) => r.index)]).toEqual([['a'], [0, 3]])
    // Over b alone: a's nodes stay picked.
    act(() => selection.onLasso(loop(18, 35), 'add'))
    act(() => selection.onLasso(loop(18, 35), 'subtract'))
    expect([selection.selectedIds, selection.selectedNodes.length]).toEqual([['a'], 2])
    act(() => selection.onLasso(loop(5, 35), 'add'))
    expect(selection.selectedNodes).toHaveLength(4)
    act(() => selection.onLasso(loop(-1, 5), 'subtract'))
    expect(selection.selectedNodes.map((r) => r.index)).toEqual([1, 2])
    // A plain loop goes to the other shape, and one round nothing clears the nodes alone.
    act(() => selection.onLasso(loop(18, 35), 'set'))
    expect([selection.selectedIds, selection.selectedNodes.length]).toEqual([['b'], 4])
    act(() => selection.onLasso(loop(70, 80), 'set'))
    expect([selection.selectedIds, selection.selectedNodes]).toEqual([['b'], []])
  })

  it('keeps the edited shape’s picked nodes as another shape is added or taken out', () => {
    show(three, 'nodes')
    act(() => selection.select('a'))
    act(() => selection.selectNodes([{ sub: 0, index: 1 }], 'set'))
    act(() => selection.select('b', 'toggle'))
    act(() => selection.select('b', 'toggle'))
    expect([selection.selectedIds, selection.selectedNodes.length]).toEqual([['a'], 1])
    act(() => selection.select('a', 'toggle'))
    expect([selection.selectedIds, selection.selectedNodes]).toEqual([[], []])
  })

  it('forgets a selection whose shapes a retrace replaced', () => {
    show()
    act(() => selection.select('a'))
    show(drawing(square('new', 0)))
    expect(selection.selectedIds).toEqual([])
    expect(selection.editing).toBeNull()
  })

  it('drops a shape once it is locked or hidden, and it cannot be picked again', () => {
    show()
    act(() => selection.selectIds(['a', 'b']))
    act(() => shapes.flagShapes('locked', ['a'], true))
    expect(selection.selectedIds).toEqual(['b'])
    act(() => selection.select('a'))
    expect(selection.selectedIds).toEqual(['b'])
    act(() => shapes.flagShapes('hidden', ['b'], true))
    expect(selection.selectedIds).toEqual([])
    expect(selection.drawn.map((p) => p.id)).toEqual(['a', 'c'])
  })

  it('keeps only the nodes that are still there after an edit', () => {
    show(three, 'nodes')
    act(() => selection.selectIds(['a']))
    act(() => selection.selectNodes([{ sub: 0, index: 0 }, { sub: 0, index: 9 }], 'set'))
    expect(selection.selectedNodes).toEqual([{ sub: 0, index: 0 }])
  })
})

describe('undo steps', () => {
  it('a drag is one, however many moves it takes, each from where it started', () => {
    show()
    act(() => selection.select('a'))
    for (const x of [1, 2, 3]) act(() => shapes.onTransform(translate(x, 0), 'move'))
    act(() => shapes.onTransform(translate(5, 0), 'end'))
    expect(left('a')).toBeCloseTo(5)
    expect(steps).toBe(1)
    act(() => shapes.onTransform(translate(5, 0), 'end'))
    expect(left('a')).toBeCloseTo(10)
    expect(steps).toBe(2)
    act(() => back())
    expect(left('a')).toBeCloseTo(5)
  })

  it('a held arrow key is one, and the next press another', () => {
    show()
    act(() => selection.select('b'))
    act(() => shapes.nudge(1, 0, false))
    act(() => shapes.nudge(1, 0, true))
    act(() => shapes.nudge(1, 0, true))
    expect(left('b')).toBeCloseTo(23)
    expect(steps).toBe(1)
    act(() => shapes.nudge(1, 0, false))
    expect(steps).toBe(2)
  })

  it('typing a width is one, and passing through a tiny one loses nothing', () => {
    show()
    act(() => selection.select('a'))
    for (const w of [1, 12, 20]) act(() => shapes.setBox('w', w, true))
    act(() => shapes.boxDone())
    expect(pathBounds(edits.doc!.paths[0].d)).toMatchObject({ w: 20, h: 20 })
    expect(steps).toBe(1)
  })

  it('an operation that changes nothing is none', () => {
    show(three, 'nodes')
    act(() => selection.selectIds(['a']))
    act(() => selection.selectNodes([{ sub: 0, index: 0 }], 'set'))
    act(() => shapes.nodeOp('sharpen'))
    expect(steps).toBe(0)
  })

  it('undoing the first edit goes back to the trace', () => {
    show()
    act(() => selection.select('a'))
    act(() => shapes.deleteSelection())
    expect(edits.doc!.paths).toHaveLength(2)
    expect(selection.selectedIds).toEqual([])
    act(() => back())
    expect(edits.doc).toBeNull()
  })
})
