import { useRef, type PointerEvent as RPointerEvent } from 'react'
import type { Pt } from '../../lib/pathdata'
import type { Props } from './types'

/**
 * The Gradient tool: a drag anywhere draws the selection's gradient line, its two
 * handles move either end, and a click (not a drag) selects the shape under it.
 * Along a line, the drag is drawn freehand, and the line is shown with no handles.
 */
export function GradientLayer({ gradient, unit, toSvg, onSelect }: { gradient: NonNullable<Props['gradient']>; unit: number; toSvg: (e: { clientX: number; clientY: number }) => Pt | null; onSelect: Props['onSelect'] }) {
  /** Which end of the line follows the pointer, and where the other end stays. `fresh`: a new line, not a handle. */
  const gradientDrag = useRef<{ end: 'a' | 'b'; other: Pt; from: { x: number; y: number }; moved: boolean; fresh: boolean; drawn?: Pt[] } | null>(null)
  return (
    <g
      data-gradient-layer=""
      style={{ touchAction: 'none' }}
      onPointerMove={(e) => {
        const d = gradientDrag.current
        const at = toSvg(e)
        if (!d || !at) return
        if (!d.moved && Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) < 3) return
        d.moved = true
        if (d.drawn && gradient.onPath) {
          d.drawn.push(at)
          return gradient.onPath(d.drawn, unit)
        }
        if (d.end === 'b') gradient.onLine(d.other, at)
        else gradient.onLine(at, d.other)
      }}
      onPointerUp={(e) => {
        const d = gradientDrag.current
        gradientDrag.current = null
        if (!d) return
        if (d.moved) return gradient.onDone()
        // A click, not a drag: select the shape under it (or nothing).
        if (!d.fresh) return
        const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => (el as SVGElement).dataset?.pathId) as SVGElement | undefined
        onSelect(hit?.dataset.pathId ?? null, e.shiftKey ? 'toggle' : 'set')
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
          gradientDrag.current = { end: 'b', other: at, from: { x: e.clientX, y: e.clientY }, moved: false, fresh: true, ...(gradient.along ? { drawn: [at] } : {}) }
        }}
      />
      {gradient.along && gradient.path && gradient.path.length > 1 && <DrawnLine path={gradient.path} unit={unit} />}
      {gradient.line &&
        !gradient.along &&
        (() => {
          const { a, b } = gradient.line
          const grab = (end: 'a' | 'b') => (e: RPointerEvent<SVGCircleElement>) => {
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            gradientDrag.current = { end, other: end === 'a' ? b : a, from: { x: e.clientX, y: e.clientY }, moved: false, fresh: false }
          }
          return (
            <g data-gradient-line={gradient.radial ? 'radial' : 'linear'}>
              {gradient.radial && <circle cx={a.x} cy={a.y} r={Math.hypot(b.x - a.x, b.y - a.y)} fill="none" stroke="rgb(0 0 0 / 0.6)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgb(0 0 0 / 0.6)" strokeWidth={4} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ffffff" strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              {/* The start is hollow, the end solid: which way it runs at a glance. */}
              <circle cx={a.x} cy={a.y} r={7 * unit} fill="#ffffff" stroke="#16201c" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: 'move', pointerEvents: 'all' }} data-gradient-handle="a" onPointerDown={grab('a')} />
              <circle cx={b.x} cy={b.y} r={7 * unit} fill="#16201c" stroke="#ffffff" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: 'move', pointerEvents: 'all' }} data-gradient-handle="b" onPointerDown={grab('b')} />
            </g>
          )
        })()}
    </g>
  )
}

/** A line drawn for a gradient along it: white over dark so it shows on any artwork, its start hollow and its end solid. */
function DrawnLine({ path, unit }: { path: Pt[]; unit: number }) {
  const d = `M${path.map((p) => `${p.x} ${p.y}`).join('L')}`
  const [a, b] = [path[0], path[path.length - 1]]
  return (
    <g data-gradient-line="along" pointerEvents="none">
      <path d={d} fill="none" stroke="rgb(0 0 0 / 0.6)" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke="#ffffff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={a.x} cy={a.y} r={5 * unit} fill="#ffffff" stroke="#16201c" strokeWidth={2} vectorEffect="non-scaling-stroke" data-gradient-end="a" />
      <circle cx={b.x} cy={b.y} r={5 * unit} fill="#16201c" stroke="#ffffff" strokeWidth={2} vectorEffect="non-scaling-stroke" data-gradient-end="b" />
    </g>
  )
}
