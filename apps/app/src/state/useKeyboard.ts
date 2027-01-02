/** Every keyboard shortcut. The list the shortcuts panel shows is in components/Shortcuts.tsx: keep them in step. */
import { useEffect, useRef } from 'react'
import { addOp, BRUSH_MAX, BRUSH_MIN } from '../lib/cleanup'
import type { CleanTool } from '../components/CleanUp'
import { allRefs } from '../lib/transform'
import { editsNodes, picksShapes, type Tool } from '../components/canvas/types'
import type { ShapeKind } from '../lib/draw'
import { isTextField } from '../lib/keys'
import { isSingleKey, singleKeysOn } from '../lib/singleKeys'
import type { Workspace } from './useWorkspace'

/** Clean up's tool keys. */
const CLEAN_KEYS = { c: 'crop', l: 'straighten', b: 'brush', e: 'eraser', d: 'despeckle', j: 'heal', g: 'fill', w: 'wand', k: 'keep', r: 'remove', t: 'detail', y: 'plain' } as const satisfies Record<string, CleanTool>

/**
 * Edit mode's tool keys: Illustrator's, where it has the tool (ADR 0020). M, L and \\ are its Rectangle, Ellipse and
 * Line, which are one tool here. Keep `key` in Workspace.tsx's EDIT_TOOLS in step.
 */
const TOOL_KEYS = { v: 'select', a: 'nodes', q: 'lasso', p: 'pen', t: 'text', m: 'shape', l: 'shape', '\\': 'shape', g: 'gradient', k: 'fill', c: 'knife', o: 'mirror' } as const satisfies Record<string, Tool>
const SHIFT_TOOL_KEYS = { m: 'builder', e: 'erase', q: 'nodeLasso' } as const satisfies Record<string, Tool>
const KIND_KEYS = { m: 'rect', l: 'ellipse', '\\': 'line' } as const satisfies Record<string, ShapeKind>
const VIEW_KEYS = { h: 'move', z: 'zoom', i: 'pick' } as const
const has = <K extends string>(o: Record<K, unknown>, key: string): key is K => Object.hasOwn(o, key)

export function useKeyboard(w: Workspace) {
  const {
    startEditing,
    historyStep,
    cleanup,
    cleanable,
    chooseCleanTool,
    editCleanup,
    applyCrop,
    doc,
    editTools,
    fixInImage,
    chooseTool,
    wide,
    chooseViewTool,
    editView,
    putViewDown,
    settings,
    tool,
    setTool,
    workMode,
    setWorkMode,
    shortcutsOpen,
    setShortcutsOpen,
    picking,
    setPicking,
    rulerPref,
    setRulerPref,
    setSnapping,
    setShape,
    edits,
    flagShapes,
    cleanTool,
    cropDraft,
    setCropDraft,
    setBrush,
    setCleanPick,
    fillSettings,
    wand,
    setWand,
    selectable,
    editingSubs,
    selectedIds,
    setSelectedIds,
    selectedNodes,
    setSelectedNodes,
    groupSelection,
    ungroupSelection,
    arrangeSelection,
    deleteSelection,
    nudge,
    openMenu,
    doCommand,
    tryCommand,
  } = w
  // The handler reads the latest render through a ref, so it is attached once.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
  /** Illustrator's ⌘ keys for Edit mode's deselect, masks, lock, hide and smart guides; whether `e` was one. By `code`, since ⌥ changes the character (⌥2 is ™). */
  const editCommand = (e: KeyboardEvent, key: string): boolean => {
    if (e.shiftKey && !e.altKey && key === 'a') {
      setSelectedNodes([])
      setSelectedIds([])
      return true
    }
    // AltGr arrives as Ctrl + Alt and types a character: not a shortcut.
    if (e.shiftKey || e.getModifierState('AltGraph')) return false
    const all = e.altKey
    if (e.code === 'Digit7' && selectedIds.length) {
      if (!e.repeat) void tryCommand({ kind: all ? 'unmask' : 'mask' })
      return true
    }
    const flag = e.code === 'Digit2' ? 'locked' : e.code === 'Digit3' ? 'hidden' : null
    if (flag) {
      // ⌥: unlock, or show, everything.
      const ids = all ? (edits[flag] ?? []) : selectedIds
      if (ids.length) flagShapes(flag, ids, !all)
      return ids.length > 0
    }
    if (key === 'u' && !all) {
      setSnapping((s) => ({ ...s, shapes: s.shapes === false }))
      return true
    }
    return false
  }
  onKeyRef.current = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null
    if (isTextField(el) || shortcutsOpen) return
    // All images hides the canvas: nothing may edit it unseen, and Escape closes it wherever focus is.
    if (w.imageSet.grid) {
      // Not an Escape that closes a dialog over it (Export).
      if (e.key === 'Escape' && !el?.closest('dialog[open]')) w.imageSet.setGrid(false)
      return
    }
    if (picking && e.key === 'Escape') {
      setPicking(null)
      return
    }
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    const hasDoc = !!doc
    if (mod && key === 'z') {
      e.preventDefault()
      historyStep(e.shiftKey ? 'redo' : 'undo')
    } else if (mod && key === 'y') {
      e.preventDefault()
      historyStep('redo')
    } else if (mod && key === 'g' && hasDoc && selectedIds.length) {
      e.preventDefault()
      if (e.shiftKey) ungroupSelection()
      else groupSelection()
    } else if (mod && key === 'd' && hasDoc && selectedIds.length && workMode === 'edit') {
      // Duplicate, a step down and to the right (the browser's bookmark key otherwise).
      e.preventDefault()
      void doCommand({ kind: 'duplicate' })
    } else if (mod && !e.shiftKey && key === 'j' && hasDoc && selectedIds.length && workMode === 'edit') {
      // Join ends, as in Illustrator (the browser's downloads key otherwise): the two picked in Direct select, or the selected lines' nearest.
      e.preventDefault()
      // Held down, the repeat would close what the press has just joined.
      if (!e.repeat) void tryCommand({ kind: 'join', ...(editsNodes(tool) ? { nodes: selectedNodes } : {}) })
    } else if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft') && hasDoc && selectedIds.length) {
      e.preventDefault()
      const up = e.code === 'BracketRight'
      arrangeSelection(e.shiftKey ? (up ? 'front' : 'back') : up ? 'forward' : 'backward')
    } else if (mod && hasDoc && workMode === 'edit' && editCommand(e, key)) {
      e.preventDefault()
    } else if (mod && !e.shiftKey && !e.altKey && e.key === ';' && hasDoc && workMode !== 'clean' && rulerPref.on) {
      // Show or hide the guides, as in Illustrator.
      e.preventDefault()
      setRulerPref((r) => ({ ...r, guides: !r.guides }))
    } else if (mod && !e.shiftKey && key === 'a' && hasDoc && workMode !== 'clean') {
      e.preventDefault()
      if (editsNodes(tool) && editingSubs) setSelectedNodes(allRefs(editingSubs))
      else {
        if (!picksShapes(tool)) setTool('select')
        setSelectedIds(selectable.map((p) => p.id))
        setSelectedNodes([])
        setWorkMode('edit')
        startEditing()
      }
    } else if (mod || e.altKey) {
      return
    } else if (isSingleKey(e) && !singleKeysOn()) {
      // One-letter shortcuts are turned off in the shortcuts panel.
      return
    } else if (workMode === 'clean') {
      // Clean up's own keys; Edit's tool keys don't reach past it, so leaving always goes through the mode switch.
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) setShortcutsOpen(true)
      else if (Object.hasOwn(CLEAN_KEYS, key) && (settings.removeBackground || (key !== 'k' && key !== 'r'))) chooseCleanTool(CLEAN_KEYS[key as keyof typeof CLEAN_KEYS])
      else if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && ['brush', 'eraser', 'despeckle', 'heal', 'keep', 'remove', 'detail', 'plain'].includes(cleanTool)) {
        // [ ] size, Shift + [ ] hardness, as in most paint programs.
        e.preventDefault()
        const up = e.code === 'BracketRight'
        setBrush((b) =>
          e.shiftKey
            ? { ...b, hardness: Math.round(Math.min(1, Math.max(0, b.hardness + (up ? 0.1 : -0.1))) * 10) / 10 }
            : { ...b, size: Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, up ? Math.max(b.size + 1, Math.round(b.size * 1.25)) : Math.min(b.size - 1, Math.round(b.size / 1.25)))) },
        )
      } else if (e.key === 'Enter' && cropDraft && el?.tagName !== 'BUTTON' && el?.tagName !== 'A') {
        e.preventDefault()
        applyCrop()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && wand && cleanTool === 'wand') {
        // Delete clears the selection to the background, as in most paint programs.
        e.preventDefault()
        editCleanup(addOp(cleanup, { kind: 'fill', seeds: wand, tolerance: fillSettings.tolerance, contiguous: fillSettings.contiguous }))
      } else if (e.key === 'Escape') {
        setCropDraft(null)
        setCleanPick(false)
        setWand(null)
      }
    } else if (key === 'f' && workMode === 'edit' && selectedIds.length && cleanable && !e.shiftKey) {
      e.preventDefault()
      fixInImage()
    } else if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && editsNodes(tool) && editingSubs && workMode === 'edit') {
      // [ and ] step through the shape's nodes, so one can be picked without a pointer; Shift adds it to the selection.
      e.preventDefault()
      const refs = allRefs(editingSubs)
      if (!refs.length) return
      const last = selectedNodes.at(-1)
      const i = last ? refs.findIndex((r) => r.sub === last.sub && r.index === last.index) : -1
      const next = refs[(i + (e.code === 'BracketRight' ? 1 : refs.length - (i < 0 ? 0 : 1))) % refs.length]
      // With Shift it is added, or moved to the end if it's already selected, so the next step goes on from it.
      setSelectedNodes(e.shiftKey ? [...selectedNodes.filter((r) => r.sub !== next.sub || r.index !== next.index), next] : [next])
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length && tool !== 'mirror') {
      e.preventDefault()
      deleteSelection()
    } else if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && workMode === 'edit' && selectedIds.length) {
      // The selection's menu from the keyboard, opened over the selection.
      e.preventDefault()
      const r = document.querySelector('[data-selection-box], [data-selection-outline]')?.getBoundingClientRect()
      openMenu({ ...(r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 }), keys: true })
    } else if (e.key === 'Escape') {
      if (editView) putViewDown()
      else if (selectedNodes.length) setSelectedNodes([])
      else if (selectedIds.length) setSelectedIds([])
      else if (tool !== 'select') setTool('select')
    } else if (e.key.startsWith('Arrow') && selectedIds.length && !(el && (el.tagName === 'INPUT' || el.getAttribute('role') === 'slider'))) {
      e.preventDefault()
      const d = e.shiftKey ? 10 : 1
      nudge(e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0, e.repeat)
    } else if (hasDoc && wide && !e.shiftKey && has(VIEW_KEYS, key)) {
      chooseViewTool(VIEW_KEYS[key], selectedIds.length > 0)
    } else if (hasDoc && e.shiftKey && has(SHIFT_TOOL_KEYS, key)) {
      const picked = SHIFT_TOOL_KEYS[key]
      // Nothing, where the rail shows it disabled (a trace of lines).
      if (editTools.find((t) => t.id === picked)?.disabled) return
      chooseTool(picked)
      setWorkMode('edit')
      startEditing()
    } else if (hasDoc && e.shiftKey && (key === 'h' || key === 'v') && selectedIds.length && workMode === 'edit') {
      // Shift+H and Shift+V flip, as in Figma.
      e.preventDefault()
      void doCommand({ kind: 'flip', axis: key === 'h' ? 'h' : 'v' })
    } else if (hasDoc && e.shiftKey && key === 'r') {
      e.preventDefault()
      setRulerPref((r) => ({ ...r, on: !r.on }))
    } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
      e.preventDefault()
      setShortcutsOpen(true)
    } else if (hasDoc && !e.shiftKey && has(TOOL_KEYS, key)) {
      const picked = TOOL_KEYS[key]
      if (has(KIND_KEYS, key)) setShape((s) => ({ ...s, kind: KIND_KEYS[key] }))
      // A tool the rail shows disabled for this drawing isn't picked from the keyboard either.
      if (!editTools.find((t) => t.id === picked)?.disabled) chooseTool(picked)
      setWorkMode('edit')
      startEditing()
    }
  }
}
