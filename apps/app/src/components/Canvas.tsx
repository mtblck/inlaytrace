import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react'
import { RAIL_ROOM, useWide } from './Workspace'
import { CUT_COLOR, type ShownPath } from '../lib/doc'
import type { StickerShapes } from '../lib/sticker'
import { turnRadius, turnSlice, type Axis } from '../lib/mirror'
import { isSmooth, parsePath, type NodePart, type NodeRef, type PathNode, type Pt, type Subpath } from '../lib/pathdata'
import { angleAt, HANDLE_SET, handlePoint, hasRef, normRect, pathBounds, rotateAbout, scaleFromHandle, translate, union, type Affine, type Box, type Handle, type MarqueeHow } from '../lib/transform'
import type { Gradient } from '../lib/svg'
import { DrawLayer, type DrawLayerProps } from './DrawLayer'
import { anchorScroll, effective, snap, step, wheelFactor, type Zoom } from '../lib/zoom'
import { SNAP_PX, SnapIndex, snapMove, snapPoint, type SnapSettings } from '../lib/snap'
import { RULER_PX, type Guide } from '../lib/rulers'
import { Rulers } from './Rulers'

export type ViewMode = 'split' | 'difference' | 'vector'
export type Tool = 'select' | 'nodes' | 'mirror' | 'fill' | 'gradient' | 'pen' | 'shape' | 'erase' | 'knife'
/** How a click or marquee combines with the current selection: Shift adds (or toggles), Alt removes. */
export type SelectMode = 'set' | 'add' | 'toggle' | 'subtract'
export type Overlays = { paths: boolean; pathColor: string; nodes: boolean; nodeColor: string }
export type { ShownPath }

type Props = {
  imageUrl: string
  /** The shapes drawn (hidden ones left out). */
  paths: ShownPath[]
  /** Shapes drawn but not clickable (#209): a click goes through to what's underneath. */
  locked?: ReadonlySet<string>
  width: number
  height: number
  mode: ViewMode
  /** Screen pixels per original-image pixel, or null to fit the window. */
  zoom: Zoom
  /** The original image's width in pixels, which 100% is measured against. */
  naturalWidth: number
  onZoom: (zoom: Zoom) => void
  /** Reports the fit-to-window scale whenever the window or image changes. */
  onFitScale: (scale: number) => void
  tool: Tool
  overlays: Overlays
  /** Drawn behind every shape, as it will be exported; null is transparent. */
  background: string | null
  /** A sticker's backing, behind the background, and its cut line; its box can reach past the drawing, and the fit makes room for it. */
  sticker?: StickerShapes | null
  /** Selected shapes. In the Nodes tool only the first is edited. */
  selectedIds: string[]
  /** Selected nodes of the shape being edited with the Nodes tool. */
  selectedNodes: NodeRef[]
  axis: Axis | null
  onSelect: (id: string | null, mode?: SelectMode) => void
  /**
   * The Gradient tool: the selection's gradient line (`a` to `b`, SVG units; null
   * when it has none yet), and a drag that sets it. `onDone` ends a drag (one undo step).
   */
  gradient?: { line: { a: Pt; b: Pt } | null; radial: boolean; onLine: (a: Pt, b: Pt) => void; onDone: () => void }
  onSelectNodes: (refs: NodeRef[], mode: SelectMode) => void
  /** A finished marquee, in SVG units: picking shapes it touches, or with ⌘/Ctrl held only those wholly inside. */
  onMarquee: (rect: Box, mode: SelectMode, how: MarqueeHow) => void
  /** Double-click on a shape with the Select tool: edit its nodes. */
  onEnterNodes: (id: string) => void
  /**
   * Called on every pointer move while dragging a node or handle; `end` on
   * release. `smooth` asks for the opposite handle to stay in line.
   */
  onDragNode: (ref: NodeRef, part: NodePart, to: Pt, phase: 'move' | 'end', smooth: boolean) => void
  /** Moving, scaling or rotating the selected shapes: `m` is relative to where the drag began. */
  onTransform: (m: Affine, phase: 'move' | 'end') => void
  /** Double-click on the edited shape's outline with the Nodes tool: add a node there (SVG units). */
  onAddNode: (at: Pt) => void
  /** The eyedropper is armed: the next click on the image picks a colour from the original there (SVG units). */
  picking: boolean
  onPick: (at: Pt) => void
  /** A view tool in hand (Trace, Sticker & Cut): a mouse drag moves around the image, or a click zooms in (Alt or Shift: out). */
  view?: 'move' | 'zoom' | null
  /** The Fill tool's click (SVG units): fill the shape or the area there. */
  onFill: (at: Pt) => void
  /** The mirror axis or turn centre, dragged to a new place. */
  onAxis: (axis: Axis) => void
  /** Snapping for node and shape drags (#213); ⌘/Ctrl held turns it off for that drag. */
  snapping?: SnapSettings
  /** The Pen and Shape tools (#210), the Eraser and the Knife (#211): their settings and what they hand back. */
  draw?: Omit<DrawLayerProps, 'tool' | 'width' | 'height' | 'unit' | 'toSvg'>
  /** Rulers along the top and left, and the guides dragged out of them; null or absent hides both. */
  rulers?: { guides: Guide[]; onGuides: (next: Guide[]) => void; per?: number; hideGuides?: boolean } | null
}

// On-screen sizes, constant at every zoom: divided by the sheet's scale to get
// SVG units, so a node is always a 7 px square and a handle a 3 px dot.
const NODE_PX = 7
const HANDLE_PX = 3
const HIT_PX = 10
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
/** A finger may wander this far, on screen, and still count as a tap. */
const TAP_PX = 10
/** Holding a finger still this long, in ms, hands the press to the tool, as a mouse press would (a marquee, a move). */
const HOLD_MS = 450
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

  // ---- Zoom around a point ------------------------------------------------------
  // The sheet's last on-screen rect, the point a pending zoom should hold
  // still, and the scale the next wheel event builds on (several can arrive
  // before React re-renders).
  const sheetRef = useRef<HTMLDivElement>(null)
  const lastRect = useRef<DOMRect | null>(null)
  const anchor = useRef<{ x: number; y: number } | null>(null)
  const target = useRef(scale)
  const pointer = useRef<{ x: number; y: number } | null>(null)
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

  useLayoutEffect(() => {
    const mat = matRef.current
    const sheet = sheetRef.current
    if (!mat || !sheet) return
    const before = lastRect.current
    const after = sheet.getBoundingClientRect()
    if (before && (before.width !== after.width || before.height !== after.height)) {
      const m = mat.getBoundingClientRect()
      const at = anchor.current ?? { x: m.left + m.width / 2, y: m.top + m.height / 2 }
      const { dx, dy } = anchorScroll(before, after, at.x, at.y)
      mat.scrollLeft += dx
      mat.scrollTop += dy
    }
    anchor.current = null
    target.current = scale
    lastRect.current = sheet.getBoundingClientRect()
  }, [w, h, scale])
  // After the scroll above has been adjusted, so the rulers read where the sheet ends up.
  useLayoutEffect(() => rulersMeasure.current?.())

  useEffect(() => {
    const mat = matRef.current
    if (!mat) return
    const zoomTo = (next: number, at: { x: number; y: number } | null) => {
      const { fitScale, onZoom } = live.current
      target.current = next
      anchor.current = at
      onZoom(snap(next, fitScale))
    }
    // A trackpad pinch is a wheel event with ctrlKey set (Chrome, Firefox, Edge);
    // ⌘/Ctrl + mouse wheel zooms too. Plain scrolling is left alone.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomTo(target.current * wheelFactor(e.deltaY, e.deltaMode), { x: e.clientX, y: e.clientY })
    }
    // Safari reports trackpad pinches as gesture events instead. On an iPhone or iPad it sends them for
    // two fingers too, which the touch handling below already zooms with: those it only keeps from the page.
    type Gesture = UIEvent & { scale: number; clientX: number; clientY: number }
    let base = 1
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      base = target.current
    }
    const onGestureChange = (e: Event) => {
      const g = e as Gesture
      e.preventDefault()
      if (fingers.size) return
      zoomTo(base * g.scale, { x: g.clientX, y: g.clientY })
    }

    // ---- Touch: a pinch or a pan never selects; a tap does ----------------------
    // A finger's press is held back from the canvas until it says what it is. Lifted
    // where it landed, it was a tap, and the press and lift go through, so it selects
    // (a shape, a node, or nothing). A second finger makes it a pinch: the two zoom and
    // pan, and the canvas never hears of either. A finger that slides drags what is
    // under it if that is something to drag (a selected shape or its handles, a node,
    // the split or the mirror axis, or anything when drawing) and pans otherwise; one
    // held still for HOLD_MS first goes through as it lands, as a mouse press would,
    // so a drag after it draws a marquee or moves the shape under it. Mice and pens are
    // left alone.
    const fingers = new Map<number, { x: number; y: number }>()
    let held: { e: PointerEvent; timer: number } | null = null
    /** What the fingers are doing: deciding, panning, pinching, or `pass`: handed to the canvas. */
    let gesture: 'hold' | 'pan' | 'pinch' | 'pass' | null = null
    let last = { x: 0, y: 0 }
    let pinch: { d: number; scale: number } | null = null
    let replaying = false
    /** The finger whose press was handed to the canvas: while it drags, other fingers are kept from the canvas. */
    let passId: number | null = null
    const two = () => {
      const [a, b] = [...fingers.values()]
      return { d: Math.hypot(b.x - a.x, b.y - a.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
    }
    /** Send the held press on to the canvas, where it landed. */
    const release = () => {
      if (!held) return
      const { e } = held
      clearTimeout(held.timer)
      held = null
      passId = e.pointerId
      const to = e.target instanceof Element && e.target.isConnected ? e.target : document.elementFromPoint(e.clientX, e.clientY)
      if (!to) return
      replaying = true
      try {
        to.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: e.pointerId,
            pointerType: 'touch',
            isPrimary: e.isPrimary,
            clientX: e.clientX,
            clientY: e.clientY,
            screenX: e.screenX,
            screenY: e.screenY,
            width: e.width,
            height: e.height,
            pressure: e.pressure,
            button: 0,
            buttons: 1,
          }),
        )
      } finally {
        replaying = false
      }
    }
    const drop = () => {
      if (held) clearTimeout(held.timer)
      held = null
    }
    const keep = (e: Event) => {
      e.stopPropagation()
      if (e.cancelable) e.preventDefault()
    }
    const onTouchDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || replaying) return
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      // A finger added to a drag already under way is ignored: the drag carries on.
      if (gesture === 'pass') return keep(e)
      keep(e)
      if (fingers.size === 1) {
        gesture = 'hold'
        passId = null
        last = { x: e.clientX, y: e.clientY }
        held = {
          e,
          timer: window.setTimeout(() => {
            // Fill and the eyedropper act on a tap only, so a held finger that then pans changes nothing.
            if (gesture !== 'hold' || !holdPasses.current()) return
            gesture = 'pass'
            release()
          }, HOLD_MS),
        }
        return
      }
      drop()
      gesture = 'pinch'
      pinch = { d: Math.max(1, two().d), scale: target.current }
      last = two().mid
    }
    const onTouchMove = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || replaying || !fingers.has(e.pointerId)) return
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (gesture === 'pass') return e.pointerId === passId ? undefined : keep(e)
      if (gesture === 'hold' && held) {
        if (Math.hypot(e.clientX - held.e.clientX, e.clientY - held.e.clientY) < TAP_PX) return keep(e)
        if (touchDrags.current(held.e.target)) {
          // The press goes through where it landed, then this move after it, so the drag starts from there.
          gesture = 'pass'
          release()
          return
        }
        drop()
        gesture = 'pan'
      }
      keep(e)
      if (gesture === 'pan') {
        mat.scrollLeft -= e.clientX - last.x
        mat.scrollTop -= e.clientY - last.y
        last = { x: e.clientX, y: e.clientY }
      } else if (gesture === 'pinch' && pinch && fingers.size >= 2) {
        const { d, mid } = two()
        mat.scrollLeft -= mid.x - last.x
        mat.scrollTop -= mid.y - last.y
        last = mid
        zoomTo(pinch.scale * (d / pinch.d), mid)
      }
    }
    const onTouchUp = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || replaying || !fingers.has(e.pointerId)) return
      fingers.delete(e.pointerId)
      if (gesture === 'pass') {
        const mine = e.pointerId === passId
        if (!fingers.size) {
          gesture = null
          passId = null
        }
        // The dragging finger's lift ends its drag; another finger's lift is none of the canvas's business.
        return mine ? undefined : keep(e)
      }
      if (gesture === 'hold' && e.type === 'pointerup') {
        // A tap: the press goes through, then this lift, so the canvas sees a click.
        gesture = null
        release()
        return
      }
      keep(e)
      drop()
      if (!fingers.size) {
        gesture = null
        pinch = null
      } else if (gesture === 'pinch' && fingers.size === 1) {
        // One finger of a pinch lifted: the other pans until it lifts too.
        gesture = 'pan'
        pinch = null
        last = [...fingers.values()][0]
      }
    }
    // A long press would bring up the phone's own menu over the canvas.
    const onContextMenu = (e: Event) => {
      if (fingers.size) e.preventDefault()
    }
    const onScroll = () => {
      if (sheetRef.current) lastRect.current = sheetRef.current.getBoundingClientRect()
      rulersMeasure.current?.()
    }
    // ⌘/Ctrl + = − 0 1 while the pointer is over the canvas or focus is inside it.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      if (!pointer.current && !mat.contains(document.activeElement) && !rulersRef.current?.contains(document.activeElement) && !rulersRef.current?.querySelector(':hover')) return
      const { fitScale, onZoom } = live.current
      const at = pointer.current
      if (e.key === '=' || e.key === '+') zoomTo(effective(step(target.current, fitScale, 1), fitScale), at)
      else if (e.key === '-' || e.key === '_') zoomTo(effective(step(target.current, fitScale, -1), fitScale), at)
      else if (e.key === '0') {
        anchor.current = null
        onZoom(null)
      } else if (e.key === '1') zoomTo(1, at)
      else return
      e.preventDefault()
    }
    // ---- A view tool in hand: the mouse moves around the image or zooms, and nothing under it is clicked ----
    let viewDrag: { id: number; x: number; y: number; left: number; top: number } | null = null
    const onViewDown = (e: PointerEvent) => {
      const view = live.current.view
      if (!view || e.pointerType === 'touch' || e.button !== 0) return
      // The Split handle still drags.
      if (e.target instanceof Element && e.target.closest('[role="slider"]')) return
      e.stopPropagation()
      e.preventDefault()
      if (view === 'zoom') {
        const { fitScale } = live.current
        return zoomTo(effective(step(target.current, fitScale, e.altKey || e.shiftKey ? -1 : 1), fitScale), { x: e.clientX, y: e.clientY })
      }
      viewDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: mat.scrollLeft, top: mat.scrollTop }
      mat.setPointerCapture(e.pointerId)
      mat.dataset.viewDrag = ''
    }
    const onViewMove = (e: PointerEvent) => {
      if (!viewDrag || e.pointerId !== viewDrag.id) return
      mat.scrollLeft = viewDrag.left - (e.clientX - viewDrag.x)
      mat.scrollTop = viewDrag.top - (e.clientY - viewDrag.y)
    }
    const onViewUp = (e: PointerEvent) => {
      if (!viewDrag || e.pointerId !== viewDrag.id) return
      viewDrag = null
      delete mat.dataset.viewDrag
    }
    mat.addEventListener('pointerdown', onViewDown, true)
    mat.addEventListener('pointermove', onViewMove)
    mat.addEventListener('pointerup', onViewUp)
    mat.addEventListener('pointercancel', onViewUp)
    mat.addEventListener('wheel', onWheel, { passive: false })
    mat.addEventListener('gesturestart', onGestureStart)
    mat.addEventListener('gesturechange', onGestureChange)
    mat.addEventListener('scroll', onScroll, { passive: true })
    mat.addEventListener('pointerdown', onTouchDown, true)
    mat.addEventListener('pointermove', onTouchMove, true)
    mat.addEventListener('pointerup', onTouchUp, true)
    mat.addEventListener('pointercancel', onTouchUp, true)
    mat.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('keydown', onKey)
    return () => {
      drop()
      mat.removeEventListener('pointerdown', onTouchDown, true)
      mat.removeEventListener('pointermove', onTouchMove, true)
      mat.removeEventListener('pointerup', onTouchUp, true)
      mat.removeEventListener('pointercancel', onTouchUp, true)
      mat.removeEventListener('contextmenu', onContextMenu)
      mat.removeEventListener('wheel', onWheel)
      mat.removeEventListener('pointerdown', onViewDown, true)
      mat.removeEventListener('pointermove', onViewMove)
      mat.removeEventListener('pointerup', onViewUp)
      mat.removeEventListener('pointercancel', onViewUp)
      mat.removeEventListener('gesturestart', onGestureStart)
      mat.removeEventListener('gesturechange', onGestureChange)
      mat.removeEventListener('scroll', onScroll)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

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

/** The keyboard crosshair (#223): a ring with four ticks, light over dark so it shows on any artwork. */
function Crosshair({ at, unit }: { at: Pt; unit: number }) {
  const r = 7 * unit
  const t = 14 * unit
  const ticks = `M${at.x - t} ${at.y}H${at.x - r}M${at.x + r} ${at.y}H${at.x + t}M${at.x} ${at.y - t}V${at.y - r}M${at.x} ${at.y + r}V${at.y + t}`
  return (
    <g pointerEvents="none" data-crosshair={`${Math.round(at.x)},${Math.round(at.y)}`}>
      {(['rgb(22 32 28 / 0.7)', 'white'] as const).map((stroke, i) => (
        <g key={stroke} fill="none" stroke={stroke} strokeWidth={i ? 1.5 : 3.5} vectorEffect="non-scaling-stroke">
          <circle cx={at.x} cy={at.y} r={r} />
          <path d={ticks} />
        </g>
      ))}
    </g>
  )
}

// Each shape is its own memoised element: dragging a node changes one path,
// and the thousands of others in a busy trace skip re-rendering entirely.
const VectorPath = memo(function VectorPath({ id, d, fill, stroke, gradient, opacity }: { id: string; d: string; fill: string; stroke?: number; gradient?: Gradient; opacity?: number }) {
  // A centerline stroke: drawn in its colour, not filled, as it will be exported.
  if (stroke) return <path d={d} fill="none" stroke={fill} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" opacity={opacity} />
  if (!gradient) return <path d={d} fill={fill} opacity={opacity} />
  // Not the export's ids: the exported SVG may be shown on the same page.
  const gid = `canvas-gr-${id}`
  return (
    <>
      <defs>
        <GradientDef g={gradient} id={gid} />
      </defs>
      <path d={d} fill={`url(#${gid}) ${fill}`} opacity={opacity} />
    </>
  )
})
function GradientDef({ g, id }: { g: Gradient; id: string }) {
  const stops = g.stops.map((s, i) => <stop key={i} offset={s.offset} stopColor={s.color} />)
  const transform = g.transform ? `matrix(${g.transform.join(' ')})` : undefined
  return g.type === 'linear' ? (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} gradientTransform={transform}>
      {stops}
    </linearGradient>
  ) : (
    <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={g.cx} cy={g.cy} r={g.r} gradientTransform={transform}>
      {stops}
    </radialGradient>
  )
}
const OutlinePath = memo(function OutlinePath({ d }: { d: string }) {
  return <path d={d} vectorEffect="non-scaling-stroke" />
})
type HitProps = { id: string; d: string; stroke?: number; unit: number; movable: boolean; onDown: (e: RPointerEvent, id: string) => void; onDouble: (id: string) => void }
const HitPath = memo(function HitPath({ id, d, stroke, unit, movable, onDown, onDouble }: HitProps) {
  return (
    <path
      d={d}
      fill="transparent"
      // A stroke is hit on its line (at least HIT_PX across on screen), not on the area it encloses.
      {...(stroke ? { fill: 'none', stroke: 'transparent', strokeWidth: Math.max(stroke, HIT_PX * unit), pointerEvents: 'stroke' } : { pointerEvents: 'fill' })}
      data-path-id={id}
      style={{ cursor: movable ? 'move' : 'pointer' }}
      onPointerDown={(e) => onDown(e, id)}
      onDoubleClick={() => onDouble(id)}
    />
  )
})

/** A rotation about the drag's centre by how far the pointer has swung round it; Shift snaps to 15°. */
function rotateBy(d: { centre: Pt; start: number }, p: Pt, snap: boolean) {
  let deg = angleAt(d.centre, p) - d.start
  if (snap) deg = Math.round(deg / 15) * 15
  return rotateAbout(d.centre, deg)
}

/** A move from `start` to `p`; with Shift, along whichever axis moved further. */
function moveBy(start: Pt, p: Pt, constrain: boolean) {
  let dx = p.x - start.x
  let dy = p.y - start.y
  if (constrain) {
    if (Math.abs(dx) >= Math.abs(dy)) dy = 0
    else dx = 0
  }
  return translate(dx, dy)
}

/**
 * The mirror axis, a draggable line with the side being replaced washed out;
 * or for a turn, the circle it applies in, washed out but for the kept slice,
 * and a draggable centre.
 */
function AxisOverlay({ axis, width, height, unit, onGrab }: { axis: Axis; width: number; height: number; unit: number; onGrab: (e: RPointerEvent) => void }) {
  if (axis.orientation === 'rotation') {
    const { cx, cy } = axis
    const { from, to } = turnSlice(axis.order)
    const r = turnRadius(axis, width, height)
    const ray = (t: number) => `${cx + r * Math.cos(t)} ${cy + r * Math.sin(t)}`
    const large = to - from > Math.PI ? 1 : 0
    const circle = `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
    // What gets replaced: the circle with the kept slice cut out (even-odd).
    const wedge = `M${cx} ${cy}L${ray(from)}A${r} ${r} 0 ${large} 1 ${ray(to)}Z`
    const edges = `M${ray(from)}L${cx} ${cy}L${ray(to)}`
    return (
      <g data-overlay="axis">
        <path d={circle + wedge} fillRule="evenodd" fill="var(--c-paper)" opacity={0.55} pointerEvents="none" />
        <path d={circle} fill="none" stroke="var(--c-accent)" strokeWidth={1} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        <path d={edges} fill="none" stroke="var(--c-accent)" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        <circle cx={cx} cy={cy} r={5 * unit} fill="var(--c-accent)" pointerEvents="none" />
        <circle cx={cx} cy={cy} r={HIT_PX * unit} fill="transparent" style={{ cursor: 'move' }} onPointerDown={onGrab} data-axis-handle="" />
      </g>
    )
  }
  const v = axis.orientation === 'vertical'
  const a = axis.position
  // The discarded side, which the reflection will replace.
  const gone = v
    ? axis.keep === 'start'
      ? { x: a, y: 0, width: width - a, height }
      : { x: 0, y: 0, width: a, height }
    : axis.keep === 'start'
      ? { x: 0, y: a, width, height: height - a }
      : { x: 0, y: 0, width, height: a }
  const line = v ? { x1: a, y1: 0, x2: a, y2: height } : { x1: 0, y1: a, x2: width, y2: a }
  return (
    <g data-overlay="axis">
      <rect {...gone} fill="var(--c-paper)" opacity={0.55} pointerEvents="none" />
      <line {...line} stroke="var(--c-accent)" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
      <line {...line} stroke="transparent" strokeWidth={HIT_PX * 2 * unit} style={{ cursor: v ? 'ew-resize' : 'ns-resize' }} onPointerDown={onGrab} data-axis-handle="" />
    </g>
  )
}

/** The axis dragged to `p`: kept on the picture, to a tenth of a unit. */
function moveAxis(axis: Axis, p: Pt, width: number, height: number): Axis {
  const clamp = (n: number, max: number) => Math.round(Math.min(max, Math.max(0, n)) * 10) / 10
  if (axis.orientation === 'rotation') return { ...axis, cx: clamp(p.x, width), cy: clamp(p.y, height) }
  return { ...axis, position: axis.orientation === 'vertical' ? clamp(p.x, width) : clamp(p.y, height) }
}

/**
 * A selected shape's outline: the accent line over a dark one, so it shows on
 * any fill (the accent alone is lost on a yellow or cream shape).
 */
function SelectedOutline({ d }: { d: string }) {
  return (
    <g pointerEvents="none" fill="none" data-selected-outline="">
      <path d={d} stroke="rgb(0 0 0 / 0.6)" strokeWidth={4} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={d} stroke="var(--c-accent)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </g>
  )
}
