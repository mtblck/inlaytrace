/**
 * The selection's commands with a preview: hovering (or focusing) a command in
 * the panel or the right-click menu draws its result on the canvas, and doing
 * it applies the same result. Also where the right-click menu is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { visiblePaths, type Doc, type InkEdits } from '../../lib/doc'
import type { Command } from '../../lib/commands'
import { loadPaper } from '../../lib/paper'
import type { Selection } from './useSelection'
import type { ShapeEdits } from './useShapeEdits'

// The commands (and Tidy's fitting) load with the first preview or command: none is needed to open the app.
const loadCommands = () => import('../../lib/commands')
/** A stable name for a command, to tell one hover from the next. */
const commandKey = (c: Command) => JSON.stringify(c)

/** How long a pointer rests on a command before its result is drawn: passing over the menu shouldn't flicker the drawing. */
export const PREVIEW_DELAY_MS = 120

/** What the canvas draws instead of the drawing while a command is hovered. */
export type CommandPreview = { key: string; base: Doc; doc: Doc; selected: string[] }

/** Where the right-click menu opens, in client pixels. */
export type MenuAt = { x: number; y: number }

type Input = {
  doc: Doc | null
  selection: Selection
  editDoc: ShapeEdits['editDoc']
  shareEdges: boolean
  inks: InkEdits
}

export function useCommands({ doc, selection, editDoc, shareEdges, inks }: Input) {
  const { docRef, selectedIds, setSelectedIds, setSelectedNodes, lockedSet, hiddenSet } = selection
  const [preview, setPreview] = useState<CommandPreview | null>(null)
  /** The command being hovered now, by key: a preview worked out for any other is dropped. */
  const wanted = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const live = useRef({ selectedIds, shareEdges, lockedSet })
  live.current = { selectedIds, shareEdges, lockedSet }

  const stopPreview = useCallback(() => {
    wanted.current = null
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setPreview(null)
  }, [])
  // A new selection or an edit makes any preview stale.
  useEffect(() => stopPreview(), [selectedIds, stopPreview])

  /** Start drawing `c`'s result after a short rest; null stops. */
  const previewCommand = useCallback(
    (c: Command | null) => {
      if (!c) return stopPreview()
      const key = commandKey(c)
      if (wanted.current === key) return
      wanted.current = key
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(async () => {
        timer.current = null
        try {
          const { needsPaper, runCommand } = await loadCommands()
          const paper = needsPaper(c) ? await loadPaper() : null
          const base = docRef.current
          if (wanted.current !== key || !base) return
          const { selectedIds, shareEdges, lockedSet } = live.current
          const r = runCommand(base, selectedIds, c, { paper, shareEdges, locked: lockedSet })
          // A command that can't be done draws nothing: its button says why when pressed.
          if (wanted.current === key) setPreview('error' in r ? null : { key, base, doc: r.doc, selected: r.selected })
        } catch {
          if (wanted.current === key) setPreview(null)
        }
      }, PREVIEW_DELAY_MS)
    },
    [docRef, stopPreview],
  )

  /** Do `c` on the selection (or on `on`, the Shape builder's shapes), as one undo step; resolves to why it couldn't, or null. */
  const doCommand = useCallback(
    async (c: Command, on?: string[]): Promise<string | null> => {
      stopPreview()
      try {
        const { needsPaper, runCommand } = await loadCommands()
        const paper = needsPaper(c) ? await loadPaper() : null
        // The drawing as it is now, after any wait for paper.js: edits made meanwhile are kept.
        const current = docRef.current
        if (!current) return null
        const { selectedIds, shareEdges, lockedSet } = live.current
        const r = runCommand(current, on ?? selectedIds, c, { paper, shareEdges, locked: lockedSet })
        if ('error' in r) return r.error
        editDoc(() => r.doc)
        setSelectedIds(r.selected)
        setSelectedNodes([])
        return null
      } catch (error) {
        return `That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`
      }
    },
    [docRef, editDoc, setSelectedIds, setSelectedNodes, stopPreview],
  )

  /** The Shape builder's drag: merge the shapes it crossed, in the color of the first, or (Alt) delete them. */
  const [buildError, setBuildError] = useState<string | null>(null)
  /** Whether a Shape builder drag deletes (Alt swaps it for one drag): the panel's switch, for touch and for clarity. */
  const [buildRemoves, setBuildRemoves] = useState(false)
  const buildShapes = useCallback(
    async (ids: string[], remove: boolean) => {
      setBuildError(await doCommand(remove ? { kind: 'delete' } : { kind: 'merge', keep: ids[0] }, ids))
    },
    [doCommand],
  )

  const [menuAt, setMenuAt] = useState<MenuAt | null>(null)
  // Nothing selected (deleted, undone, another mode): the menu has nothing to act on.
  const none = selectedIds.length === 0
  useEffect(() => {
    if (none) setMenuAt(null)
  }, [none])
  const closeMenu = useCallback(() => {
    setMenuAt(null)
    stopPreview()
  }, [stopPreview])

  const shownPreview = preview && preview.base === doc ? preview : null
  /** The shapes to draw while a command is previewed, as `drawn` is drawn (hidden ones left out). */
  const previewPaths = useMemo(() => (shownPreview ? visiblePaths(shownPreview.doc, inks).filter((p) => !hiddenSet.has(p.id)) : null), [shownPreview, inks, hiddenSet])

  return {
    /** The preview to draw, if it's of the drawing on screen. */
    commandPreview: shownPreview,
    previewPaths,
    previewCommand,
    doCommand,
    buildShapes,
    buildError,
    buildRemoves,
    setBuildRemoves,
    menuAt,
    openMenu: setMenuAt,
    closeMenu,
  }
}

export type Commands = ReturnType<typeof useCommands>
