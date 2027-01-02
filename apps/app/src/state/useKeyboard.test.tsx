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
    viewMode: false,
    ...Object.fromEntries(
      ['startEditing', 'historyStep', 'chooseCleanTool', 'editCleanup', 'applyCrop', 'fixInImage', 'chooseTool', 'chooseViewTool', 'setTool', 'setWorkMode', 'setShortcutsOpen', 'setPicking', 'setRulerPref', 'setCropDraft', 'setBrush', 'setCleanPick', 'setWand', 'setSelectedIds', 'setSelectedNodes', 'groupSelection', 'ungroupSelection', 'arrangeSelection', 'deleteSelection', 'nudge', 'doCommand'].map((k) => [k, fn()]),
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
    press('m') // Mirror: this drawing has lines
    press('k') // Fill: a line trace
    press('q')
    press('Q', { shiftKey: true })
    expect(vi.mocked(w.chooseTool).mock.calls).toEqual([['nodes'], ['lasso'], ['nodeLasso']])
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

  it('duplicates with ⌘/Ctrl D and flips with Shift H and V, only with shapes selected in Edit mode', () => {
    const keys = () => {
      press('d', { metaKey: true })
      press('H', { shiftKey: true })
      press('V', { shiftKey: true })
    }
    const w = workspace({ selectedIds: ['a'] })
    mount(w)
    keys()
    expect(vi.mocked(w.doCommand).mock.calls).toEqual([[{ kind: 'duplicate' }], [{ kind: 'flip', axis: 'h' }], [{ kind: 'flip', axis: 'v' }]])
    for (const other of [workspace(), workspace({ selectedIds: ['a'], workMode: 'trace' })]) {
      mount(other)
      keys()
      expect(other.doCommand).not.toHaveBeenCalled()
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
