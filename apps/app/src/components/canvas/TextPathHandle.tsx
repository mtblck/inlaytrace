/**
 * Type on a path on the canvas: a caret standing on the line under the pointer,
 * where a click would start the words, and the handle a text on a line has
 * while it's selected, as Illustrator's bracket: drag it to slide the words
 * along, or across the line to put them on its other side. The geometry is
 * lib/textPath.ts.
 */
import { useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from 'react'
import type { Pt } from '../../lib/pathdata'
import { handleOf, slid, startOf, type PathSpot, type Side } from '../../lib/textPath'
import { textOf, type TextAlong, type TextInfo } from '../../lib/textShape'
import type { ShownPath } from './types'

/** On-screen pixels: how tall the caret stands, and how far the handle hangs below the line, clear of the letters and of the rotate handle above the box. */
const CARET_PX = 22
const HANG_PX = 36
/** How far across the line a drag goes before the words follow it over: sliding them along isn't that straight. */
const ACROSS_PX = 12
/** A press only becomes a drag past this. */
const DRAG_PX = 3

/** A line twice, light under dark, so it shows on any color. */
const Seen = ({ d }: { d: string }) => (
  <g pointerEvents="none">
    <path d={d} fill="none" stroke="var(--c-paper)" strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
    <path d={d} fill="none" stroke="var(--c-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
  </g>
)

/** The line the words would follow, and where on it they'd start. */
export function PathCaret({ spot, unit }: { spot: PathSpot; unit: number }) {
  const { at, up } = spot
  const k = CARET_PX * unit
  return (
    <g pointerEvents="none" data-path-caret={`${at.x.toFixed(2)},${at.y.toFixed(2)}`}>
      <Seen d={spot.along.d} />
      <Seen d={`M${at.x} ${at.y}L${at.x + up.x * k} ${at.y + up.y * k}`} />
      <circle cx={at.x} cy={at.y} r={3 * unit} fill="var(--c-accent)" stroke="var(--c-paper)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </g>
  )
}

/** Drags are numbered so that each is one undo. */
let drags = 0

export function TextPathHandle(p: {
  shape: ShownPath
  width: number
  height: number
  unit: number
  hit: number
  toSvg: (e: { clientX: number; clientY: number }) => Pt | null
  onSlide: (id: string, along: TextAlong, drag: number) => Promise<unknown>
  /** The Hand or Zoom is in hand: a press is theirs. */
  paused?: boolean
}) {
  const text = textOf(p.shape)
  /** The line as the drag has it, ahead of the words while they're set. */
  const [ahead, setAhead] = useState<TextAlong | null>(null)
  const drag = useRef<{ n: number; from: { x: number; y: number }; off: Pt; side: Side; moved: boolean } | null>(null)
  /** One setting at a time, the newest next: each takes longer than a pointer's step. */
  const queue = useRef<{ busy: boolean; next: TextAlong | null }>({ busy: false, next: null })
  const live = useRef(p)
  live.current = p
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => void (gone.current = true)
  }, [])

  const send = async (along: TextAlong, n: number) => {
    const q = queue.current
    q.next = along
    if (q.busy) return
    q.busy = true
    while (q.next) {
      const next = q.next
      q.next = null
      await live.current.onSlide(live.current.shape.id, next, n)
    }
    q.busy = false
    if (!drag.current && !gone.current) setAhead(null)
  }
  const shown: TextInfo | null = text && ahead ? { ...text, along: ahead } : text
  const start = shown && startOf(shown)
  const handle = shown && handleOf(shown, HANG_PX * p.unit, p)
  if (!shown?.along || !start || !handle) return null
  const grip = handle.at

  const slideTo = (along: TextAlong, n: number) => {
    setAhead(along)
    void send(along, n)
  }
  const onDown = (e: RPointerEvent<SVGGElement>) => {
    const at = p.toSvg(e)
    if (e.button !== 0 || !at) return
    e.stopPropagation()
    e.preventDefault()
    // preventDefault leaves the keyboard where it was, which may be a field whose change would undo the drag.
    e.currentTarget.focus({ preventScroll: true })
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A tap's press reaches the canvas as the finger lifts: nothing left to hold.
    }
    drag.current = { n: ++drags, from: { x: e.clientX, y: e.clientY }, off: { x: grip.x - at.x, y: grip.y - at.y }, side: handle.side, moved: false }
  }
  const onMove = (e: RPointerEvent<SVGGElement>) => {
    const d = drag.current
    const at = d && p.toSvg(e)
    if (!d || !at) return
    e.stopPropagation()
    d.moved ||= Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) >= DRAG_PX
    const to = d.moved && slid(shown, { x: at.x + d.off.x, y: at.y + d.off.y }, d.side, ACROSS_PX * p.unit)
    if (!to) return
    d.side = to.side
    slideTo(to.along, d.n)
  }
  const onUp = (e: RPointerEvent<SVGGElement>) => {
    if (!drag.current) return
    e.stopPropagation()
    drag.current = null
    if (!queue.current.busy) setAhead(null)
  }
  const onKeyDown = (e: RKeyboardEvent<SVGGElement>) => {
    const { along } = shown
    if (!along) return
    const step = (e.shiftKey ? 0.1 : 0.01) * (along.flip ? -1 : 1)
    const to = { ArrowRight: along.start + step, ArrowUp: along.start + step, ArrowLeft: along.start - step, ArrowDown: along.start - step, Home: along.flip ? 1 : 0, End: along.flip ? 0 : 1 }[e.key]
    if (to === undefined && e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    e.stopPropagation()
    if (to === undefined && e.repeat) return
    // Round a closed outline they go on past where it starts.
    const wraps = /z\s*$/i.test(along.d) && e.key.startsWith('Arrow')
    const start = to === undefined ? along.start : Math.round((wraps ? (to + 1) % 1 : Math.min(1, Math.max(0, to))) * 1e6) / 1e6
    // Enter or Space is the drag across.
    slideTo(to === undefined ? { ...along, flip: !along.flip } : { ...along, start }, e.repeat ? drags : ++drags)
  }
  const percent = Math.round((shown.along.flip ? 1 - shown.along.start : shown.along.start) * 100)
  return (
    <g
      role="slider"
      tabIndex={0}
      aria-label="Where the words are on their path. Arrow keys slide them along, Enter puts them on its other side."
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}% along${shown.along.flip ? ', flipped' : ''}`}
      data-text-handle={shown.along.flip ? 'flipped' : ''}
      className="group outline-none"
      style={{ cursor: 'grab', touchAction: 'none', pointerEvents: p.paused ? 'none' : undefined }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={onKeyDown}
    >
      <Seen d={`M${start.p.x} ${start.p.y}L${grip.x} ${grip.y}`} />
      <circle cx={grip.x} cy={grip.y} r={9 * p.unit} fill="none" stroke="var(--c-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" className="opacity-0 group-focus-visible:opacity-100" />
      <circle cx={grip.x} cy={grip.y} r={5 * p.unit} fill="var(--c-accent)" stroke="var(--c-paper)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" data-text-grip="" />
      <circle cx={grip.x} cy={grip.y} r={Math.min(16, Math.max(12, p.hit)) * p.unit} fill="transparent" />
    </g>
  )
}
