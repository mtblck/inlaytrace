/** Clean up's tools (#199): which one is in hand, its settings, and changing the list of changes to the image. */
import { useEffect, useRef, useState } from 'react'
import type { Settings } from '../engine/presets'
import { addOp, BRUSH_DEFAULT, FILL_DEFAULT, MAX_OPS, type BrushSettings, type CleanupOp, type FillSettings } from '../lib/cleanup'
import type { CleanFocus, CleanTool, CropDraft } from '../components/CleanUp'
import type { Session } from './useSession'

type Input = {
  session: Session
  /** The changes made so far. */
  cleanup: CleanupOp[]
  settings: Settings
  /** Run something now, or ask first when it would discard shape edits. */
  guard: (message: string, confirm: string, action: () => void) => void
  clearSelection: () => void
  /** A tool was picked: show its options. */
  onTool: () => void
}

export function useCleanUp({ session, cleanup, settings, guard, clearSelection, onTool }: Input) {
  const [cleanTool, setCleanTool] = useState<CleanTool>('crop')
  const [cropDraft, setCropDraft] = useState<CropDraft | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const [brush, setBrush] = useState<BrushSettings>(BRUSH_DEFAULT)
  /** The next click on the image picks the brush colour. */
  const [cleanPick, setCleanPick] = useState(false)
  const [fillSettings, setFillSettings] = useState<FillSettings>(FILL_DEFAULT)
  /** The magic wand's clicks (x, y, … in fractions of the cleaned image), or null with nothing selected. */
  const [wand, setWand] = useState<number[] | null>(null)
  /** Fix in image (#208): the shapes Clean up opened on, zoomed to and highlighted. */
  const [cleanFocus, setCleanFocus] = useState<CleanFocus | null>(null)
  const chooseCleanTool = (t: CleanTool) => {
    setCleanTool(t)
    onTool()
    setCropDraft(null)
    setCleanPick(false)
    setWand(null)
  }
  const cleanSeq = useRef(0)
  /**
   * Change the list. The first change made over shape edits asks first, and
   * clears them in the same step, so one Undo brings back both the edits and
   * the image they were drawn on.
   */
  const editCleanup = (next: CleanupOp[], key?: string) => {
    if (next.length > MAX_OPS && next.length > cleanup.length) return session.setError(`Clean up keeps up to ${MAX_OPS} changes. Undo all clean-up, or download the cleaned PNG and open that to carry on.`)
    const k = key ?? `cleanup-${++cleanSeq.current}`
    if (session.edits.doc === null) return session.commit((e) => ({ ...e, cleanup: next }), k)
    guard('Cleaning up the image re-traces it, which replaces your shape edits. Undo brings them back.', 'Discard edits and clean up', () => {
      session.commit((e) => ({ ...e, cleanup: next, doc: null }))
      clearSelection()
    })
  }
  // A crop box is drawn on the image as it is: any other change to it (a turn, an undo) puts the box away.
  // Keep and Remove go with Remove the background.
  useEffect(() => {
    if (!settings.removeBackground && (cleanTool === 'keep' || cleanTool === 'remove')) setCleanTool('brush')
  }, [settings.removeBackground, cleanTool])
  // So is the wand's selection: it was found in pixels that have changed.
  useEffect(() => {
    setCropDraft(null)
    setWand(null)
  }, [cleanup])
  const applyCrop = () => {
    if (!cropDraft) return
    editCleanup(addOp(cleanup, { kind: 'crop', ...cropDraft }))
    setCropDraft(null)
  }

  return { cleanTool, chooseCleanTool, cropDraft, setCropDraft, applyCrop, showOriginal, setShowOriginal, brush, setBrush, cleanPick, setCleanPick, fillSettings, setFillSettings, wand, setWand, cleanFocus, setCleanFocus, editCleanup }
}
