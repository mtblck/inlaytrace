/**
 * The tools that work out new outlines with paper.js: Unite and its kin, the
 * Eraser, the Knife, Fill and Mirror; with the Pen and Shape tools, which
 * share Fill's color. paper.js loads the first time one is used, so each works
 * on the drawing as it is after that wait, and says so when it fails.
 */
import { useMemo, useRef, useState } from 'react'
import { inksOf, newId, shownFill, type Doc, type Edits } from '../../lib/doc'
import { mirrorDoc, type Axis } from '../../lib/mirror'
import { booleanOp, type BooleanOp } from '../../lib/boolean'
import { bucketFill } from '../../lib/bucket'
import { addShape, SHAPE_DEFAULT, type ShapeSettings } from '../../lib/draw'
import { eraseDoc, knifeDoc } from '../../lib/cut'
import type { PenCommand } from '../../components/DrawLayer'
import { loadPaper } from '../../lib/paper'
import type { Pt } from '../../lib/pathdata'
import type { Tool } from '../../components/Canvas'
import type { Selection } from './useSelection'
import type { ShapeEdits } from './useShapeEdits'

type Input = {
  doc: Doc | null
  edits: Edits
  inks: ReturnType<typeof inksOf>
  /** Where Mirror folds the drawing. */
  axis: Axis | null
  setTool: (tool: Tool) => void
  onEdit: () => void
  selection: Selection
  editDoc: ShapeEdits['editDoc']
}

export function usePaperTools({ doc, edits, inks, axis, setTool, onEdit, selection, editDoc }: Input) {
  const { lockedSet, drawn, selectableIds, docRef, selectedIds, setSelectedIds, setSelectedNodes } = selection
  /** Unite, Subtract, Intersect or Divide the selection (#207); resolves to why it couldn't, or null. */
  const combining = useRef(false)
  const combineSelection = async (op: BooleanOp): Promise<string | null> => {
    const ids = selectedIds
    if (combining.current || ids.length < 2) return null
    combining.current = true
    try {
      const paper = await loadPaper()
      // The drawing as it is now, after the wait for paper.js: edits made meanwhile are kept.
      const current = docRef.current
      if (!current) return null
      const r = booleanOp(paper, current, ids, op)
      if ('error' in r) return r.error
      editDoc(() => r.doc)
      setSelectedIds(r.selected)
      setSelectedNodes([])
      return null
    } catch (error) {
      return `That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`
    } finally {
      combining.current = false
    }
  }

  // ---- Fill tool (#193) -----------------------------------------------------------
  const [fillColour, setFillColour] = useState('#f2c14e')
  // ---- Pen and Shape tools (#210): they draw in the Fill tool's colour --------------
  const [shape, setShape] = useState<ShapeSettings>(SHAPE_DEFAULT)
  const [drawStroke, setDrawStroke] = useState(4)
  /** A finished Pen or Shape path joins the drawing just above the selection, and becomes the selection. */
  const onDrawn = (d: string, open: boolean) => {
    const id = newId()
    const above = selectedIds
    editDoc((doc) => addShape(doc, d, fillColour, open ? drawStroke : null, above, id).doc)
    setSelectedIds([id])
    setSelectedNodes([])
    onEdit()
  }
  const [penCommand, setPenCommand] = useState<PenCommand | null>(null)
  const [penNodes, setPenNodes] = useState(0)

  // ---- Eraser and Knife (#211): on the selection, or every visible unlocked shape ----------
  const [eraserWidth, setEraserWidth] = useState(12)
  const [cutError, setCutError] = useState<string | null>(null)
  const [cutNote, setCutNote] = useState<string | null>(null)
  const [cutting, setCutting] = useState(false)
  const cuttingRef = useRef(false)
  const cutInputs = useRef({ selectedIds, selectableIds })
  cutInputs.current = { selectedIds, selectableIds }
  const cutWith = async (run: (paper: Awaited<ReturnType<typeof loadPaper>>, doc: Doc, targets: string[]) => ReturnType<typeof eraseDoc>, keep: 'add' | 'trim') => {
    // One cut at a time; the panel says "Working…" meanwhile, so a drag made then isn't silently lost.
    if (cuttingRef.current) return setCutError('Still working on the last one: try again in a moment.')
    cuttingRef.current = true
    setCutting(true)
    setCutError(null)
    setCutNote(null)
    try {
      const paper = await loadPaper()
      const current = docRef.current
      if (!current) return
      const { selectedIds, selectableIds } = cutInputs.current
      const sel = selectedIds.filter((id) => selectableIds.has(id))
      const r = run(paper, current, sel.length ? sel : [...selectableIds])
      if ('error' in r) return setCutError(r.error)
      editDoc(() => r.doc)
      if ('note' in r && r.note) setCutNote(r.note)
      // A selection follows its shapes: the Knife's new pieces join it, what the Eraser took leaves it.
      if (sel.length) setSelectedIds(keep === 'add' ? [...new Set([...sel, ...r.selected])] : sel.filter((id) => r.doc.paths.some((p) => p.id === id)))
    } catch (error) {
      setCutError(`That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`)
    } finally {
      cuttingRef.current = false
      setCutting(false)
    }
  }
  const onErase = (points: Pt[]) => void cutWith((paper, doc, targets) => eraseDoc(paper, doc, targets, points, eraserWidth), 'trim')
  const onKnife = (a: Pt, b: Pt) => void cutWith((paper, doc, targets) => knifeDoc(paper, doc, targets, a, b), 'add')

  const [fillError, setFillError] = useState<string | null>(null)
  const [filling, setFilling] = useState(false)
  const fillingRef = useRef(false)
  const drawnIds = useMemo(() => new Set(drawn.map((p) => p.id)), [drawn])
  // Read after the wait for paper.js, so the doc and these are from the same moment.
  const fillInputs = useRef({ inks: edits.inks, drawnIds, lockedSet, fillColour })
  fillInputs.current = { inks: edits.inks, drawnIds, lockedSet, fillColour }
  /** The colours on screen, for the Fill tool's swatches: recolours applied, removed inks dropped. */
  const shownInks = useMemo(() => [...new Set(inks.map((i) => shownFill(edits.inks, i.hex)).filter((h): h is string => !!h))], [inks, edits.inks])
  /** A click with the Fill tool: the shape there takes the colour, or the area the shapes enclose there becomes a shape. */
  const fillAt = async (at: Pt) => {
    if (fillingRef.current) return
    fillingRef.current = true
    setFilling(true)
    setFillError(null)
    try {
      const paper = await loadPaper()
      // Let "Filling…" paint before a big drawing's booleans hold the thread.
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
      // The drawing as it is now, after the wait for paper.js.
      const current = docRef.current
      if (!current) return
      const { inks, drawnIds, lockedSet, fillColour } = fillInputs.current
      const r = bucketFill(paper, current, inks, drawnIds, lockedSet, at, fillColour)
      if ('error' in r) return setFillError(r.error)
      editDoc(() => r.doc)
    } catch (error) {
      setFillError(`That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`)
    } finally {
      fillingRef.current = false
      setFilling(false)
    }
  }

  const [mirroring, setMirroring] = useState(false)
  const [mirrorError, setMirrorError] = useState<string | null>(null)
  const mirror = async () => {
    if (!doc || !axis) return
    setMirroring(true)
    setMirrorError(null)
    try {
      const paper = await loadPaper()
      // Mirrors the drawing as it was when the button was pressed (the button is
      // disabled meanwhile); colour edits made while paper.js loaded are kept.
      const mirrored = mirrorDoc(paper, doc, axis)
      editDoc(() => mirrored)
      setSelectedIds([])
      setSelectedNodes([])
      // Back to Select, so the washed-out preview stops hiding the result.
      setTool('select')
    } catch (error) {
      setMirrorError(`Mirroring failed: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`)
    } finally {
      setMirroring(false)
    }
  }

  return {
    combineSelection,
    onDrawn,
    onErase,
    onKnife,
    shownInks,
    fillAt,
    mirror,
    fillColour,
    setFillColour,
    shape,
    setShape,
    drawStroke,
    setDrawStroke,
    penCommand,
    setPenCommand,
    penNodes,
    setPenNodes,
    eraserWidth,
    setEraserWidth,
    cutError,
    setCutError,
    cutNote,
    cutting,
    fillError,
    setFillError,
    filling,
    mirroring,
    mirrorError,
  }
}
