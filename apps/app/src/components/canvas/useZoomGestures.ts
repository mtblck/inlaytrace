/** Zooming and panning the canvas: wheel, pinch, keys, touch and the view tools, each holding the point under it still. */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { anchorScroll, effective, snap, step, wheelFactor, type Zoom } from '../../lib/zoom'

/** A finger may wander this far, on screen, and still count as a tap. */
const TAP_PX = 10
/** Holding a finger still this long, in ms, hands the press to the tool, as a mouse press would (a marquee, a move). */
const HOLD_MS = 450

/** What the canvas reads at the moment of an event: kept in refs, as several wheel events can arrive before React re-renders. */
export type ZoomLive = { scale: number; fitScale: number; onZoom: (z: Zoom) => void; view: unknown; viewTouch: boolean }

export function useZoomGestures(o: {
  matRef: RefObject<HTMLDivElement | null>
  sheetRef: RefObject<HTMLDivElement | null>
  rulersRef: RefObject<HTMLDivElement | null>
  rulersMeasure: RefObject<(() => void) | null>
  live: RefObject<ZoomLive>
  holdPasses: RefObject<() => boolean>
  touchDrags: RefObject<(at: EventTarget | null) => boolean>
  w: number
  h: number
  scale: number
}) {
  const { matRef, sheetRef, rulersRef, rulersMeasure, live, holdPasses, touchDrags, w, h, scale } = o
  // The sheet's last on-screen rect, the point a pending zoom should hold
  // still, and the scale the next wheel event builds on (several can arrive
  // before React re-renders).
  const lastRect = useRef<DOMRect | null>(null)
  const anchor = useRef<{ x: number; y: number } | null>(null)
  const target = useRef(scale)
  /** Where the mouse is over the canvas: the point the zoom keys hold still. */
  const pointer = useRef<{ x: number; y: number } | null>(null)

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
  }, [w, h, scale, matRef, sheetRef])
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
      if (!view || e.button !== 0) return
      // A finger arrives here as a tap, handed on by the touch handling above (which pans and pinches itself).
      const tap = e.pointerType === 'touch'
      if (tap && !(replaying && live.current.viewTouch)) return
      // The Split handle still drags.
      if (e.target instanceof Element && e.target.closest('[role="slider"]')) return
      e.stopPropagation()
      e.preventDefault()
      if (view === 'zoom') {
        const { fitScale } = live.current
        return zoomTo(effective(step(target.current, fitScale, e.altKey || e.shiftKey ? -1 : 1), fitScale), { x: e.clientX, y: e.clientY })
      }
      if (tap) return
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
    // Two quick clicks are two zooms, not the double-click that opens a shape's nodes or adds one.
    const onViewDouble = (e: MouseEvent) => {
      if (!live.current.view || (e.target instanceof Element && e.target.closest('[role="slider"]'))) return
      keep(e)
    }
    mat.addEventListener('dblclick', onViewDouble, true)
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
      mat.removeEventListener('dblclick', onViewDouble, true)
      mat.removeEventListener('pointerdown', onViewDown, true)
      mat.removeEventListener('pointermove', onViewMove)
      mat.removeEventListener('pointerup', onViewUp)
      mat.removeEventListener('pointercancel', onViewUp)
      mat.removeEventListener('gesturestart', onGestureStart)
      mat.removeEventListener('gesturechange', onGestureChange)
      mat.removeEventListener('scroll', onScroll)
      window.removeEventListener('keydown', onKey)
    }
    // The refs never change: the listeners go on once and read what's current through them.
  }, [matRef, sheetRef, rulersRef, rulersMeasure, live, holdPasses, touchDrags])
  return { pointer }
}
