// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EDIT_TOOLS } from '../components/Workspace'
import { useKeyboard } from './useKeyboard'
import type { Workspace } from './useWorkspace'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A workspace with a drawing open in Edit mode, every action a spy; `over` changes any of it. */
const workspace = (over: Partial<Record<keyof Workspace, unknown>> = {}) => {
  const fn = () => vi.fn()
  return {
    doc: { width: 10, height: 10, paths: [] },
    width: { point: undefined },
    editTools: EDIT_TOOLS(0, false),
    workMode: 'edit',
    tool: 'select',
    settings: { removeBackground: false },
    selectable: [{ id: 'a' }, { id: 'b' }],
    selectedIds: [],
    selectedNodes: [],
    cleanup: [],
    shortcutsOpen: false,
    imageSet: { grid: false },
    picking: null,
    wide: true,
    editView: null,
    edits: {},
    rulerPref: { on: false, guides: true, unit: 'px' },
    ...Object.fromEntries(
      ['startEditing', 'historyStep', 'chooseCleanTool', 'editCleanup', 'applyCrop', 'fixInImage', 'chooseTool', 'chooseViewTool', 'setTool', 'setWorkMode', 'setShortcutsOpen', 'setPicking', 'setRulerPref', 'setCropDraft', 'setBrush', 'setCleanPick', 'setWand', 'setSelectedIds', 'setSelectedNodes', 'groupSelection', 'ungroupSelection', 'arrangeSelection', 'deleteSelection', 'nudge', 'doCommand', 'tryCommand', 'transformAgain', 'setShape', 'setSnapping', 'flagShapes', 'putViewDown'].map((k) => [k, fn()]),
    ),
    ...over,
  } as unknown as Workspace
}

let root: Root
let host: HTMLDivElement
function Keys({ w }: { w: Workspace }) {
  useKeyboard(w)
  return <input aria-label="name" />
}
const mount = (w: Workspace) => act(() => root.render(<Keys w={w} />))
const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('keyboard shortcuts', () => {
  it('undoes and redoes with ⌘/Ctrl Z, Shift for redo', () => {
    const w = workspace()
    mount(w)
    press('z', { metaKey: true })
    press('z', { ctrlKey: true, shiftKey: true })
    expect(vi.mocked(w.historyStep).mock.calls).toEqual([['undo'], ['redo']])
  })

  it('picks a tool by its letter, but not one the rail shows disabled for this drawing', () => {
    const w = workspace({ editTools: EDIT_TOOLS(3, true) })
    mount(w)
    press('a')
    press('o') // Mirror: this drawing has lines
    press('k') // Fill: a line trace
    press('q')
    press('Q', { shiftKey: true })
    expect(vi.mocked(w.chooseTool).mock.calls).toEqual([['nodes'], ['lasso'], ['nodeLasso']])
  })

  it('has Illustrator’s keys for the tools it shares (ADR 0020), as the rail shows them', () => {
    const w = workspace()
    mount(w)
    expect(w.editTools.filter((t) => !t.key).map((t) => t.id)).toEqual(['smooth', 'textPath', 'knife'])
    for (const t of w.editTools.filter((t) => t.key)) {
      vi.mocked(w.chooseTool).mockClear()
      const shift = t.key.startsWith('⇧')
      // Delete node's minus sign is the hyphen key.
      press(shift ? t.key.slice(1) : t.key === '−' ? '-' : t.key.toLowerCase(), { shiftKey: shift })
      expect(vi.mocked(w.chooseTool).mock.calls, t.key).toEqual([[t.id]])
    }
    // M, L and \\ are one tool here, on three of its shapes.
    const kinds: unknown[] = []
    vi.mocked(w.setShape).mockImplementation((s) => void kinds.push(typeof s === 'function' ? s({ kind: 'polygon', radius: 2, sides: 5 }).kind : s))
    for (const k of ['m', 'l', '\\']) press(k)
    expect(kinds).toEqual(['rect', 'ellipse', 'line'])
    // Inlay's old keys draw and erase nothing.
    vi.mocked(w.chooseTool).mockClear()
    press('u')
    press('e')
    expect(w.chooseTool).not.toHaveBeenCalled()
  })

  it('takes the Hand, Zoom and Eyedropper in Edit mode too, and Escape puts them down before it deselects', () => {
    const w = workspace({ selectedIds: ['a'] })
    mount(w)
    for (const k of ['h', 'z', 'i']) press(k)
    expect(vi.mocked(w.chooseViewTool).mock.calls).toEqual([['move'], ['zoom'], ['pick']])
    // Not the Eyedropper with a Pen path half drawn: picking would drop it.
    mount({ ...w, tool: 'pen', penNodes: 3 } as Workspace)
    press('i')
    expect(w.chooseViewTool).toHaveBeenCalledTimes(3)
    mount({ ...w, editView: 'move' } as Workspace)
    press('Escape')
    expect(w.putViewDown).toHaveBeenCalled()
    expect(w.setSelectedIds).not.toHaveBeenCalled()
  })

  it('masks, locks and hides with ⌘/Ctrl 7, 2 and 3, undoes them with Alt, and deselects with Shift A', () => {
    const w = workspace({ selectedIds: ['a'], edits: { locked: ['b'], hidden: ['c'] } })
    mount(w)
    press('7', { metaKey: true, code: 'Digit7' })
    press('¶', { metaKey: true, altKey: true, code: 'Digit7' })
    expect(vi.mocked(w.tryCommand).mock.calls).toEqual([[{ kind: 'mask' }], [{ kind: 'unmask' }]])
    press('2', { metaKey: true, code: 'Digit2' })
    press('™', { metaKey: true, altKey: true, code: 'Digit2' })
    press('3', { ctrlKey: true, code: 'Digit3' })
    press('3', { ctrlKey: true, altKey: true, code: 'Digit3' })
    expect(vi.mocked(w.flagShapes).mock.calls).toEqual([['locked', ['a'], true], ['locked', ['b'], false], ['hidden', ['a'], true], ['hidden', ['c'], false]])
    // AltGr + 2 types a character on many keyboards.
    press('@', { ctrlKey: true, altKey: true, code: 'Digit2' })
    expect(w.flagShapes).toHaveBeenCalledTimes(4)
    // Held down, they act once.
    press('3', { metaKey: true, code: 'Digit3', repeat: true })
    expect(w.flagShapes).toHaveBeenCalledTimes(4)
    press('a', { metaKey: true, shiftKey: true })
    expect(w.setSelectedIds).toHaveBeenLastCalledWith([])
  })

  it('turns smart guides on and off with ⌘/Ctrl U, and the guides with ⌘/Ctrl ; while the rulers show', () => {
    const w = workspace({ rulerPref: { on: true, guides: true, unit: 'px' } })
    mount(w)
    press('u', { metaKey: true })
    const snap = vi.mocked(w.setSnapping).mock.calls[0][0] as (s: object) => object
    expect([snap({ shapes: true }), snap({}), snap({ shapes: false })]).toEqual([{ shapes: false }, { shapes: false }, { shapes: true }])
    press(';', { ctrlKey: true })
    const rulers = vi.mocked(w.setRulerPref).mock.calls[0][0] as (r: object) => object
    expect(rulers({ on: true, guides: true })).toEqual({ on: true, guides: false })
    mount(workspace({ setRulerPref: w.setRulerPref }))
    press(';', { ctrlKey: true })
    expect(w.setRulerPref).toHaveBeenCalledTimes(1)
  })

  it('leaves those keys to the browser with nothing selected, or outside Edit mode', () => {
    for (const w of [workspace(), workspace({ workMode: 'trace', selectedIds: ['a'] })]) {
      mount(w)
      const e = new KeyboardEvent('keydown', { key: '2', code: 'Digit2', metaKey: true, bubbles: true, cancelable: true })
      act(() => void document.body.dispatchEvent(e))
      expect(e.defaultPrevented).toBe(false)
      expect(w.flagShapes).not.toHaveBeenCalled()
    }
  })

  it('picks Add node with + (or =) and Delete node with −, but leaves ⌘ + and ⌘ − to the zoom', () => {
    const w = workspace()
    mount(w)
    press('+', { shiftKey: true })
    press('=')
    press('-')
    press('=', { metaKey: true })
    press('-', { ctrlKey: true })
    expect(vi.mocked(w.chooseTool).mock.calls).toEqual([['addNode'], ['addNode'], ['deleteNode']])
  })

  it('transforms again with ⌘/Ctrl D and flips with Shift H and V, only with shapes selected in Edit mode', () => {
    const keys = () => {
      press('d', { metaKey: true })
      press('H', { shiftKey: true })
      press('V', { shiftKey: true })
    }
    const w = workspace({ selectedIds: ['a'] })
    mount(w)
    keys()
    expect(w.transformAgain).toHaveBeenCalledOnce()
    expect(vi.mocked(w.doCommand).mock.calls).toEqual([[{ kind: 'flip', axis: 'h' }], [{ kind: 'flip', axis: 'v' }]])
    for (const other of [workspace(), workspace({ selectedIds: ['a'], workMode: 'trace' })]) {
      mount(other)
      keys()
      expect(other.doCommand).not.toHaveBeenCalled()
      expect(other.transformAgain).not.toHaveBeenCalled()
      expect(other.chooseTool).not.toHaveBeenCalled()
    }
  })

  it('selects everything with ⌘/Ctrl A, and Escape clears the selection', () => {
    const w = workspace()
    mount(w)
    press('a', { metaKey: true })
    expect(w.setSelectedIds).toHaveBeenCalledWith(['a', 'b'])
    mount({ ...w, selectedIds: ['a'] } as Workspace)
    press('Escape')
    expect(w.setSelectedIds).toHaveBeenLastCalledWith([])
  })

  it('deletes the selection, and nudges it with the arrows (Shift for 10)', () => {
    const w = workspace({ selectedIds: ['a'] })
    mount(w)
    press('Delete')
    press('ArrowRight')
    press('ArrowUp', { shiftKey: true })
    expect(w.deleteSelection).toHaveBeenCalledTimes(1)
    expect(vi.mocked(w.nudge).mock.calls.map((c) => c.slice(0, 2))).toEqual([
      [1, 0],
      [0, -10],
    ])
  })

  it('leaves keys typed into a field alone', () => {
    const w = workspace({ selectedIds: ['a'] })
    mount(w)
    press('Backspace', {}, host.querySelector('input')!)
    press('v', {}, host.querySelector('input')!)
    expect(w.deleteSelection).not.toHaveBeenCalled()
    expect(w.chooseTool).not.toHaveBeenCalled()
  })

  it('keeps Clean up’s own tool keys there, and Keep and Remove only with the background removed', () => {
    const w = workspace({ workMode: 'clean', cleanTool: 'brush' })
    mount(w)
    press('b')
    press('k')
    expect(vi.mocked(w.chooseCleanTool).mock.calls).toEqual([['brush']])
    expect(w.chooseTool).not.toHaveBeenCalled()
  })

  it('leaves the hidden drawing alone while All images is open', () => {
    const w = workspace({ imageSet: { grid: true }, selectedIds: ['a'] })
    mount(w)
    press('Delete')
    press('ArrowLeft')
    press('z', { metaKey: true })
    expect(w.deleteSelection).not.toHaveBeenCalled()
    expect(w.nudge).not.toHaveBeenCalled()
    expect(w.historyStep).not.toHaveBeenCalled()
  })

  it('closes All images with Escape wherever focus is', () => {
    const setGrid = vi.fn()
    mount(workspace({ imageSet: { grid: true, setGrid } }))
    press('Escape')
    expect(setGrid).toHaveBeenCalledWith(false)
  })

  it('leaves All images open for an Escape that closes a dialog over it, or the shortcuts', () => {
    const setGrid = vi.fn()
    const dialog = document.body.appendChild(document.createElement('dialog'))
    dialog.setAttribute('open', '')
    const inside = dialog.appendChild(document.createElement('button'))
    mount(workspace({ imageSet: { grid: true, setGrid } }))
    press('Escape', {}, inside)
    dialog.remove()
    mount(workspace({ imageSet: { grid: true, setGrid }, shortcutsOpen: true }))
    press('Escape')
    expect(setGrid).not.toHaveBeenCalled()
  })
  it('opens the shortcuts with ?', () => {
    const w = workspace()
    mount(w)
    press('?')
    expect(w.setShortcutsOpen).toHaveBeenCalledWith(true)
  })
})
