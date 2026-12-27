import { useCallback, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from 'react'
import type { ShownPath } from '../../lib/doc'
import { isSmooth, parsePath, type NodePart, type NodeRef, type Pt, type Subpath } from '../../lib/pathdata'
import { hasRef, normRect, pathBounds, scaleFromHandle, translate, union, type Affine, type Box, type Handle } from '../../lib/transform'
import { SNAP_PX, SnapIndex, snapMove, snapPoint } from '../../lib/snap'
import { moveAxis, moveBy, rotateBy } from './parts'
import type { Props, SelectMode, Tool } from './types'

/** Screen pixels the pointer must travel before a press on a node becomes a drag. */
const DRAG_PX = 3

/**
 * The canvas's drags: the split, the mirror axis, a node or handle, moving,
 * scaling or rotating the selection, and the marquee, with snapping (#213).
 * A press only becomes a drag past DRAG_PX, so a click selects without editing.
 */
export function useCanvasDrag(props: Props, a: { tool: Tool; width: number; height: number; unit: number; toSvg: (e: { clientX: number; clientY: number }) => Pt | null; sheetRef: RefObject<HTMLDivElement | null>; setSplit: (v: number) => void; selectedSet: Set<string>; selectedSubs: Subpath[] }) {
  const { tool, width, height, unit, toSvg, sheetRef, setSplit, selectedSet, selectedSubs } = a
  const drag = useRef<
    | null
    | { kind: 'split' }
    | { kind: 'axis' }
    // `grab` is the node's offset from the pointer at press, so the node keeps
    // its place under the pointer instead of jumping to it; `moved` stays false
    // until the pointer travels DRAG_PX, so a plain click selects without editing.
    // `smooth` is decided once, at the press: a drag that bends a handle past the
    // threshold shouldn't suddenly let go of its partner.
    // `origin` is where the node or handle was; `snap`, the nodes it can land on, gathered on the first move.
    | { kind: 'node'; ref: NodeRef; part: NodePart; grab: Pt; origin: Pt; from: { x: number; y: number }; moved: boolean; smooth: boolean; reselect: boolean; snap?: SnapIndex | null }
    // Moving the selected shapes; `reselect` narrows a multi-selection to the
    // pressed shape if the press turns out to be a click.
    // `last` is the latest transform sent, so a drag the browser cancels still ends where it was.
    | { kind: 'move'; id: string; start: Pt; from: { x: number; y: number }; moved: boolean; reselect: boolean; last: Affine | null; snap?: { index: SnapIndex | null; moving: Pt[]; box: Box | null } }
    | { kind: 'scale'; handle: Handle; box: Box; grab: Pt; from: { x: number; y: number }; moved: boolean; last: Affine | null }
    | { kind: 'rotate'; centre: Pt; start: number; from: { x: number; y: number }; moved: boolean; last: Affine | null }
    | { kind: 'marquee'; start: Pt; from: { x: number; y: number }; moved: boolean; mode: SelectMode; clickId: string | null }
  >(null)
  const [marquee, setMarquee] = useState<(Box & { contain: boolean }) | null>(null)
  /** The node a drag has snapped to, ringed while it holds. */
  const [snapAt, setSnapAt] = useState<Pt | null>(null)

  // ---- Pointer handling ----------------------------------------------------
  const far = (d: { from: { x: number; y: number } }, e: { clientX: number; clientY: number }) => Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) >= DRAG_PX
  // ---- Snapping (#213) ----
  const snapOn = (e: { ctrlKey: boolean; metaKey: boolean }) => !!props.snapping && (props.snapping.nodes || props.snapping.grid) && !e.ctrlKey && !e.metaKey
  const nodesOf = (paths: ShownPath[]) => paths.flatMap((p) => parsePath(p.d).flatMap((s) => s.nodes.map(({ x, y }) => ({ x, y }))))
  const at3 = (q: Pt) => `${Math.round(q.x * 1000)},${Math.round(q.y * 1000)}`
  /** Where a dragged node or handle goes: under the pointer, or snapped to a node (not one moving with it) or the grid. */
  const nodeTarget = (d: Extract<NonNullable<typeof drag.current>, { kind: 'node' }>, p: Pt, e: RPointerEvent): Pt => {
    const to = { x: p.x + d.grab.x, y: p.y + d.grab.y }
    if (!snapOn(e)) {
      setSnapAt(null)
      return to
    }
    if (d.snap === undefined) {
      // Not where it started (a neighbour's copy of a shared node moves with it), nor the other selected nodes it carries.
      const skip = new Set([at3(d.origin)])
      if (d.part === 'anchor') for (const r of props.selectedNodes) if (selectedSubs[r.sub]?.nodes[r.index]) skip.add(at3(selectedSubs[r.sub].nodes[r.index]))
      d.snap = props.snapping!.nodes ? new SnapIndex(nodesOf(props.paths).filter((q) => !skip.has(at3(q))), SNAP_PX * unit) : null
    }
    const s = snapPoint(to, d.snap, props.snapping!.grid, SNAP_PX * unit)
    setSnapAt(s.node ? s.at : null)
    return s.at
  }
  /** Moving shapes: by the drag, snapped so one of their nodes lands on a still shape's node, or onto whole pixels. */
  const moveTarget = (d: Extract<NonNullable<typeof drag.current>, { kind: 'move' }>, p: Pt, e: RPointerEvent): Affine => {
    const m = moveBy(d.start, p, e.shiftKey)
    if (!snapOn(e)) {
      setSnapAt(null)
      return m
    }
    if (!d.snap) {
      const sel = props.paths.filter((q) => selectedSet.has(q.id))
      const rest = props.paths.filter((q) => !selectedSet.has(q.id))
      const nodes = props.snapping!.nodes
      d.snap = { index: nodes ? new SnapIndex(nodesOf(rest), SNAP_PX * unit) : null, moving: nodes ? nodesOf(sel) : [], box: union(sel.map((q) => pathBounds(q.d))) }
    }
    const dx = p.x - d.start.x
    const dy = p.y - d.start.y
    const held = { x: e.shiftKey && Math.abs(dx) < Math.abs(dy), y: e.shiftKey && Math.abs(dx) >= Math.abs(dy) }
    const r = snapMove(m.e, m.f, held, d.snap.moving, d.snap.box, d.snap.index, props.snapping!.grid, SNAP_PX * unit)
    setSnapAt(r.at)
    return translate(r.dx, r.dy)
  }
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
      props.onDragNode(d.ref, d.part, nodeTarget(d, p, e), 'move', d.smooth && !e.altKey)
    } else if (d.kind === 'move') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      d.last = moveTarget(d, p, e)
      props.onTransform(d.last, 'move')
    } else if (d.kind === 'scale') {
      // Like a node, a handle only starts scaling after DRAG_PX: a click on it changes nothing.
      if (!d.moved && !far(d, e)) return
      d.moved = true
      d.last = scaleFromHandle(d.box, d.handle, { x: p.x + d.grab.x, y: p.y + d.grab.y }, { proportional: e.shiftKey, fromCentre: e.altKey })
      props.onTransform(d.last, 'move')
    } else if (d.kind === 'rotate') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      d.last = rotateBy(d, p, e.shiftKey)
      props.onTransform(d.last, 'move')
    } else if (d.kind === 'marquee') {
      if (!d.moved && !far(d, e)) return
      d.moved = true
      setMarquee({ ...normRect(d.start, p), contain: containOf(e) })
    } else props.onAxis(moveAxis(props.axis!, p, width, height))
  }
  const onUp = (e: RPointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const p = toSvg(e)
    setSnapAt(null)
    // A press that never became a drag only selected; it changes nothing.
    if (d.kind === 'node') {
      if (d.moved && p) props.onDragNode(d.ref, d.part, nodeTarget(d, p, e), 'end', d.smooth && !e.altKey)
      else if (!d.moved && d.reselect) props.onSelectNodes([d.ref], 'set')
    } else if (d.kind === 'move') {
      if (d.moved) props.onTransform(e.type === 'pointerup' && p ? moveTarget(d, p, e) : d.last!, 'end')
      else if (d.reselect) props.onSelect(d.id, 'set')
    } else if (d.kind === 'scale') {
      if (d.moved)
        props.onTransform(e.type === 'pointerup' && p ? scaleFromHandle(d.box, d.handle, { x: p.x + d.grab.x, y: p.y + d.grab.y }, { proportional: e.shiftKey, fromCentre: e.altKey }) : d.last!, 'end')
    } else if (d.kind === 'rotate') {
      if (d.moved) props.onTransform(e.type === 'pointerup' && p ? rotateBy(d, p, e.shiftKey) : d.last!, 'end')
    } else if (d.kind === 'marquee') {
      setMarquee(null)
      if (d.moved && p) props.onMarquee(normRect(d.start, p), d.mode, containOf(e) ? 'contain' : 'touch')
      // A plain click on empty canvas clears the selection, and on a shape
      // (Nodes tool) selects it. A ⇧/⌥-click that misses keeps the selection.
      else if (!d.moved && d.mode === 'set') props.onSelect(d.clickId, 'set')
    }
  }
  /** Start dragging the anchor or a handle at `at` (SVG units). */
  const grabNode = (e: RPointerEvent, ref: NodeRef, part: NodePart, at: Pt, node: Subpath['nodes'][number]) => {
    const already = hasRef(props.selectedNodes, ref)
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
  const startMarquee = (e: RPointerEvent, clickId: string | null) => {
    const p = toSvg(e)
    if (!p || e.button !== 0) return
    startDrag(e, { kind: 'marquee', start: p, from: { x: e.clientX, y: e.clientY }, moved: false, mode: modeOf(e), clickId })
  }
  // Read through a ref so the memoised hit paths can keep one stable callback.
  const shapeDown = useRef<(e: RPointerEvent, id: string) => void>(() => {})
  shapeDown.current = (e, id) => {
    if (tool === 'nodes') {
      // In the Nodes tool a drag anywhere draws a marquee round nodes; a click picks the shape.
      if (id === props.selectedIds[0]) startMarquee(e, id)
      else {
        e.stopPropagation()
        props.onSelect(id, 'set')
      }
      return
    }
    if (tool !== 'select') return
    if (e.shiftKey) {
      e.stopPropagation()
      props.onSelect(id, 'toggle')
      return
    }
    const was = selectedSet.has(id)
    if (!was) props.onSelect(id, 'set')
    const p = toSvg(e)
    if (p) startDrag(e, { kind: 'move', id, start: p, from: { x: e.clientX, y: e.clientY }, moved: false, reselect: was && props.selectedIds.length > 1, last: null })
  }
  const onShapeDown = useCallback((e: RPointerEvent, id: string) => shapeDown.current(e, id), [])
  const enterNodes = useRef(props.onEnterNodes)
  enterNodes.current = props.onEnterNodes
  const onShapeDouble = useCallback((id: string) => tool === 'select' && enterNodes.current(id), [tool])

  return { marquee, snapAt, onMove, onUp, startDrag, grabNode, startMarquee, onShapeDown, onShapeDouble }
}
