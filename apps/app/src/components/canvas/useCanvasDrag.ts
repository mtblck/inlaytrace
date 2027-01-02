import { useCallback, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from 'react'
import { isSmooth, type NodePart, type NodeRef, type Pt, type Subpath } from '../../lib/pathdata'
import { hasRef, normRect, scaleFromHandle, type Affine, type Box, type Handle } from '../../lib/transform'
import type { SnapIndex } from '../../lib/snap'
import { moveAxis, rotateBy } from './parts'
import { useDragSnap } from './useDragSnap'
import { addLassoPoint } from '../../lib/lasso'
import { MAC } from '../../lib/keys'
import { editsNodes, lassos, picksAlone, picksShapes, type Props, type SelectMode, type Tool } from './types'

/** Screen pixels the pointer must travel before a press on a node becomes a drag. */
const DRAG_PX = 3

/** A press on the canvas that may become a drag, by what it moves. */
export type CanvasDrag =
    | { kind: 'split' }
    | { kind: 'axis' }
    // `grab` is the node's offset from the pointer at press, so the node keeps
    // its place under the pointer instead of jumping to it; `moved` stays false
    // until the pointer travels DRAG_PX, so a plain click selects without editing.
    // `smooth` is decided once, at the press: a drag that bends a handle past the
    // threshold shouldn't suddenly let go of its partner.
    // `origin` is where the node or handle was; `snap`, the nodes it can land on, and `level`, the
    // neighbors it can come level with, are gathered on the first move.
    | { kind: 'node'; ref: NodeRef; part: NodePart; grab: Pt; origin: Pt; from: { x: number; y: number }; moved: boolean; smooth: boolean; reselect: boolean; snap?: SnapIndex | null; level?: Pt[] }
    // Moving the selected shapes; `reselect` narrows a multi-selection to the
    // pressed shape if the press turns out to be a click.
    // `last` is the latest transform sent, so a drag the browser cancels still ends where it was.
    | { kind: 'move'; id: string; start: Pt; from: { x: number; y: number }; moved: boolean; reselect: boolean; last: Affine | null; snap?: { index: SnapIndex | null; moving: Pt[]; box: Box | null; boxes: Box[] } }
    | { kind: 'scale'; handle: Handle; box: Box; grab: Pt; from: { x: number; y: number }; moved: boolean; last: Affine | null; boxes?: Box[] }
    | { kind: 'rotate'; centre: Pt; start: number; from: { x: number; y: number }; moved: boolean; last: Affine | null }
    | { kind: 'marquee'; start: Pt; from: { x: number; y: number }; moved: boolean; mode: SelectMode; clickId: string | null }
    // The Lasso tools' freehand loop, its points in SVG units; a press that never moves is a click on `clickId`, or on the node `clickRef`.
    | { kind: 'lasso'; points: Pt[]; from: { x: number; y: number }; moved: boolean; mode: SelectMode; clickId: string | null; clickRef?: NodeRef }

/**
 * The canvas's drags: the split, the mirror axis, a node or handle, moving,
 * scaling or rotating the selection, and the marquee, with snapping (#213).
 * A press only becomes a drag past DRAG_PX, so a click selects without editing.
 */
export function useCanvasDrag(props: Props, a: { tool: Tool; width: number; height: number; unit: number; toSvg: (e: { clientX: number; clientY: number }) => Pt | null; sheetRef: RefObject<HTMLDivElement | null>; setSplit: (v: number) => void; selectedSet: Set<string>; selectedSubs: Subpath[]; setPreview: (m: Affine | null, copy?: boolean) => void }) {
  const { tool, width, height, unit, toSvg, sheetRef, setSplit, selectedSet, selectedSubs, setPreview } = a
  const drag = useRef<CanvasDrag | null>(null)
  const [marquee, setMarquee] = useState<(Box & { contain: boolean }) | null>(null)
  const [lasso, setLasso] = useState<Pt[] | null>(null)
  const { snapAt, setSnapAt, nodeTarget, moveTarget, scaleTarget } = useDragSnap(props, { width, height, unit, selectedSet, selectedSubs })

  // ---- Pointer handling ----------------------------------------------------
  const far = (d: { from: { x: number; y: number } }, e: { clientX: number; clientY: number }) => Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) >= DRAG_PX
  const onMove = (e: RPointerEvent) => {
    const d = drag.current
    if (!d) return
    if (d.kind === 'split') {
      const rect = sheetRef.current!.getBoundingClientRect()
      setSplit(Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)))
      return
    }
    const p = toSvg(e)
    if (!p) return
    if (d.kind === 'node') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      props.onDragNode(d.ref, d.part, nodeTarget(d, p, e), 'move', d.smooth && !oneHandle(e))
    } else if (d.kind === 'move') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      d.last = moveTarget(d, p, e)
      // ⌥ drops a copy: the originals are drawn where they were too.
      setPreview(d.last, e.altKey)
    } else if (d.kind === 'scale') {
      // Like a node, a handle only starts scaling after DRAG_PX: a click on it changes nothing.
      if (!d.moved && !far(d, e)) return
      d.moved = true
      d.last = scaleFromHandle(d.box, d.handle, scaleTarget(d, p, e), { proportional: e.shiftKey, fromCentre: e.altKey })
      setPreview(d.last)
    } else if (d.kind === 'rotate') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      d.last = rotateBy(d, p, e.shiftKey)
      setPreview(d.last)
    } else if (d.kind === 'marquee') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      setMarquee({ ...normRect(d.start, p), contain: containOf(e) })
    } else if (d.kind === 'lasso') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      d.points = addLassoPoint(d.points, p, 2 * unit)
      setLasso(d.points)
    } else props.onAxis(moveAxis(props.axis!, p, width, height))
  }
  const onUp = (e: RPointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const p = toSvg(e)
    // Cleared in the same render as the move lands in the drawing, so the shapes never jump back.
    setPreview(null)
    // A press that never became a drag only selected; it changes nothing.
    if (d.kind === 'node') {
      if (d.moved && p) props.onDragNode(d.ref, d.part, nodeTarget(d, p, e), 'end', d.smooth && !oneHandle(e))
      else if (!d.moved && d.reselect) props.onSelectNodes([d.ref], 'set')
    } else if (d.kind === 'move') {
      if (d.moved) props.onTransform(e.type === 'pointerup' && p ? moveTarget(d, p, e) : d.last!, 'end', e.type === 'pointerup' && e.altKey)
      else if (d.reselect) props.onSelect(d.id, 'set')
    } else if (d.kind === 'scale') {
      if (d.moved)
        props.onTransform(e.type === 'pointerup' && p ? scaleFromHandle(d.box, d.handle, scaleTarget(d, p, e), { proportional: e.shiftKey, fromCentre: e.altKey }) : d.last!, 'end')
    } else if (d.kind === 'rotate') {
      if (d.moved) props.onTransform(e.type === 'pointerup' && p ? rotateBy(d, p, e.shiftKey) : d.last!, 'end')
    } else if (d.kind === 'marquee') {
      setMarquee(null)
      if (d.moved && p) props.onMarquee(normRect(d.start, p), d.mode, containOf(e) ? 'contain' : 'touch')
      else if (!d.moved) click(d)
    } else if (d.kind === 'lasso') {
      setLasso(null)
      if (d.moved && p) props.onLasso?.(addLassoPoint(d.points, p, 2 * unit), d.mode)
      else if (!d.moved && d.clickRef) props.onSelectNodes([d.clickRef], d.mode === 'add' ? 'toggle' : d.mode)
      else if (!d.moved) click(d)
    }
    // Last: working out where the drag lands says what it snapped to once more.
    setSnapAt(null)
  }
  /**
   * A press on the canvas that never became a marquee or a lasso: a plain click on empty canvas clears the
   * selection, and on a shape selects it; a ⇧-click on a shape adds it, or takes it out if it was in
   * (Direct select's shape too), and an ⌥-click takes it out. A ⇧/⌥-click that misses keeps the selection,
   * and so does one on the edited shape's body while its nodes are being picked: it was aimed at a node.
   */
  const click = (d: { mode: SelectMode; clickId: string | null }) => {
    if (d.mode === 'set') props.onSelect(d.clickId, 'set')
    else if (d.clickId && !(editsNodes(tool) && props.selectedNodes.length && d.clickId === props.selectedIds[0])) props.onSelect(d.clickId, d.mode === 'add' ? 'toggle' : 'subtract')
  }
  /** Start dragging the anchor or a handle at `at` (SVG units). */
  const grabNode = (e: RPointerEvent, ref: NodeRef, part: NodePart, at: Pt, node: Subpath['nodes'][number]) => {
    const already = hasRef(props.selectedNodes, ref)
    // The Node lasso moves only nodes already picked: a press near any other starts its loop (or, not moved, picks that node).
    if (tool === 'nodeLasso' && part === 'anchor' && (!already || e.shiftKey || e.altKey)) return startMarquee(e, null, ref)
    let reselect = false
    if (part === 'anchor') {
      if (e.shiftKey) props.onSelectNodes([ref], 'toggle')
      else if (!already) props.onSelectNodes([ref], 'set')
      // Pressing one of several selected nodes keeps them all, so they drag
      // together; a plain click (no drag) then narrows to this one.
      else reselect = props.selectedNodes.length > 1
    }
    // A handle bends its curve and leaves the node selection alone: the handles
    // on show are the selected nodes', so picking the neighbor would swap them.
    const p = toSvg(e) ?? at
    startDrag(e, { kind: 'node', ref, part, grab: { x: at.x - p.x, y: at.y - p.y }, origin: at, from: { x: e.clientX, y: e.clientY }, moved: false, smooth: part !== 'anchor' && isSmooth(node), reselect })
  }
  const startDrag = (e: RPointerEvent, next: NonNullable<typeof drag.current>) => {
    e.stopPropagation()
    e.preventDefault()
    drag.current = next
    try {
      ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    } catch {
      // A tap's press reaches the canvas as the finger lifts (see the touch handling): nothing left to hold.
    }
  }
  /** ⌘/Ctrl held as a marquee ends: only shapes wholly inside it. */
  const containOf = (e: { metaKey: boolean; ctrlKey: boolean }) => e.metaKey || e.ctrlKey
  const modeOf = (e: { shiftKey: boolean; altKey: boolean }): SelectMode => (e.altKey ? 'subtract' : e.shiftKey ? 'add' : 'set')
  /** ⌥ (Option) or ⌘ held while dragging a curve's handle: that handle alone, its partner stays put. */
  const oneHandle = (e: { altKey: boolean; metaKey: boolean }) => e.altKey || e.metaKey
  /** A drag on the canvas: a box with Select and Direct select, a freehand loop with the Lasso tools. */
  const startMarquee = (e: RPointerEvent, clickId: string | null, clickRef?: NodeRef) => {
    const p = toSvg(e)
    if (!p || e.button !== 0) return
    const from = { x: e.clientX, y: e.clientY }
    if (lassos(tool)) startDrag(e, { kind: 'lasso', points: [p], from, moved: false, mode: modeOf(e), clickId, clickRef })
    else startDrag(e, { kind: 'marquee', start: p, from, moved: false, mode: modeOf(e), clickId })
  }
  // Read through a ref so the memoised hit paths can keep one stable callback.
  const shapeDown = useRef<(e: RPointerEvent, id: string) => void>(() => {})
  shapeDown.current = (e, id) => {
    // A right-click (Ctrl-click on a Mac) is for the menu, which picks the shape itself if it isn't selected.
    if (e.button !== 0 || (MAC && e.ctrlKey)) return
    // The Node lasso draws its loop from anywhere, over shapes too; a click picks the shape.
    if (tool === 'nodeLasso') return startMarquee(e, id)
    if (tool === 'nodes') {
      // In Direct select a drag on the edited shape draws a marquee round its nodes; a click picks a shape.
      if (id === props.selectedIds[0]) startMarquee(e, id)
      else {
        e.stopPropagation()
        props.onSelect(id, e.shiftKey ? 'toggle' : 'set')
      }
      return
    }
    if (!picksShapes(tool)) return
    // The Lasso draws its loop (and the Magic wand its box) from any shape not selected, so it can start over the
    // drawing; a selected one moves, but for a loop or a click that adds or takes out (⇧, ⌥).
    if (picksAlone(tool) && (!selectedSet.has(id) || e.shiftKey || e.altKey)) return startMarquee(e, id)
    if (e.shiftKey) {
      e.stopPropagation()
      props.onSelect(id, 'toggle')
      return
    }
    const was = selectedSet.has(id)
    if (!was) props.onSelect(id, 'set')
    const p = toSvg(e)
    if (p) startDrag(e, { kind: 'move', id, start: p, from: { x: e.clientX, y: e.clientY }, moved: false, reselect: was && (props.selectedIds.length > 1 || tool === 'wand'), last: null })
  }
  const onShapeDown = useCallback((e: RPointerEvent, id: string) => shapeDown.current(e, id), [])
  const enterNodes = useRef(props.onEnterNodes)
  enterNodes.current = props.onEnterNodes
  const onShapeDouble = useCallback((id: string) => picksShapes(tool) && enterNodes.current(id), [tool])

  return { marquee, lasso, snapAt, onMove, onUp, startDrag, grabNode, startMarquee, onShapeDown, onShapeDouble }
}
