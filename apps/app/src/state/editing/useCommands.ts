/**
 * The selection's commands with a preview: hovering (or focusing) a command in
 * the panel or the right-click menu draws its result on the canvas, and doing
 * it applies the same result. Also where the right-click menu is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { visiblePaths, type Doc, type InkEdits } from '../../lib/doc'
import type { Command } from '../../lib/commands'
import { withMasks } from '../../lib/mask'
import { loadPaper } from '../../lib/paper'
import type { Selection } from './useSelection'
import type { ShapeEdits } from './useShapeEdits'
import type { Affine } from '../../lib/transform'
import { useClipboard } from './useClipboard'

// The commands (and Tidy's fitting) load with the first preview or command: none is needed to open the app.
const loadCommands = () => import('../../lib/commands')
/** The commands Transform Again does once more. */
const repeats = (c: Command) => c.kind === 'flip' || c.kind === 'duplicate'
/** A stable name for a command, to tell one hover from the next. */
const commandKey = (c: Command) => JSON.stringify(c)

/** How long a pointer rests on a command before its result is drawn: passing over the menu shouldn't flicker the drawing. */
export const PREVIEW_DELAY_MS = 120
/** Above this many selected shapes nothing is previewed: a boolean over thousands of paths would stall each hover. */
export const PREVIEW_MAX_SHAPES = 300

/** What the canvas draws instead of the drawing while a command is hovered. */
export type CommandPreview = { key: string; base: Doc; doc: Doc; selected: string[] }

/** Where the menu opens; `keys` when the keyboard opened it, so its first item previews at once. */
export type MenuAt = { x: number; y: number; keys?: boolean }

type Input = {
  doc: Doc | null
  selection: Selection
  editDoc: ShapeEdits['editDoc']
  shareEdges: boolean
  inks: InkEdits
  /** Edit mode: where ⌘C, ⌘X and ⌘V copy, cut and paste shapes. */
  editing: boolean
  /** Transform Again's: what it would do now, and where a flip or a copy is noted for it. */
  again: ShapeEdits['again']
  remember: ShapeEdits['remember']
  /** Says why a paste or a dropped copy came to nothing. */
  onError: (message: string) => void
}

export function useCommands({ doc, selection, editDoc, shareEdges, inks, editing, again, remember, onError }: Input) {
  const { docRef, selectedIds, selectionBox, setSelectedIds, setSelectedNodes, lockedSet, hiddenSet, unpicked } = selection
  useClipboard({ active: editing && !!doc, selection, editDoc, inks, onError })
  // Fetched as editing starts, so the first ⌥-drag's copy doesn't blink away while it loads. A failure shows when a command is used.
  useEffect(() => {
    if (editing) loadCommands().catch(() => {})
  }, [editing])
  const [preview, setPreview] = useState<CommandPreview | null>(null)
  /** The command being hovered now, by key: a preview worked out for any other is dropped. */
  const wanted = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const live = useRef({ selectedIds, selectionBox, shareEdges, lockedSet })
  live.current = { selectedIds, selectionBox, shareEdges, lockedSet }

  const stopPreview = useCallback(() => {
    wanted.current = null
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setPreview(null)
  }, [])
  // A new selection or an edit makes any preview stale (and the next hover of the same command works it out again).
  useEffect(() => stopPreview(), [selectedIds, doc, stopPreview])
  const shown = useRef(preview)
  shown.current = preview

  /** Start drawing `c`'s result after a short rest; null stops. */
  const previewCommand = useCallback(
    (c: Command | null) => {
      if (!c || live.current.selectedIds.length > PREVIEW_MAX_SHAPES) return stopPreview()
      const key = commandKey(c)
      if (wanted.current === key) return
      wanted.current = key
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(async () => {
        timer.current = null
        try {
          const { needsPaper, quickEnough, runCommand } = await loadCommands()
          const paper = needsPaper(c) ? await loadPaper() : null
          const base = docRef.current
          if (wanted.current !== key || !base) return
          const { selectedIds, shareEdges, lockedSet } = live.current
          if (!quickEnough(c, base, selectedIds)) return
          const r = runCommand(base, selectedIds, c, { paper, shareEdges, locked: lockedSet, unpicked: unpicked() })
          // A command that can't be done draws nothing: its button says why when pressed.
          if (wanted.current === key) setPreview('error' in r ? null : { key, base, doc: r.doc, selected: r.selected })
        } catch {
          if (wanted.current === key) setPreview(null)
        }
      }, PREVIEW_DELAY_MS)
    },
    [docRef, stopPreview, unpicked],
  )

  /** Do `c` on the selection (or on `on`, the Shape builder's shapes), as one undo step; resolves to why it couldn't, or null. */
  const running = useRef(false)
  const doCommand = useCallback(
    async (c: Command, on?: string[]): Promise<string | null> => {
      // The result already drawn, when it's of this command on the drawing as it is.
      const seen = shown.current
      stopPreview()
      if (running.current) return null
      running.current = true
      // Once more on other shapes is theirs from then on, so turns go on round one point there too.
      const { selectedIds: ids, selectionBox: box } = live.current
      const note = () => {
        if (on) return
        if (repeats(c)) remember({ command: c })
        else if (c.kind === 'transform' && box) remember({ by: c.by, ids, box })
      }
      try {
        if (!on && seen && seen.key === commandKey(c) && seen.base === docRef.current) {
          editDoc(() => seen.doc)
          setSelectedIds(seen.selected)
          setSelectedNodes([])
          note()
          return null
        }
        const { needsPaper, runCommand } = await loadCommands()
        const paper = needsPaper(c) ? await loadPaper() : null
        // The drawing as it is now, after any wait for paper.js: edits made meanwhile are kept.
        const current = docRef.current
        if (!current) return null
        const { selectedIds, shareEdges, lockedSet } = live.current
        const r = runCommand(current, on ?? selectedIds, c, { paper, shareEdges, locked: lockedSet, unpicked: unpicked() })
        if ('error' in r) return r.error
        editDoc(() => r.doc)
        setSelectedIds(r.selected)
        setSelectedNodes([])
        note()
        return null
      } catch (error) {
        return `That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`
      } finally {
        running.current = false
      }
    },
    [docRef, editDoc, remember, setSelectedIds, setSelectedNodes, stopPreview, unpicked],
  )

  /** Do `c` from a key or a drag, which have no place of their own to say why it couldn't be done. */
  const tryCommand = useCallback(
    async (c: Command) => {
      const why = await doCommand(c)
      if (why) onError(why)
    },
    [doCommand, onError],
  )
  /** ⌘D: the last transform or copy once more, or the first copy. */
  const transformAgain = useCallback(() => tryCommand(again ?? { kind: 'duplicate' }), [tryCommand, again])
  /** ⌥-drag: a copy where the drag ended; the shapes stay where they were. */
  const dropCopy = useCallback(
    (by: Affine) => tryCommand({ kind: 'duplicate', by }),
    [tryCommand],
  )

  /** The Shape builder's drag: merge the shapes it crossed, in the color of the first, or (Alt) delete them. */
  const [buildError, setBuildError] = useState<string | null>(null)
  /** Whether a Shape builder drag deletes (Alt swaps it for one drag): the panel's switch, for touch and for clarity. */
  const [buildRemoves, setBuildRemoves] = useState(false)
  const buildShapes = useCallback(
    async (ids: string[], remove: boolean) => {
      if (!remove && ids.length < 2) return setBuildError('Drag across two or more shapes to merge them.')
      setBuildError(await doCommand(remove ? { kind: 'delete' } : { kind: 'merge', keep: ids[0] }, ids))
    },
    [doCommand],
  )
  // An undo, or any other edit, leaves the last drag's message behind.
  useEffect(() => setBuildError(null), [doc])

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
  const previewPaths = useMemo(() => (shownPreview ? withMasks(shownPreview.doc, visiblePaths(shownPreview.doc, inks)).filter((p) => !hiddenSet.has(p.id)) : null), [shownPreview, inks, hiddenSet])

  return {
    /** The preview to draw, if it's of the drawing on screen. */
    commandPreview: shownPreview,
    previewPaths,
    previewCommand,
    doCommand,
    tryCommand,
    dropCopy,
    transformAgain,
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
