/**
 * The Shape builder on the canvas (after Vezeria's and Illustrator's): drag
 * across shapes to merge them into one, in the color of the shape the drag
 * started on; set to delete (or with Alt, Option, held), every shape the drag
 * crosses is deleted instead, and a click deletes the one shape under it.
 *
 * The shapes are found under the pointer by the browser's own hit test of the
 * overlay's hit shapes (canvas/parts HitPath), topmost first, so a shape painted
 * on another is the one taken, and locked shapes (which have none) never are.
 */
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { Pt } from '../../lib/pathdata'
import type { ShownPath } from './types'

/** Screen pixels between the points checked along a fast drag, so a small shape between two moves isn't skipped. */
const STEP_PX = 4

/** The topmost shape at a client point, by its hit shape on the overlay. */
export function shapeAt(x: number, y: number): string | null {
  const hit = document.elementsFromPoint?.(x, y) ?? []
  for (const el of hit) {
    const id = el.getAttribute('data-path-id')
    if (id) return id
  }
  return null
}

export function BuilderLayer(p: { width: number; height: number; paths: ShownPath[]; removes?: boolean; toSvg: (e: { clientX: number; clientY: number }) => Pt | null; onBuild: (ids: string[], remove: boolean) => void }) {
  const [touched, setTouched] = useState<string[]>([])
  const [hover, setHover] = useState<string | null>(null)
  const [remove, setRemove] = useState(false)
  const [trail, setTrail] = useState<Pt[]>([])
  const press = useRef<{ last: { x: number; y: number }; ids: string[] } | null>(null)
  const byId = useMemo(() => new Map(p.paths.map((x) => [x.id, x])), [p.paths])

  const take = (x: number, y: number) => {
    const at = press.current
    if (!at) return
    const steps = Math.max(1, Math.ceil(Math.hypot(x - at.last.x, y - at.last.y) / STEP_PX))
    let added = false
    for (let i = 1; i <= steps; i++) {
      const id = shapeAt(at.last.x + ((x - at.last.x) * i) / steps, at.last.y + ((y - at.last.y) * i) / steps)
      if (id && byId.has(id) && !at.ids.includes(id)) {
        at.ids.push(id)
        added = true
      }
    }
    at.last = { x, y }
    if (added) setTouched([...at.ids])
  }
  const onDown = (e: RPointerEvent<SVGRectElement>) => {
    // Left button, a touch or a pen: a right-click is the menu's, a middle-drag pans.
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    press.current = { last: { x: e.clientX, y: e.clientY }, ids: [] }
    setRemove(e.altKey !== !!p.removes)
    const q = p.toSvg(e)
    setTrail(q ? [q] : [])
    take(e.clientX, e.clientY)
    setTouched([...press.current.ids])
  }
  const onMove = (e: RPointerEvent<SVGRectElement>) => {
    if (!press.current) return setHover(shapeAt(e.clientX, e.clientY))
    setRemove(e.altKey !== !!p.removes)
    take(e.clientX, e.clientY)
    const q = p.toSvg(e)
    if (q) setTrail((t) => [...t, q])
  }
  const onUp = (e: RPointerEvent<SVGRectElement>) => {
    const at = press.current
    press.current = null
    setTouched([])
    setTrail([])
    if (!at || e.type === 'pointercancel' || !at.ids.length) return
    // A merge needs two shapes; a delete takes even one.
    const remove = e.altKey !== !!p.removes
    if (remove || at.ids.length > 1) p.onBuild(at.ids, remove)
  }

  const shown = touched.length ? touched : hover ? [hover] : []
  return (
    <g data-builder={touched.length ? (remove ? 'remove' : 'merge') : ''}>
      {shown.map((id) => {
        const s = byId.get(id)
        // Washed over in the accent to merge; washed out pale, with a dashed edge, to delete.
        return s && <path key={id} d={s.d} fill={remove ? 'var(--c-paper)' : 'var(--c-accent)'} fillOpacity={remove ? 0.7 : 0.35} stroke="var(--c-accent)" strokeWidth={2} strokeDasharray={remove ? '5 3' : undefined} vectorEffect="non-scaling-stroke" pointerEvents="none" data-builder-shape={id} />
      })}
      {trail.length > 1 && <polyline points={trail.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="var(--c-accent)" strokeWidth={2} strokeDasharray={remove ? '4 3' : undefined} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      <rect
        width={p.width}
        height={p.height}
        fill="transparent"
        style={{ cursor: 'crosshair', touchAction: 'none' }}
        aria-hidden="true"
        data-builder-target=""
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => !press.current && setHover(null)}
      />
    </g>
  )
}
