/**
 * Rulers along the canvas's top and left edges, and the guides you drag out of
 * them. A guide is a line across the whole canvas at one x or y of the drawing:
 * drag one out of a ruler (the top ruler gives a horizontal guide, the left one a
 * vertical guide), move it by dragging, and drop it back on its ruler to remove
 * it. A guide soft-snaps to the drawing's center. Guides are editor furniture:
 * they are never exported.
 *
 * By keyboard, a ruler is a button that adds a guide at the center, and a guide
 * is a slider: arrows move it (Shift for 10), Delete removes it.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent, type Ref, type RefObject } from 'react'
import { clampGuide, guideText, placeGuide, RULER_PX, tickLabel, ticks, tickSteps, type Guide } from '../lib/rulers'

type Props = {
  ref?: Ref<HTMLDivElement>
  /** The canvas's scrolling area, beside the rulers: wheel and pinch over a ruler or guide go to it. */
  mat: RefObject<HTMLDivElement | null>
  /** The drawing's sheet inside it, measured for where the rulers' 0 is. */
  sheet: RefObject<HTMLDivElement | null>
  /** Set here to this component's measuring, for the canvas to call after a zoom and on scroll (re-rendering only the rulers). */
  measure: RefObject<(() => void) | null>
  /** The canvas's visible size, in CSS pixels (the area right of and below the rulers). */
  view: { w: number; h: number }
  /** SVG units per CSS pixel. */
  unit: number
  /** The drawing's size, in SVG units. */
  width: number
  height: number
  guides: Guide[]
  onGuides: (next: Guide[]) => void
  /** The ruler's units per SVG unit, when it reads in inches or millimeters at the export size (1: the drawing's own pixels). */
  per?: number
  /** Guides are kept but not drawn. */
  hideGuides?: boolean
}

/** A press must travel this far before it drags a guide; a shorter one on a ruler is a click. */
const DRAG_PX = 3
const coarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
/** One id per guide made in this visit, for keys and focus. */
let lastId = 0

type Drag = {
  /** The guide being moved, or null for a new one coming out of a ruler. */
  id: number | null
  axis: Guide['axis']
  from: { x: number; y: number }
  moved: boolean
  at: number
  snapped: boolean
  /** Over its own ruler: letting go removes it (or, for a new one, makes none). */
  out: boolean
}

export function Rulers(props: Props) {
  const layer = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement | null>(null)
  // Where the drawing's top left corner is, from the canvas's visible top left, in CSS pixels; stored only when it moves.
  const [origin, setOrigin] = useState({ x: 0, y: 0 })
  const { mat, sheet, measure } = props
  useLayoutEffect(() => {
    const read = () => {
      const m = mat.current?.getBoundingClientRect()
      const r = sheet.current?.getBoundingClientRect()
      if (!m || !r) return
      const x = r.left - m.left
      const y = r.top - m.top
      setOrigin((at) => (Math.abs(at.x - x) < 0.01 && Math.abs(at.y - y) < 0.01 ? at : { x, y }))
    }
    measure.current = read
    read()
    return () => {
      measure.current = null
    }
  }, [mat, sheet, measure])

  // A wheel or a pinch over a ruler or a guide works as it does over the canvas: the page never zooms instead.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const m = mat.current
      if (!m) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) m.dispatchEvent(new WheelEvent('wheel', e))
      else {
        const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? m.clientHeight : 1
        m.scrollBy({ left: e.deltaX * k, top: e.deltaY * k })
      }
    }
    // Safari's pinch: its gesture events can't be constructed, so the canvas gets a plain event with the same fields.
    const onGesture = (e: Event) => {
      e.preventDefault()
      const g = e as Event & { scale: number; clientX: number; clientY: number }
      mat.current?.dispatchEvent(Object.assign(new Event(e.type, { cancelable: true }), { scale: g.scale, clientX: g.clientX, clientY: g.clientY }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('gesturestart', onGesture)
    el.addEventListener('gesturechange', onGesture)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('gesturestart', onGesture)
      el.removeEventListener('gesturechange', onGesture)
    }
  }, [mat])

  const p = { ...props, origin }
  const [drag, setDrag] = useState<Drag | null>(null)
  const [hit] = useState(() => (coarse() ? 24 : 9))
  // The latest geometry, for pointer moves between renders.
  const live = useRef(p)
  live.current = p
  const focusNext = useRef<number | 'top' | 'left' | null>(null)
  const ppu = p.unit > 0 ? 1 / p.unit : 1
  const center = (axis: Guide['axis']) => (axis === 'x' ? p.width / 2 : p.height / 2)

  useLayoutEffect(() => {
    const want = focusNext.current
    if (want === null) return
    focusNext.current = null
    const el = layer.current?.parentElement?.querySelector<HTMLElement>(typeof want === 'number' ? `[data-guide-id="${want}"]` : `[data-ruler="${want}"]`)
    el?.focus()
  })

  /** A pointer's place along an axis, in SVG units, and whether it is over that axis's ruler. */
  const read = (e: { clientX: number; clientY: number }, axis: Guide['axis']) => {
    const r = layer.current?.getBoundingClientRect()
    const { origin, unit, width, height } = live.current
    if (!r) return null
    const screen = axis === 'x' ? e.clientX - r.left : e.clientY - r.top
    const size = axis === 'x' ? width : height
    const placed = placeGuide(clampGuide((screen - (axis === 'x' ? origin.x : origin.y)) * unit, size), size / 2, unit)
    return { ...placed, out: screen < 0 }
  }

  const start = (e: RPointerEvent<HTMLElement>, id: number | null, axis: Guide['axis'], at: number) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ id, axis, from: { x: e.clientX, y: e.clientY }, moved: false, at, snapped: false, out: id === null })
  }
  const move = (e: RPointerEvent<HTMLElement>) => {
    if (!drag) return
    const moved = drag.moved || Math.hypot(e.clientX - drag.from.x, e.clientY - drag.from.y) >= DRAG_PX
    const r = read(e, drag.axis)
    if (!moved || !r) return
    setDrag({ ...drag, moved, ...r })
  }
  const end = (e: RPointerEvent<HTMLElement>, cancel = false) => {
    if (!drag) return
    setDrag(null)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (cancel) return
    const { guides, onGuides } = live.current
    if (drag.id === null) {
      if (!drag.moved) addAtCenter(drag.axis, false)
      else if (!drag.out) {
        const id = ++lastId
        onGuides([...guides, { id, axis: drag.axis, at: drag.at }])
      }
    } else if (drag.moved) {
      onGuides(drag.out ? guides.filter((g) => g.id !== drag.id) : guides.map((g) => (g.id === drag.id ? { ...g, at: drag.at } : g)))
    }
  }

  /** A click or Enter on a ruler: a guide on the center, or the one already there. */
  const addAtCenter = (axis: Guide['axis'], focus: boolean) => {
    const { guides, onGuides } = live.current
    const at = center(axis)
    const there = guides.find((g) => g.axis === axis && g.at === at)
    const id = there?.id ?? ++lastId
    if (!there) onGuides([...guides, { id, axis, at }])
    if (focus) focusNext.current = id
  }

  const onRulerKey = (e: KeyboardEvent, axis: Guide['axis']) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    e.stopPropagation()
    addAtCenter(axis, true)
  }

  const onGuideKey = (e: KeyboardEvent, g: Guide) => {
    const back = g.axis === 'x' ? 'ArrowLeft' : 'ArrowUp'
    const fwd = g.axis === 'x' ? 'ArrowRight' : 'ArrowDown'
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      e.stopPropagation()
      focusNext.current = g.axis === 'x' ? 'left' : 'top'
      p.onGuides(p.guides.filter((o) => o.id !== g.id))
    } else if (e.key === back || e.key === fwd) {
      e.preventDefault()
      e.stopPropagation()
      const d = (e.shiftKey ? 10 : 1) * (e.key === fwd ? 1 : -1)
      const size = g.axis === 'x' ? p.width : p.height
      p.onGuides(p.guides.map((o) => (o.id === g.id ? { ...o, at: clampGuide(Math.round((o.at + d) * 10) / 10, size) } : o)))
    }
  }

  // A drag the page loses (the window blurs, say) doesn't leave a guide hanging.
  useEffect(() => {
    if (!drag) return
    const lose = () => setDrag(null)
    window.addEventListener('blur', lose)
    return () => window.removeEventListener('blur', lose)
  }, [drag])

  const screenOf = (axis: Guide['axis'], at: number) => (axis === 'x' ? p.origin.x : p.origin.y) + at * ppu
  const shown: (Guide & { dragging?: boolean; snapped?: boolean; out?: boolean })[] = p.guides.map((g) => (drag && drag.moved && drag.id === g.id ? { ...g, at: drag.at, dragging: true, snapped: drag.snapped, out: drag.out } : g))
  if (drag && drag.id === null && drag.moved && !drag.out) shown.push({ id: -1, axis: drag.axis, at: drag.at, dragging: true, snapped: drag.snapped })

  return (
    // Laid out by its children alone; there to catch the wheel and to tell the canvas focus or the pointer is here.
    <div
      ref={(el) => {
        root.current = el
        const r = props.ref
        if (typeof r === 'function') r(el)
        else if (r) r.current = el
      }}
      className="contents"
      data-rulers=""
    >
      {/* The corner where the rulers meet: clears every guide. */}
      <div className="absolute top-0 left-0 z-10 grid place-items-center border-r border-b border-rule bg-paper-sunk" style={{ width: RULER_PX, height: RULER_PX }}>
        <button
          type="button"
          className="grid size-full place-items-center text-ink-muted hover:bg-paper hover:text-ink disabled:cursor-default disabled:text-ink-faint/50 disabled:hover:bg-transparent"
          aria-label="Clear guides"
          title="Clear guides"
          disabled={p.guides.length === 0}
          onClick={() => p.onGuides([])}
          data-clear-guides=""
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <path d="M2 2l6 6M8 2L2 8" />
          </svg>
        </button>
      </div>
      <Ruler axis="x" length={p.view.w} origin={p.origin.x} ppu={ppu} per={p.per ?? 1} size={p.width} start={start} move={move} end={end} onKey={onRulerKey} onAdd={(axis) => addAtCenter(axis, true)} />
      <Ruler axis="y" length={p.view.h} origin={p.origin.y} ppu={ppu} per={p.per ?? 1} size={p.height} start={start} move={move} end={end} onKey={onRulerKey} onAdd={(axis) => addAtCenter(axis, true)} />

      {/* The guides, over the canvas; only the lines themselves take the pointer. */}
      <div ref={layer} className="pointer-events-none absolute right-0 bottom-0 z-[5] overflow-hidden" style={{ top: RULER_PX, left: RULER_PX }} data-guides={p.guides.length}>
        {(p.hideGuides ? shown.filter((g) => g.dragging) : shown).map((g) => {
          // Over its ruler, about to be removed: held at the canvas's edge, faded, so the cue stays in sight.
          const at = g.out ? hit / 2 : screenOf(g.axis, g.at)
          const vertical = g.axis === 'x'
          const text = g.out ? 'Remove' : guideText(g, center(g.axis))
          return (
            <div
              key={g.id}
              role={g.id < 0 ? undefined : 'slider'}
              tabIndex={g.id < 0 ? undefined : 0}
              aria-label={vertical ? 'Vertical guide' : 'Horizontal guide'}
              aria-orientation={vertical ? 'horizontal' : 'vertical'}
              aria-valuenow={Math.round(g.at * 10) / 10}
              aria-valuemin={-(vertical ? p.width : p.height)}
              aria-valuemax={2 * (vertical ? p.width : p.height)}
              aria-valuetext={guideText(g, center(g.axis))}
              data-guide-id={g.id < 0 ? undefined : g.id}
              data-guide={`${g.axis}:${g.at}`}
              className={`group pointer-events-auto absolute touch-none outline-none ${vertical ? 'top-0 bottom-0 cursor-ew-resize' : 'right-0 left-0 cursor-ns-resize'}`}
              style={vertical ? { left: at - hit / 2, width: hit } : { top: at - hit / 2, height: hit }}
              onPointerDown={(e) => g.id >= 0 && start(e, g.id, g.axis, g.at)}
              onPointerMove={move}
              onPointerUp={(e) => end(e)}
              onPointerCancel={(e) => end(e, true)}
              onKeyDown={(e) => onGuideKey(e, g)}
            >
              {/* A cyan line with a faint dark edge, so it shows on the mat and on any artwork. */}
              <div
                className={`guide-line absolute ${vertical ? 'top-0 bottom-0 left-1/2 w-px -translate-x-1/2' : 'top-1/2 right-0 left-0 h-px -translate-y-1/2'} ${g.out ? 'opacity-40' : ''} group-focus-visible:shadow-[0_0_0_2px_var(--c-mark)]`}
              />
              {/* Its position while it moves, or while it has focus or the pointer. */}
              <span
                className={`absolute rounded bg-ink px-1.5 py-px font-mono text-[11px] whitespace-nowrap text-paper shadow-sm ${g.dragging ? '' : 'hidden group-hover:block group-focus-visible:block'} ${g.snapped ? 'bg-mark text-mark-ink' : ''}`}
                style={vertical ? { top: 6, left: hit / 2 + 5 } : { left: 6, top: hit / 2 + 5 }}
                aria-hidden="true"
              >
                {text}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** One ruler: ticks in SVG units, 0 at the drawing's edge, the drawing's extent lighter, its center marked. */
function Ruler(p: {
  axis: Guide['axis']
  length: number
  origin: number
  ppu: number
  /** Ruler units per SVG unit: the ticks and numbers are in ruler units. */
  per: number
  size: number
  start: (e: RPointerEvent<HTMLElement>, id: null, axis: Guide['axis'], at: number) => void
  move: (e: RPointerEvent<HTMLElement>) => void
  end: (e: RPointerEvent<HTMLElement>, cancel?: boolean) => void
  onKey: (e: KeyboardEvent, axis: Guide['axis']) => void
  onAdd: (axis: Guide['axis']) => void
}) {
  const across = p.axis === 'x'
  // The top ruler makes horizontal guides (positions along y), the left one vertical guides.
  const makes: Guide['axis'] = across ? 'y' : 'x'
  // Screen pixels per ruler unit.
  const ppr = p.ppu / p.per
  const steps = tickSteps(ppr)
  const len = Math.max(0, p.length)
  const list = len > 0 ? ticks(-p.origin / ppr, (len - p.origin) / ppr, steps) : []
  const pos = (at: number) => Math.round(p.origin + at * ppr) + 0.5
  let path = ''
  for (const t of list) {
    const s = pos(t.at)
    const from = t.major ? 0 : RULER_PX - 5
    path += across ? `M${s} ${from}V${RULER_PX}` : `M${from} ${s}H${RULER_PX}`
  }
  const lo = Math.max(0, p.origin)
  const hi = Math.min(len, p.origin + p.size * p.ppu)
  const mid = p.origin + (p.size / 2) * p.ppu
  const name = across ? 'Add a horizontal guide' : 'Add a vertical guide'
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={name}
      title={`${name}: drag it out onto the canvas, or click for one at the center`}
      data-ruler={across ? 'top' : 'left'}
      className={`absolute z-10 touch-none overflow-hidden bg-paper-sunk text-ink-muted outline-none select-none focus-visible:shadow-[inset_0_0_0_2px_var(--c-accent)] ${across ? 'right-0 border-b border-rule' : 'bottom-0 border-r border-rule'} ${across ? 'cursor-s-resize' : 'cursor-e-resize'}`}
      style={across ? { top: 0, left: RULER_PX, height: RULER_PX } : { left: 0, top: RULER_PX, width: RULER_PX }}
      onPointerDown={(e) => p.start(e, null, makes, 0)}
      onPointerMove={p.move}
      onPointerUp={(e) => p.end(e)}
      onPointerCancel={(e) => p.end(e, true)}
      onKeyDown={(e) => p.onKey(e, makes)}
      // A screen reader's click arrives with no pointer press before it.
      onClick={(e) => e.detail === 0 && p.onAdd(makes)}
    >
      <svg aria-hidden="true" className="absolute top-0 left-0" width={across ? len : RULER_PX} height={across ? RULER_PX : len}>
        {hi > lo && (across ? <rect x={lo} y={0} width={hi - lo} height={RULER_PX} className="fill-paper" /> : <rect x={0} y={lo} width={RULER_PX} height={hi - lo} className="fill-paper" />)}
        <path d={path} stroke="currentColor" strokeWidth={1} opacity={0.6} />
        {list
          .filter((t) => t.major)
          .map((t) =>
            across ? (
              <text key={t.at} x={pos(t.at) + 3} y={9} className="fill-current font-mono text-[9.5px]">
                {tickLabel(t.at, steps.major)}
              </text>
            ) : (
              <text key={t.at} x={9} y={pos(t.at) - 3} transform={`rotate(-90 9 ${pos(t.at) - 3})`} className="fill-current font-mono text-[9.5px]">
                {tickLabel(t.at, steps.major)}
              </text>
            ),
          )}
        {/* The center, where guides snap. */}
        {mid > 0 && mid < len && (across ? <path d={`M${mid - 4} ${RULER_PX}L${mid} ${RULER_PX - 5}L${mid + 4} ${RULER_PX}Z`} className="fill-mark" data-ruler-center="" /> : <path d={`M${RULER_PX} ${mid - 4}L${RULER_PX - 5} ${mid}L${RULER_PX} ${mid + 4}Z`} className="fill-mark" data-ruler-center="" />)}
      </svg>
    </div>
  )
}

