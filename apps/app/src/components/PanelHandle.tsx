/**
 * The grip at the top of the options panel on a phone (below lg). Dragging it down
 * tucks the panel away, leaving the grip and the row under it (Split, Diff, Vector and
 * Download; in Clean up, the stats and Download), so the canvas gets the screen;
 * dragging it up, or tapping it, brings the panel back. The canvas column follows the finger while it
 * drags, then settles open or tucked away.
 */
import { useRef, type PointerEvent as RPointerEvent, type RefObject } from 'react'

/** How far, on screen, a drag must travel to change the panel's state. */
const SETTLE_PX = 48

export function PanelHandle(p: {
  down: boolean
  onDown: (down: boolean) => void
  column: RefObject<HTMLElement | null>
  aside: RefObject<HTMLElement | null>
  /** The panel keeps its stats bar when tucked away (Clean up, which has no view row above it). */
  keepBar: boolean
}) {
  const drag = useRef<{ y: number; h: number; min: number; max: number; moved: boolean } | null>(null)
  /** The last press became a drag, so the click that follows it is not a tap. */
  const dragged = useRef(false)

  const onPointerDown = (e: RPointerEvent<HTMLButtonElement>) => {
    const col = p.column.current
    const aside = p.aside.current
    if (!col || !aside || e.button !== 0) return
    const h = col.getBoundingClientRect().height
    // Open, the canvas takes its share of the screen; tucked away, the panel keeps at most its stats bar.
    const open = Math.round(window.innerHeight * 0.46)
    const bar = p.keepBar ? (aside.querySelector<HTMLElement>('[data-export-bar]')?.offsetHeight ?? 0) : 0
    const pad = parseFloat(getComputedStyle(aside).paddingBottom) || 0
    const tucked = p.down ? h : h + aside.clientHeight - bar - pad
    drag.current = { y: e.clientY, h, min: Math.min(open, h), max: Math.max(tucked, h), moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    const col = p.column.current
    if (!d || !col) return
    const dy = e.clientY - d.y
    // A finger wobbles: under 10 px (the canvas's tap allowance) the press is still a tap.
    if (!d.moved && Math.abs(dy) < 10) return
    d.moved = true
    col.style.height = `${Math.min(d.max, Math.max(d.min, d.h + dy))}px`
    col.style.flex = 'none'
  }
  const onPointerUp = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    drag.current = null
    const col = p.column.current
    if (!d || !col) return
    col.style.height = ''
    col.style.flex = ''
    if (!d.moved || e.type === 'pointercancel') return
    const dy = e.clientY - d.y
    if (!p.down && dy > SETTLE_PX) p.onDown(true)
    else if (p.down && dy < -SETTLE_PX) p.onDown(false)
  }

  return (
    <button
      type="button"
      aria-expanded={!p.down}
      aria-label={p.down ? 'Show the options' : 'Hide the options'}
      title={p.down ? 'Drag up or tap to show the options' : 'Drag down or tap to hide the options'}
      // A tap toggles (a drag already settled the panel on release, and its click is skipped).
      onClick={(e) => {
        if (e.detail === 0 || !dragged.current) p.onDown(!p.down)
        dragged.current = false
      }}
      onPointerDown={(e) => {
        dragged.current = false
        onPointerDown(e)
      }}
      onPointerMove={(e) => {
        onPointerMove(e)
        if (drag.current?.moved) dragged.current = true
      }}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="flex h-6 w-full shrink-0 touch-none items-center justify-center border-t border-rule bg-paper lg:hidden"
      data-panel-handle={p.down ? 'down' : 'up'}
    >
      <span aria-hidden="true" className="h-1 w-10 rounded-full bg-ink-faint/60" />
    </button>
  )
}
