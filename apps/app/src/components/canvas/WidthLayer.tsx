/**
 * The Width tool on the canvas, as Illustrator's: a diamond on the line under
 * the pointer with a handle out to each of its sides; a drag away from the line
 * widens it there, back towards it narrows it, ⌥ held one side only. A width
 * point's diamond slides it along the line. The geometry is lib/widthLine.ts.
 *
 * By keyboard, arrows move a crosshair and Space takes hold of the line there,
 * then lets go; Escape drops it.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from 'react'
import { arrowStep, clampTo } from '../../lib/crosshair'
import { parsePath, serializePath, type Pt } from '../../lib/pathdata'
import { drawnAs, type Varied } from '../../lib/width'
import { lineOf, spotAt, variedRings, widthDrag, widthSpot, type WidthSpot } from '../../lib/widthLine'
import { Crosshair } from './parts'
import type { ShownPath } from './types'

export type WidthTool = {
  picked: { id: string; index: number } | null
  /** Select a line (null: none), with the width point `index` in hand, and a word on it. */
  pick: (id: string | null, index?: number | null, why?: string) => void
  /** A finished drag: line `id` as it is now, the point changed, and how it was drawn when it was taken hold of (`drawnAs`). */
  draw: (id: string, v: Varied, index: number, from: string) => void
}
type Props = WidthTool & { width: number; height: number; unit: number; hit: number; selected: readonly ShownPath[]; shapes: readonly ShownPath[]; toSvg: (e: { clientX: number; clientY: number }) => Pt | null; paused?: boolean }

const DRAG_PX = 3
/** `drawn` is how the shape was drawn as it was taken hold of. */
type Hold = { spot: WidthSpot; drawn: string; from: Pt; to: Pt | null; alt: boolean }

/** A width point, or the spot one would go: a diamond on the line, hollow till it's there, and a handle on each side. */
function Mark({ spot, unit, on }: { spot: WidthSpot; unit: number; on: boolean }) {
  const { p, n, l, r } = spot
  const side = (w: number) => ({ x: p.x + n.x * w, y: p.y + n.y * w })
  const [a, b] = [side(l), side(-r)]
  const k = 5 * unit
  const there = spot.index !== null
  return (
    <g pointerEvents="none" data-width-mark={there ? (on ? 'picked' : 'point') : 'spot'} data-at={`${p.x.toFixed(2)},${p.y.toFixed(2)}`}>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--c-paper)" strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--c-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {[a, b].map((q, i) => (
        <circle key={i} cx={q.x} cy={q.y} r={3 * unit} fill={on ? 'var(--c-accent)' : 'white'} stroke="var(--c-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      ))}
      <path d={`M${p.x} ${p.y - k}l${k} ${k}l${-k} ${k}l${-k} ${-k}z`} fill={there ? 'var(--c-accent)' : 'white'} stroke={there ? 'var(--c-paper)' : 'var(--c-accent)'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </g>
  )
}

export function WidthLayer(p: Props) {
  const [hold, setHold] = useState<Hold | null>(null)
  const [hover, setHover] = useState<Pt | null>(null)
  const [cross, setCross] = useState<Pt | null>(null)
  const [focused, setFocused] = useState(false)
  const client = useRef({ x: 0, y: 0 })
  const reach = p.hit * p.unit

  // ⌥ changes what the drag does without the pointer moving.
  const holding = !!hold
  useEffect(() => {
    if (!holding) return
    const onKey = (e: KeyboardEvent) => e.key === 'Alt' && setHold((h) => h && { ...h, alt: e.type === 'keydown' })
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
    }
  }, [holding])

  /** The line there: a selected one first. */
  const find = (at: Pt) => widthSpot(p.selected, at, reach) ?? widthSpot(p.shapes, at, reach)
  const drawn = (id: string) => {
    const shape = [...p.selected, ...p.shapes].find((s) => s.id === id)
    return shape ? drawnAs(shape) : ''
  }
  const finish = (h: Hold) => {
    setHold(null)
    if (h.to) {
      const { v, index } = widthDrag(h.spot, h.from, h.to, reach, h.alt)
      return p.draw(h.spot.id, v, index, h.drawn)
    }
    // No drag: the point there is picked, or the line, to set its width by number.
    if (h.spot.index !== null) p.pick(h.spot.id, h.spot.index, 'Width point picked.')
    else if (p.selected.length === 1 && p.selected[0].id === h.spot.id) {
      const { sub, at: where, l, r, v } = h.spot
      p.draw(h.spot.id, { ...v, points: [...v.points, { sub, at: where, l, r }] }, v.points.length, h.drawn)
    } else p.pick(h.spot.id, null, 'Line selected. Drag out from it to widen it.')
  }
  const miss = () => {
    const filled = p.shapes.findLast((s) => !lineOf(s) && p.selected.some((x) => x.id === s.id))
    p.pick(null, null, filled ? 'That’s a filled shape. Width works on lines: draw one with the Pen or the Pencil.' : 'No line there.')
  }

  const onDown = (e: RPointerEvent<SVGRectElement>) => {
    if (e.button !== 0) return
    const at = p.toSvg(e)
    if (!at) return
    e.stopPropagation()
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('input, select, textarea')) document.activeElement.blur()
    const spot = find(at)
    if (!spot) return miss()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A tap's press reaches the canvas as the finger lifts: nothing left to hold.
    }
    client.current = { x: e.clientX, y: e.clientY }
    setHold({ spot, drawn: drawn(spot.id), from: at, to: null, alt: e.altKey })
  }
  const onMove = (e: RPointerEvent<SVGRectElement>) => {
    const q = p.toSvg(e)
    setHover(q)
    if (!hold || !q) return
    if (hold.to || Math.hypot(e.clientX - client.current.x, e.clientY - client.current.y) >= DRAG_PX) setHold({ ...hold, to: q, alt: e.altKey })
  }
  const onUp = (e: RPointerEvent<SVGRectElement>) => {
    if (!hold) return
    if (e.type === 'pointercancel') return setHold(null)
    finish({ ...hold, alt: e.altKey })
  }
  const onKeyDown = (e: RKeyboardEvent<SVGRectElement>) => {
    if (p.paused) return
    const at = cross ?? { x: p.width / 2, y: p.height / 2 }
    const step = arrowStep(e)
    if (e.key === 'Escape' && hold) setHold(null)
    else if (e.key === ' ' || e.key === 'Enter') {
      if (!e.repeat && focused) {
        const spot = hold ? null : find(at)
        if (hold) finish({ ...hold, alt: e.altKey })
        else if (spot) setHold({ spot, drawn: drawn(spot.id), from: at, to: null, alt: e.altKey })
        else miss()
      }
    } else if (step) {
      setFocused(true)
      setHover(null)
      const to = { x: clampTo(at.x + step.dx * p.unit, p.width), y: clampTo(at.y + step.dy * p.unit, p.height) }
      setCross(to)
      if (hold) setHold({ ...hold, to, alt: e.altKey })
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  // ---- What's drawn: the selected line's points, and the drag, or the spot under the pointer ----
  const line = useMemo(() => (p.selected.length === 1 ? lineOf(p.selected[0]) : null), [p.selected])
  const points = useMemo(() => (line ? line.points.map((w, i) => spotAt(p.selected[0].id, line, w.sub, w.at, i)) : []), [line, p.selected])
  const drag = hold?.to ? widthDrag(hold.spot, hold.from, hold.to, reach, hold.alt) : null
  const moved = drag && spotAt(hold!.spot.id, drag.v, drag.v.points[drag.index].sub, drag.v.points[drag.index].at, drag.index)
  const aimed = hover ?? (focused ? cross : null)
  const spot = drag ? null : (hold?.spot ?? (aimed && find(aimed)))
  const spine = drag?.v.line ?? line?.line
  return (
    <g data-width-layer="">
      {drag && <path d={serializePath(variedRings(drag.v, hold!.spot.sub, p.unit / 3).flatMap((x) => x.rings))} fill="var(--c-accent)" fillOpacity={0.25} stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" data-width-preview="" />}
      {spine && parsePath(spine).length > 0 && <path d={spine} fill="none" stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      {points.map((w, i) => w && !(drag && drag.index === i && hold!.spot.id === w.id) && <Mark key={i} spot={w} unit={p.unit} on={p.picked?.index === i} />)}
      {spot && spot.index === null && <Mark spot={spot} unit={p.unit} on={false} />}
      {moved && <Mark spot={moved} unit={p.unit} on />}
      {focused && cross && <Crosshair at={cross} unit={p.unit} />}
      <rect
        width={p.width}
        height={p.height}
        fill="transparent"
        style={{ cursor: spot || hold ? 'pointer' : 'default', touchAction: 'none', outline: 'none' }}
        data-width-target=""
        tabIndex={0}
        role="application"
        aria-label="Width. Arrow keys move the crosshair, Space takes hold of the line under it, arrows away from the line widen it and back narrow it, Space lets go. Escape cancels."
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          if (!e.currentTarget.matches(':focus-visible')) return
          setFocused(true)
          setCross((c) => c ?? { x: p.width / 2, y: p.height / 2 })
        }}
        onBlur={() => setFocused(false)}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => setHover(null)}
      />
    </g>
  )
}
