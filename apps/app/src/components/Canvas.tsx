import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react'
import { RAIL_ROOM, useWide } from './Workspace'
import { CUT_COLOR, type ShownPath } from '../lib/doc'
import { isSmooth, parsePath, type NodePart, type NodeRef, type PathNode, type Pt, type Subpath } from '../lib/pathdata'
import { angleAt, HANDLE_SET, handlePoint, hasRef, normRect, pathBounds, scaleFromHandle, translate, union, type Affine, type Box, type Handle } from '../lib/transform'
import { DrawLayer } from './DrawLayer'
import { effective } from '../lib/zoom'
import { useZoomGestures } from './canvas/useZoomGestures'
import { AxisOverlay, Crosshair, HIT_PX, HitPath, moveAxis, moveBy, OutlinePath, rotateBy, SelectedOutline, VectorPath } from './canvas/parts'
import { SNAP_PX, SnapIndex, snapMove, snapPoint } from '../lib/snap'
import { RULER_PX } from '../lib/rulers'
import { Rulers } from './Rulers'
import type { Props, SelectMode } from './canvas/types'
export type { Overlays, SelectMode, ShownPath, Tool, ViewMode } from './canvas/types'

// On-screen sizes, constant at every zoom: divided by the sheet's scale to get
// SVG units, so a node is always a 7 px square and a handle a 3 px dot.
const NODE_PX = 7
const HANDLE_PX = 3
/** A fingertip's reach around a node or handle: about 40 px across, near the 44 px touch-target guideline. */
const TOUCH_HIT_PX = 20
/** Whether the main pointer is a finger, so nodes and handles take a bigger reach. */
const coarsePointer = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
/** Bounding-box handles: a square this size on screen. */
const BOX_PX = 8
/** How far above the box the rotate handle sits, on screen. */
const ROTATE_PX = 22
const CURSORS: Record<string, string> = { '-1-1': 'nwse-resize', '11': 'nwse-resize', '1-1': 'nesw-resize', '-11': 'nesw-resize', '0-1': 'ns-resize', '01': 'ns-resize', '-10': 'ew-resize', '10': 'ew-resize' }
/** Screen pixels the pointer must travel before a press on a node becomes a drag. */
const DRAG_PX = 3
/** Beyond this many nodes the overlay is skipped: drawing them costs seconds and shows nothing legible. */
export const MAX_OVERLAY_NODES = 20_000

/**
 * The work surface. Everything is drawn into one box so the split, the
 * difference blend and every overlay line up to the pixel:
 *
 *   raster image  →  the vector (clipped for Split, blended for Difference)
 *                 →  one overlay SVG, never clipped or blended
 *
 * The overlay carries everything interactive: invisible hit shapes for
 * selection, path outlines, nodes, the selected path's handles and the mirror
 * axis. Keeping interaction off the vector layer means clicking a shape works on
 * both sides of the split, and the export never contains editor furniture.
 */
export function Canvas(props: Props) {
  const { width, height, mode, zoom, tool, overlays } = props
  const matRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<SVGSVGElement>(null)
  const [fit, setFit] = useState({ w: 0, h: 0 })
  // How far a sticker's backing reaches past the drawing, each way (the larger side), in SVG units.
  const stickerBox = props.sticker?.box
  const reach = stickerBox ? { x: Math.max(0, -stickerBox.x, stickerBox.x + stickerBox.width - width), y: Math.max(0, -stickerBox.y, stickerBox.y + stickerBox.height - height) } : { x: 0, y: 0 }
  const [view, setView] = useState({ w: 0, h: 0 })
  const [split, setSplit] = useState(50)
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

  const wide = useWide()
  useLayoutEffect(() => {
    const mat = matRef.current
    if (!mat) return
    const measure = () => {
      const pad = 32
      const availW = Math.max(0, mat.clientWidth - (wide ? RAIL_ROOM : pad) * 2)
      const availH = Math.max(0, mat.clientHeight - pad * 2)
      // A sticker's backing reaches past the drawing: fit both, the drawing centred.
      const scale = Math.min(availW / (width + 2 * reach.x), availH / (height + 2 * reach.y))
      setFit({ w: Math.floor(width * scale), h: Math.floor(height * scale) })
      setView({ w: mat.clientWidth, h: mat.clientHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(mat)
    return () => ro.disconnect()
  }, [width, height, reach.x, reach.y, wide])

  const fitScale = fit.w > 0 && props.naturalWidth > 0 ? fit.w / props.naturalWidth : 1
  const scale = effective(zoom, fitScale)
  const w = fit.w > 0 ? Math.round(props.naturalWidth * scale) : 0
  const h = width > 0 ? Math.round((w * height) / width) : 0
  // Zoomed past fit, the sheet can be panned until any edge reaches the middle
  // of the window, so zooming around a point near an edge keeps that point
  // under the cursor instead of snapping to the edge. At fit or below it is
  // simply centred.
  const zoomedIn = scale > fitScale * 1.001
  const stickerPadX = width > 0 ? Math.ceil((reach.x * w) / width) : 0
  const stickerPadY = height > 0 ? Math.ceil((reach.y * h) / height) : 0
  const padX = zoomedIn ? Math.max(32 + stickerPadX, Math.round(view.w / 2)) : 32 + stickerPadX
  const padY = zoomedIn ? Math.max(32 + stickerPadY, Math.round(view.h / 2)) : 32 + stickerPadY
  // SVG units per screen pixel.
  const unit = w > 0 ? width / w : 1

  /** The rulers' own measuring of where the sheet is, called after a zoom has settled its scroll and on every scroll. */
  const rulersMeasure = useRef<(() => void) | null>(null)
  /** The rulers and guides, whose wheel, pinch and zoom keys count as the canvas's. */
  const rulersRef = useRef<HTMLDivElement>(null)

  const { onFitScale } = props
  useLayoutEffect(() => {
    if (fit.w > 0) onFitScale(fitScale)
  }, [fit.w, fitScale, onFitScale])

  // ---- Zoom around a point (canvas/useZoomGestures) ----------------------------
  const sheetRef = useRef<HTMLDivElement>(null)
  const live = useRef({ scale, fitScale, onZoom: props.onZoom, view: props.view ?? null })
  live.current = { scale, fitScale, onZoom: props.onZoom, view: props.picking ? null : (props.view ?? null) }
  /** Whether a finger held still goes through as a press (not with Fill or the eyedropper, which act on a tap). */
  const holdPasses = useRef<() => boolean>(() => true)
  holdPasses.current = () => !props.picking && tool !== 'fill'
  /** Whether a finger sliding from `at` drags something there (see the touch handling below) rather than panning. */
  const touchDrags = useRef<(at: EventTarget | null) => boolean>(() => false)
  touchDrags.current = (at) => {
    if (!(at instanceof Element)) return false
    if ((tool === 'pen' || tool === 'shape' || tool === 'erase' || tool === 'knife') && props.draw && !props.picking) return true
    if (props.picking || tool === 'fill') return false
    if (tool === 'gradient') return true
    if (at.closest('[role="slider"], [data-overlay="axis"]')) return true
    if (tool === 'select') return !!at.closest('[data-rotate-handle], [data-box-handle]') || selectedSet.has((at as SVGElement).dataset?.pathId ?? '')
    if (tool === 'nodes') return !!at.closest('[data-selected]') && !at.hasAttribute('data-outline-hit')
    return false
  }
  const { pointer } = useZoomGestures({ matRef, sheetRef, rulersRef, rulersMeasure, live, holdPasses, touchDrags, w, h, scale })

  /** Screen → SVG coordinates, through the overlay's own transform, so zoom and scroll never matter. */
  const toSvg = useCallback((e: { clientX: number; clientY: number }): Pt | null => {
    const svg = overlayRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }, [])

  /** The Gradient tool's drag: which end of the line follows the pointer, and where the other end stays. `fresh`: a new line, not a handle. */
  const gradientDrag = useRef<{ end: 'a' | 'b'; other: Pt; from: { x: number; y: number }; moved: boolean; fresh: boolean } | null>(null)
  const selectedSet = useMemo(() => new Set(props.selectedIds), [props.selectedIds])
  const selectedPaths = useMemo(() => props.paths.filter((p) => selectedSet.has(p.id)), [props.paths, selectedSet])
  // The Nodes tool edits one shape at a time.
  const selected = tool === 'nodes' ? (selectedPaths.find((p) => p.id === props.selectedIds[0]) ?? null) : null
  const box = useMemo(() => (tool === 'select' && selectedPaths.length ? union(selectedPaths.map((p) => pathBounds(p.d))) : null), [tool, selectedPaths])
  const selectedSubs = useMemo<Subpath[]>(() => (selected ? parsePath(selected.d) : []), [selected])
  const hit = useMemo(() => (coarsePointer() ? TOUCH_HIT_PX : HIT_PX), [])
  const nodeList = useMemo(() => selectedSubs.flatMap((s, sub) => s.nodes.map((n, index) => ({ ref: { sub, index }, n }))), [selectedSubs])
  // Handles show for the selected nodes, and the neighbors' handles on the
  // segments either side of them (as in Illustrator): those are what bend the
  // curves through a selected node. Every handle of a traced outline at once
  // would bury the nodes.
  const handleList = useMemo(() => {
    const out: { ref: NodeRef; n: PathNode; part: 'in' | 'out'; at: Pt }[] = []
    const seen = new Set<string>()
    const push = (sub: number, index: number, part: 'in' | 'out') => {
      const n = selectedSubs[sub]?.nodes[index]
      const at = n?.[part]
      const k = `${sub}:${index}:${part}`
      if (!n || !at || seen.has(k)) return
      seen.add(k)
      out.push({ ref: { sub, index }, n, part, at })
    }
    for (const r of props.selectedNodes) {
      const s = selectedSubs[r.sub]
      if (!s?.nodes[r.index]) continue
      const len = s.nodes.length
      push(r.sub, r.index, 'in')
      push(r.sub, r.index, 'out')
      if (r.index > 0 || s.closed) push(r.sub, (r.index - 1 + len) % len, 'out')
      if (r.index < len - 1 || s.closed) push(r.sub, (r.index + 1) % len, 'in')
    }
    return out
  }, [selectedSubs, props.selectedNodes])
  // Nodes per path, cached by path data: during a drag only one path changes,
  // so only that one is parsed again.
  const nodeCache = useRef(new Map<string, Pt[]>())
  const allNodes = useMemo(() => {
    if (!overlays.nodes) return null
    const prev = nodeCache.current
    const next = new Map<string, Pt[]>()
    const pts: Pt[] = []
    for (const p of props.paths) {
      let n = next.get(p.d) ?? prev.get(p.d)
      if (!n) n = parsePath(p.d).flatMap((s) => s.nodes.map(({ x, y }) => ({ x, y })))
      next.set(p.d, n)
      for (const q of n) pts.push(q)
    }
    nodeCache.current = next
    return pts
  }, [overlays.nodes, props.paths])
  // Every node as one path of squares: one element instead of tens of thousands.
  const nodeOverlay = useMemo(() => {
    if (!allNodes || allNodes.length > MAX_OVERLAY_NODES) return null
    const s = NODE_PX * unit
    const r = (n: number) => Math.round(n * 100) / 100
    return allNodes.map((n) => `M${r(n.x - s / 2)} ${r(n.y - s / 2)}h${r(s)}v${r(s)}h${r(-s)}z`).join('')
  }, [allNodes, unit])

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

  const onSplitKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2
    if (e.key === 'ArrowLeft') setSplit((s) => Math.max(0, s - step))
    else if (e.key === 'ArrowRight') setSplit((s) => Math.min(100, s + step))
    else if (e.key === 'Home') setSplit(0)
    else if (e.key === 'End') setSplit(100)
    else return
    e.preventDefault()
  }

  // ---- Keyboard aiming for the Fill tool and the eyedropper (#223) -------------------------
  // With the click target focused, arrow keys move a crosshair over the image
  // and Enter or Space fills (or picks) under it, so neither needs a pointer.
  const aiming = props.picking || tool === 'fill'
  const [cross, setCross] = useState<Pt | null>(null)
  const [crossShown, setCrossShown] = useState(false)
  useEffect(() => {
    if (!aiming) setCross(null)
  }, [aiming])
  const onAimKey = (e: KeyboardEvent) => {
    const at = cross ?? { x: width / 2, y: height / 2 }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) (props.picking ? props.onPick : props.onFill)(at)
      return
    }
    // A step is a fixed distance on screen at every zoom: 8 px, or 40 with Shift.
    const d = (e.shiftKey ? 40 : 8) * unit
    const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0
    const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0
    if (!dx && !dy) return
    e.preventDefault()
    e.stopPropagation()
    setCross({ x: Math.min(width, Math.max(0, at.x + dx)), y: Math.min(height, Math.max(0, at.y + dy)) })
  }

  const vectorBox = `0 0 ${width} ${height}`

  return (
    <>
      <div
        ref={matRef}
        className="mat absolute inset-0 touch-none overflow-auto select-none [-webkit-touch-callout:none]"
        // With rulers, the canvas starts past them, so they never cover the drawing.
        style={props.rulers ? { top: RULER_PX, left: RULER_PX } : undefined}
        data-zoom={Math.round(scale * 1000) / 1000}
        data-view={props.picking ? undefined : (props.view ?? undefined)}
        onPointerMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
        onPointerLeave={() => (pointer.current = null)}
      >
        {/* Sized to the sheet plus padding, never smaller than the window, so a
            zoomed sheet scrolls in both directions and a fitted one stays centred. */}
        <div
          className="grid min-h-full min-w-full place-items-center"
          style={{ width: w + 2 * padX, height: h + 2 * padY, padding: `${padY}px ${padX}px` }}
          // A marquee can start in the margin round the image, which matters when a
          // background shape covers the whole canvas.
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && (tool === 'select' || tool === 'nodes')) startMarquee(e, null)
          }}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <div
            ref={sheetRef}
            // A sticker sits on the mat: no checks or sheet edge round it, as its backing reaches past them.
            className={`relative select-none ${props.sticker && mode === 'vector' ? '' : 'checker shadow-[0_0_0_1px_var(--c-rule)]'}`}
            // Touches never scroll or zoom the page here: the mat sorts taps, drags, pans and pinches itself.
            style={{ width: w, height: h }}
          >
            {mode !== 'vector' && (
              <img
                src={props.imageUrl}
                alt="Original image"
                draggable={false}
                className="absolute inset-0 h-full w-full"
                style={{ imageRendering: scale >= 3 ? 'pixelated' : undefined }}
              />
            )}

            {/* The vector, exactly as it will be exported. */}
            <svg
              className="absolute inset-0 h-full w-full"
              viewBox={vectorBox}
              preserveAspectRatio="none"
              role="img"
              aria-label="Traced SVG"
              style={{
                clipPath: mode === 'split' ? `inset(0 0 0 ${split}%)` : undefined,
                mixBlendMode: mode === 'difference' ? 'difference' : undefined,
                pointerEvents: 'none',
                // A sticker's backing reaches past the sheet.
                overflow: props.sticker ? 'visible' : undefined,
              }}
            >
              {props.sticker && <path d={props.sticker.backing} fill={props.sticker.fill} data-sticker="" />}
              {props.background && <rect width={width} height={height} fill={props.background} data-background="" />}
              {props.paths.map((p) => (
                <VectorPath key={p.id} id={p.id} d={p.d} fill={p.fill} stroke={p.stroke} gradient={p.gradient} opacity={p.opacity} />
              ))}
              {props.sticker?.cut && <path d={props.sticker.cut} fill="none" stroke={props.sticker.cutColor ?? CUT_COLOR} strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" data-cut-line="" />}
            </svg>

            {/* Everything interactive or editorial. Never exported. */}
            <svg
              ref={overlayRef}
              className="absolute inset-0 h-full w-full"
              viewBox={vectorBox}
              preserveAspectRatio="none"
              onPointerDown={(e) => {
                // Empty canvas: a drag draws a marquee, a click clears the selection.
                if ((tool === 'select' || tool === 'nodes') && e.target === e.currentTarget) startMarquee(e, null)
              }}
            >
              {tool !== 'mirror' &&
                props.paths.map((p) => !props.locked?.has(p.id) && <HitPath key={p.id} id={p.id} d={p.d} stroke={p.stroke} unit={p.stroke ? unit : 1} movable={tool === 'select' && selectedSet.has(p.id)} onDown={onShapeDown} onDouble={onShapeDouble} />)}

              {overlays.paths && (
                <g fill="none" stroke={overlays.pathColor} strokeWidth={1} pointerEvents="none">
                  {props.paths.map((p) => (
                    <OutlinePath key={p.id} d={p.d} />
                  ))}
                </g>
              )}

              {nodeOverlay !== null && (
                <path d={nodeOverlay} fill={overlays.nodeColor} opacity={0.9} pointerEvents="none" data-overlay="nodes" data-count={allNodes!.length} />
              )}

              {selected && (
                // Drawn in layers across all nodes, so a neighbour's generous hit
                // area can never sit on top of the node you can see: invisible
                // targets (handles, then anchors) under visible handles, under
                // visible anchors.
                <g data-selected={selected.id}>
                  <path d={selected.d} fill="none" stroke="var(--c-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  {/* The outline as a wide invisible stroke: double-click adds a node there. A
                      press still behaves as on the shape (a marquee round nodes). */}
                  <path
                    d={selected.d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={HIT_PX}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="stroke"
                    data-outline-hit=""
                    style={{ cursor: 'copy' }}
                    onPointerDown={(e) => {
                      // A press near the edge belongs to whichever shape is under the
                      // pointer, so a touching neighbour can still be clicked; only
                      // the double-click is this stroke's own.
                      const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el instanceof SVGPathElement && el.dataset.pathId)
                      onShapeDown(e, (under as SVGPathElement | undefined)?.dataset.pathId ?? selected.id)
                    }}
                    onDoubleClick={(e) => {
                      const p = toSvg(e)
                      if (p) props.onAddNode(p)
                    }}
                  />
                  {handleList.map(({ ref, n, part, at: hnd }) => (
                    <circle key={`h${ref.sub}:${ref.index}:${part}`} cx={hnd.x} cy={hnd.y} r={hit * unit} fill="transparent" onPointerDown={(e) => grabNode(e, ref, part, hnd, n)} style={{ cursor: 'grab' }} />
                  ))}
                  {nodeList.map(({ ref, n }) => (
                    <circle key={`a${ref.sub}:${ref.index}`} cx={n.x} cy={n.y} r={hit * unit} fill="transparent" onPointerDown={(e) => grabNode(e, ref, 'anchor', n, n)} style={{ cursor: 'move' }} />
                  ))}
                  {handleList.map(({ ref, n, part, at: hnd }) => (
                    <g key={`v${ref.sub}:${ref.index}:${part}`}>
                      <line x1={n.x} y1={n.y} x2={hnd.x} y2={hnd.y} stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                      <circle
                        cx={hnd.x}
                        cy={hnd.y}
                        r={HANDLE_PX * unit}
                        fill="var(--c-paper)"
                        stroke="var(--c-accent)"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        data-handle={`${ref.sub}:${ref.index}:${part}`}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) => grabNode(e, ref, part, hnd, n)}
                      />
                    </g>
                  ))}
                  {nodeList.map(({ ref, n }) => {
                    const isSel = hasRef(props.selectedNodes, ref)
                    return (
                      <rect
                        key={`n${ref.sub}:${ref.index}`}
                        x={n.x - (NODE_PX * unit) / 2}
                        y={n.y - (NODE_PX * unit) / 2}
                        width={NODE_PX * unit}
                        height={NODE_PX * unit}
                        fill={isSel ? 'var(--c-accent)' : 'var(--c-paper)'}
                        stroke="var(--c-accent)"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        data-node={`${ref.sub}:${ref.index}`}
                        data-node-selected={isSel ? '' : undefined}
                        style={{ cursor: 'move' }}
                        onPointerDown={(e) => grabNode(e, ref, 'anchor', n, n)}
                      />
                    )
                  })}
                </g>
              )}

              {/* Any other tool (and the Nodes tool's further shapes): the selection's outlines alone, so a
                  shape picked in the Shapes list always shows on the drawing. */}
              {!box && selectedPaths.length > 0 && (
                <g data-selection-outline={selectedPaths.length} pointerEvents="none">
                  {selectedPaths.map((p) => (p === selected ? null : <SelectedOutline key={p.id} d={p.d} />))}
                </g>
              )}

              {tool === 'gradient' && props.gradient && !props.picking && (
                <g
                  data-gradient-layer=""
                  style={{ touchAction: 'none' }}
                  onPointerMove={(e) => {
                    const d = gradientDrag.current
                    const at = toSvg(e)
                    if (!d || !at) return
                    if (!d.moved && Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) < 3) return
                    d.moved = true
                    if (d.end === 'b') props.gradient!.onLine(d.other, at)
                    else props.gradient!.onLine(at, d.other)
                  }}
                  onPointerUp={(e) => {
                    const d = gradientDrag.current
                    gradientDrag.current = null
                    if (!d) return
                    if (d.moved) return props.gradient!.onDone()
                    // A click, not a drag: select the shape under it (or nothing).
                    if (!d.fresh) return
                    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => (el as SVGElement).dataset?.pathId) as SVGElement | undefined
                    props.onSelect(hit?.dataset.pathId ?? null, e.shiftKey ? 'toggle' : 'set')
                  }}
                  onPointerCancel={() => (gradientDrag.current = null)}
                >
                  {/* The whole canvas: a drag anywhere draws the gradient's line. */}
                  <rect
                    x={-1e5}
                    y={-1e5}
                    width={2e5}
                    height={2e5}
                    fill="transparent"
                    style={{ cursor: 'crosshair', pointerEvents: 'all' }}
                    onPointerDown={(e) => {
                      const at = toSvg(e)
                      if (!at || e.button !== 0) return
                      e.currentTarget.setPointerCapture(e.pointerId)
                      gradientDrag.current = { end: 'b', other: at, from: { x: e.clientX, y: e.clientY }, moved: false, fresh: true }
                    }}
                  />
                  {props.gradient.line &&
                    (() => {
                      const { a, b } = props.gradient.line
                      const grab = (end: 'a' | 'b') => (e: RPointerEvent<SVGCircleElement>) => {
                        e.stopPropagation()
                        e.currentTarget.setPointerCapture(e.pointerId)
                        gradientDrag.current = { end, other: end === 'a' ? b : a, from: { x: e.clientX, y: e.clientY }, moved: false, fresh: false }
                      }
                      return (
                        <g data-gradient-line={props.gradient.radial ? 'radial' : 'linear'}>
                          {props.gradient.radial && <circle cx={a.x} cy={a.y} r={Math.hypot(b.x - a.x, b.y - a.y)} fill="none" stroke="rgb(0 0 0 / 0.6)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
                          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgb(0 0 0 / 0.6)" strokeWidth={4} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ffffff" strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                          {/* The start is hollow, the end solid: which way it runs at a glance. */}
                          <circle cx={a.x} cy={a.y} r={7 * unit} fill="#ffffff" stroke="#16201c" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: 'move', pointerEvents: 'all' }} data-gradient-handle="a" onPointerDown={grab('a')} />
                          <circle cx={b.x} cy={b.y} r={7 * unit} fill="#16201c" stroke="#ffffff" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: 'move', pointerEvents: 'all' }} data-gradient-handle="b" onPointerDown={grab('b')} />
                        </g>
                      )
                    })()}
                </g>
              )}

              {box && (
                <g data-selection-box={props.selectedIds.length}>
                  {selectedPaths.length > 1 &&
                    selectedPaths.map((p) => <SelectedOutline key={p.id} d={p.d} />)}
                  {selectedPaths.length === 1 && <SelectedOutline d={selectedPaths[0].d} />}
                  <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="var(--c-accent)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  {(() => {
                    const top = handlePoint(box, { h: 0, v: -1 })
                    const knob = { x: top.x, y: top.y - ROTATE_PX * unit }
                    const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
                    return (
                      <g>
                        <line x1={top.x} y1={top.y} x2={knob.x} y2={knob.y} stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                        <circle
                          cx={knob.x}
                          cy={knob.y}
                          r={(BOX_PX / 2 + 1) * unit}
                          fill="var(--c-paper)"
                          stroke="var(--c-accent)"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                          data-rotate-handle=""
                          style={{ cursor: 'grab' }}
                          onPointerDown={(e) => {
                            const p = toSvg(e)
                            if (p) startDrag(e, { kind: 'rotate', centre, start: angleAt(centre, p), from: { x: e.clientX, y: e.clientY }, moved: false, last: null })
                          }}
                        />
                      </g>
                    )
                  })()}
                  {HANDLE_SET.map((k) => {
                    const at = handlePoint(box, k)
                    const s = BOX_PX * unit
                    return (
                      <rect
                        key={`${k.h}${k.v}`}
                        x={at.x - s / 2}
                        y={at.y - s / 2}
                        width={s}
                        height={s}
                        fill="var(--c-paper)"
                        stroke="var(--c-accent)"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        data-box-handle={`${k.h},${k.v}`}
                        style={{ cursor: CURSORS[`${k.h}${k.v}`] }}
                        onPointerDown={(e) => {
                          const p = toSvg(e)
                          if (p) startDrag(e, { kind: 'scale', handle: k, box, grab: { x: at.x - p.x, y: at.y - p.y }, from: { x: e.clientX, y: e.clientY }, moved: false, last: null })
                        }}
                      />
                    )
                  })}
                </g>
              )}

              {snapAt && <circle cx={snapAt.x} cy={snapAt.y} r={6 * unit} fill="none" stroke="var(--c-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" data-snap-at="" />}
              {marquee && (
                <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="var(--c-accent-dim)" stroke="var(--c-accent)" strokeWidth={1} strokeDasharray={marquee.contain ? undefined : '3 3'} vectorEffect="non-scaling-stroke" pointerEvents="none" data-marquee={marquee.contain ? 'contain' : 'touch'} />
              )}

              {tool === 'mirror' && props.axis && <AxisOverlay axis={props.axis} width={width} height={height} unit={unit} onGrab={(e) => startDrag(e, { kind: 'axis' })} />}

              {/* The eyedropper and the Fill tool: over everything, so the click picks or fills instead of selecting. */}
              {aiming && (
                <rect
                  width={width}
                  height={height}
                  fill="transparent"
                  data-picker={props.picking ? '' : undefined}
                  data-fill-target={props.picking ? undefined : ''}
                  style={{ cursor: props.picking ? 'crosshair' : 'cell', outline: 'none' }}
                  tabIndex={0}
                  role="application"
                  aria-label={props.picking ? 'Pick a color. Arrow keys move the crosshair, Enter picks the color under it.' : 'Fill. Arrow keys move the crosshair, Enter fills under it.'}
                  onKeyDown={onAimKey}
                  onFocus={() => {
                    setCrossShown(true)
                    setCross((c) => c ?? { x: width / 2, y: height / 2 })
                  }}
                  onBlur={() => setCrossShown(false)}
                  onPointerDown={(e) => {
                    // Left button (or a touch or pen) only: a right-click is for the menu, a middle-drag pans.
                    if (e.button !== 0) return
                    e.stopPropagation()
                    e.preventDefault()
                    const p = toSvg(e)
                    if (p) (props.picking ? props.onPick : props.onFill)(p)
                  }}
                />
              )}
              {aiming && crossShown && cross && <Crosshair at={cross} unit={unit} />}
              {(tool === 'pen' || tool === 'shape' || tool === 'erase' || tool === 'knife') && !props.picking && props.draw && (
                <DrawLayer tool={tool} width={width} height={height} unit={unit} toSvg={toSvg} {...props.draw} />
              )}
            </svg>

            {allNodes && allNodes.length > MAX_OVERLAY_NODES && (
              <p className="absolute bottom-2 left-2 rounded bg-paper/90 px-2 py-1 text-[12px] text-ink-muted shadow-sm" role="status">
                {allNodes.length.toLocaleString()} nodes is too many to draw. Select a shape to see its own.
              </p>
            )}

            {mode === 'split' && (
              <div
                role="slider"
                tabIndex={0}
                aria-label="Comparison split. Left is the original, right is the SVG."
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(split)}
                onKeyDown={onSplitKey}
                onPointerDown={(e) => startDrag(e, { kind: 'split' })}
                className="group absolute top-0 bottom-0 -ml-3 w-6 cursor-ew-resize"
                style={{ left: `${split}%`, touchAction: 'none' }}
              >
                {/* White with a dark edge, so the line shows on any artwork; the handle in the site's mustard. */}
                <div className="mx-auto h-full w-0.5 bg-white shadow-[0_0_0_1px_rgb(22_32_28/0.55)]" />
                <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#16201c] bg-mark text-mark-ink shadow-sm">
                  <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
                    <path d="M5 3 1 7l4 4M9 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  </svg>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {props.rulers && (
        <Rulers ref={rulersRef} mat={matRef} sheet={sheetRef} measure={rulersMeasure} view={view} unit={unit} width={width} height={height} guides={props.rulers.guides} onGuides={props.rulers.onGuides} per={props.rulers.per} hideGuides={props.rulers.hideGuides} />
      )}
    </>
  )
}
