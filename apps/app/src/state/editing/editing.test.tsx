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
import { useWand } from './useWand'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const square = (id: string, x: number, extra: Partial<DocPath> = {}): DocPath => ({ id, fill: '#ff0000', d: `M${x} 0L${x + 10} 0L${x + 10} 10L${x} 10Z`, ...extra })
const drawing = (...paths: DocPath[]): Doc => ({ width: 100, height: 20, paths })
const three = drawing(square('a', 0), square('b', 20), square('c', 40))

let root: Root
let selection: ReturnType<typeof useSelection>
let shapes: ReturnType<typeof useShapeEdits>
let wand: ReturnType<typeof useWand>
let edits: Edits
let back: () => void
let steps: number
const onEdit = vi.fn()

let art: Set<string> | null = null
function Probe({ traced, tool }: { traced: Doc; tool: Tool }) {
  const [history, setHistory] = useState(() => startHistory(NO_EDITS))
  edits = history.present
  steps = history.past.length
  back = () => setHistory(undo)
  const doc = docOf(edits, traced)
  const shown = visiblePaths(doc, edits.inks)
  const commit = (next: (e: Edits) => Edits, key: string | null = null) => setHistory((h) => push(h, next(h.present), key))
  selection = useSelection({ doc, shown, edits, tool, onEdit })
  wand = useWand(selection, art)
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

  it('picks every shape in a similar color with the Magic wand', () => {
    const colors = drawing(
      square('red', 0, { group: 'g1' }),
      square('blue', 10, { group: 'g1', fill: '#0000ff' }),
      square('brick', 20, { fill: '#e01e10' }),
      square('line', 30, { stroke: 2 }),
      square('rust', 40, { fill: '#c02020' }),
    )
    show(colors, 'wand')
    act(() => wand.onWand('red'))
    // Not its group, and not a red more than 32 off in one channel.
    expect(selection.selectedIds).toEqual(['red', 'brick', 'line'])
    act(() => wand.onWand('blue', 'toggle'))
    expect(selection.selectedIds).toEqual(['red', 'brick', 'line', 'blue'])
    act(() => wand.onWand('brick', 'toggle'))
    expect(selection.selectedIds).toEqual(['blue'])
    act(() => wand.onWand('rust', 'add'))
    act(() => wand.onWand('blue', 'subtract'))
    expect(selection.selectedIds).toEqual(['brick', 'rust'])
    act(() => wand.onWand(null))
    expect(selection.selectedIds).toEqual([])
  })

  it('leaves a sticker’s undrawn background out of the wand’s pick', () => {
    art = new Set(['b', 'c'])
    show(three, 'wand')
    act(() => wand.onWand('b'))
    expect(selection.selectedIds).toEqual(['b', 'c'])
    art = null
  })

  it('boxes shapes on their own with the wand, not their group', () => {
    show(drawing(square('a', 0, { group: 'g1' }), square('b', 20, { group: 'g1' })), 'wand')
    act(() => selection.onMarquee({ x: -1, y: -1, w: 5, h: 15 }, 'set', 'touch'))
    expect(selection.selectedIds).toEqual(['a'])
  })

  it('picks again as the wand’s tolerance changes, but only while its own pick is the selection', () => {
    show(drawing(square('a', 0), square('b', 20, { fill: '#f00000' }), square('c', 40, { fill: '#00ff00' })), 'wand')
    act(() => wand.onWand('a'))
    act(() => wand.setWandTolerance(0))
    expect(selection.selectedIds).toEqual(['a'])
    act(() => wand.setWandTolerance(255))
    expect(selection.selectedIds).toEqual(['a', 'b', 'c'])
    act(() => selection.selectIds(['c']))
    act(() => wand.setWandTolerance(20))
    expect(selection.selectedIds).toEqual(['c'])
  })

  it('leaves locked and hidden shapes out of the wand’s pick, and goes by a replaced color', () => {
    show(drawing(square('a', 0), square('b', 20), square('c', 40, { fill: '#00ff00' })))
    act(() => shapes.editInks((i) => ({ ...i, recolor: { '#00ff00': '#ff0000' } })))
    act(() => shapes.flagShapes('locked', ['b'], true))
    act(() => wand.onWand('a'))
    expect(selection.selectedIds).toEqual(['a', 'c'])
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

  const nodes = (id: string) => (edits.doc ?? three).paths.find((p) => p.id === id)!.d.match(/[MLC]/g)!.length

  it('the Pen adds a node on the selected shape’s outline and removes one it clicks, and draws anywhere else', () => {
    show(three, 'pen')
    expect(shapes.onEditNode({ x: 5, y: 0 }, 1, 'either', selection.onCanvas)).toBe(false)
    act(() => selection.selectIds(['a']))
    act(() => void shapes.onEditNode({ x: 5, y: 0.5 }, 1, 'either', selection.onCanvas))
    expect(edits.doc!.paths[0].d).toBe('M0 0L5 0L10 0L10 10L0 10Z')
    act(() => void shapes.onEditNode({ x: 10, y: 0 }, 1, 'either', selection.onCanvas))
    expect(nodes('a')).toBe(4)
    expect(steps).toBe(2)
    // Another shape's outline, or the middle of this one, is for drawing.
    expect(shapes.onEditNode({ x: 25, y: 0 }, 1, 'either', selection.onCanvas)).toBe(false)
    expect(shapes.onEditNode({ x: 4, y: 6 }, 1, 'either', selection.onCanvas)).toBe(false)
  })

  it('Add node and Delete node work on any shape’s outline and pick it', () => {
    show(three, 'addNode')
    act(() => void shapes.onEditNode({ x: 25, y: 0 }, 1, 'add', selection.onCanvas))
    expect([selection.selectedIds, nodes('b')]).toEqual([['b'], 5])
    // On a node already there, nothing; nor does it pick another shape.
    act(() => void expect(shapes.onEditNode({ x: 20, y: 0 }, 1, 'add', selection.onCanvas)).toBe(false))
    act(() => void shapes.onEditNode({ x: 40, y: 10 }, 1, 'remove', selection.onCanvas))
    expect([selection.selectedIds, nodes('c')]).toEqual([['c'], 3])
    // Inside a shape: it's picked, and its nodes show.
    act(() => void shapes.onEditNode({ x: 5, y: 5 }, 1, 'remove', selection.onCanvas))
    expect([selection.selectedIds, steps]).toEqual([['a'], 2])
  })

  it('leaves an outline under another shape alone, and says what each click did', () => {
    const big = { ...square('big', 0), d: 'M0 0L50 0L50 20L0 20Z' }
    show(drawing(square('a', 20), big), 'deleteNode')
    act(() => void shapes.onEditNode({ x: 30, y: 10 }, 1, 'remove', selection.onCanvas))
    expect([selection.selectedIds, steps, selection.nodeNote]).toEqual([['big'], 0, 'Shape selected: its nodes show.'])
    act(() => void shapes.onEditNode({ x: 50, y: 20 }, 1, 'remove', selection.onCanvas))
    expect([edits.doc!.paths[1].d, selection.nodeNote]).toEqual(['M0 0L50 0L0 20Z', 'Node removed.'])
    // A triangle less a corner has no area: the shape goes.
    act(() => void shapes.onEditNode({ x: 50, y: 0 }, 1, 'remove', selection.onCanvas))
    expect(edits.doc!.paths.map((p) => p.id)).toEqual(['a'])
    // Another tool starts with nothing said.
    show(drawing(square('a', 20), big), 'addNode')
    expect(selection.nodeNote).toBeNull()
  })

  it('the Scissors part a filled shape at the second click, and an edit or another tool drops the first', async () => {
    await import('../../lib/scissors')
    show(three, 'scissors')
    await act(async () => void shapes.onEditNode({ x: 5, y: 0 }, 1, 'cut', selection.onCanvas))
    expect([selection.selectedIds, steps, shapes.cutFrom]).toEqual([['a'], 0, { x: 5, y: 0 }])
    act(() => shapes.dropCut())
    expect([shapes.cutFrom, selection.nodeNote]).toEqual([null, null])
    // So does a second click on it, for a screen with no Esc, and another tool or an edit, saying nothing.
    const start = () => act(async () => void shapes.onEditNode({ x: 5, y: 0 }, 1, 'cut', selection.onCanvas))
    await start()
    await start()
    expect([shapes.cutFrom, selection.nodeNote]).toEqual([null, 'First cut dropped.'])
    await start()
    show(three, 'knife')
    expect([shapes.cutFrom, selection.nodeNote]).toEqual([null, null])
    show(three, 'scissors')
    await start()
    act(() => shapes.editDoc((d) => ({ ...d, paths: [...d.paths].reverse() })))
    expect([shapes.cutFrom, selection.nodeNote]).toEqual([null, null])
    act(() => back())
    expect(steps).toBe(0)
    // The second click may come before the first one's mark has rendered.
    await act(async () => {
      shapes.onEditNode({ x: 5, y: 0 }, 1, 'cut', selection.onCanvas)
      shapes.onEditNode({ x: 5, y: 10 }, 1, 'cut', selection.onCanvas)
    })
    expect([edits.doc!.paths.length, steps, shapes.cutFrom, selection.nodeNote]).toEqual([4, 1, null, 'Cut in two.'])
  })

  it('a node added on a shared edge goes into both shapes, and one where shapes meet stays, saying why', () => {
    show(drawing(square('a', 0), square('b', 10)), 'addNode')
    act(() => selection.selectIds(['a']))
    act(() => void shapes.onEditNode({ x: 10, y: 5 }, 1, 'add', selection.onCanvas))
    expect(edits.doc!.paths.map((p) => p.d)).toEqual(['M0 0L10 0L10 5L10 10L0 10Z', 'M10 0L20 0L20 10L10 10L10 5Z'])
    act(() => void shapes.onEditNode({ x: 10, y: 0 }, 1, 'remove', selection.onCanvas))
    expect([nodes('a'), steps]).toEqual([5, 1])
    expect(selection.nodeNote).toMatch(/where shapes meet/)
    act(() => void shapes.onEditNode({ x: 10, y: 5 }, 1, 'remove', selection.onCanvas))
    expect([nodes('a'), nodes('b'), selection.nodeNote]).toEqual([4, 4, 'Node removed.'])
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
