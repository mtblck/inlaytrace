/** The canvas's drawn parts and the small geometry its drags share (components/Canvas.tsx). */
import { dashPx, type LineStyle } from '../../lib/lineStyle'
import { memo, useMemo, useSyncExternalStore, type PointerEvent as RPointerEvent } from 'react'
import { alongParts, bandsReady, onBandsReady, roughBox, type AlongGradient } from '../../lib/alongGradient'
import { turnRadius, turnSlice, type Axis } from '../../lib/mirror'
import type { Pt } from '../../lib/pathdata'
import { angleAt, rotateAbout, translate } from '../../lib/transform'
import type { Gradient, PlainGradient } from '../../lib/svg'

/** Screen pixels around a line or node that still count as on it. */
export const HIT_PX = 10

/** The keyboard crosshair (#223): a ring with four ticks, light over dark so it shows on any artwork. */
export function Crosshair({ at, unit }: { at: Pt; unit: number }) {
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
export const VectorPath = memo(function VectorPath({ id, d, fill, stroke, line, gradient, opacity }: { id: string; d: string; fill: string; stroke?: number; line?: LineStyle; gradient?: Gradient; opacity?: number }) {
  // A centerline stroke: drawn in its colour, not filled, as it will be exported.
  if (stroke) return <path d={d} fill="none" stroke={fill} strokeWidth={stroke} strokeLinecap={line?.cap ?? 'round'} strokeLinejoin={line?.join ?? 'round'} strokeDasharray={dashPx(line, stroke)?.join(' ')} opacity={opacity} />
  if (!gradient) return <path d={d} fill={fill} opacity={opacity} />
  if (gradient.type === 'along') return <AlongPath id={id} d={d} fill={fill} gradient={gradient} opacity={opacity} />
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
/** A shape filled along a line: the same parts as the export draws (alongMarkup.ts), so the two look alike. */
function AlongPath({ id, d, fill, gradient, opacity }: { id: string; d: string; fill: string; gradient: AlongGradient; opacity?: number }) {
  // Drawn in its average color until the band code has come, then again.
  const ready = useSyncExternalStore(onBandsReady, bandsReady)
  const parts = useMemo(() => {
    const box = roughBox(d)
    return box ? alongParts(gradient, box) : null
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ready` draws it again once the band code has come
  }, [d, gradient, ready])
  if (!parts) return <path d={d} fill={fill} opacity={opacity} />
  const clip = `canvas-cl-${id}`
  const band = (k: number) => `canvas-gr-${id}-${k}`
  return (
    <g opacity={opacity} data-along-gradient="">
      <defs>
        <clipPath id={clip}>
          <path d={d} />
        </clipPath>
        {parts.bands.map((b, k) => (
          <GradientDef key={k} id={band(k)} g={{ type: 'linear', x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, stops: [{ offset: 0, color: b.from }, { offset: 1, color: b.to }] }} />
        ))}
      </defs>
      <g clipPath={`url(#${clip})`}>
        <path d={d} fill={fill} />
        {parts.bands.map((b, k) => (
          <path key={k} d={b.d} fill={`url(#${band(k)}) ${b.from}`} />
        ))}
      </g>
    </g>
  )
}
export function GradientDef({ g, id }: { g: PlainGradient; id: string }) {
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
export const OutlinePath = memo(function OutlinePath({ d }: { d: string }) {
  return <path d={d} vectorEffect="non-scaling-stroke" />
})
export type HitProps = { id: string; d: string; stroke?: number; unit: number; movable: boolean; onDown: (e: RPointerEvent, id: string) => void; onDouble: (id: string) => void }
export const HitPath = memo(function HitPath({ id, d, stroke, unit, movable, onDown, onDouble }: HitProps) {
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
export function rotateBy(d: { centre: Pt; start: number }, p: Pt, snap: boolean) {
  let deg = angleAt(d.centre, p) - d.start
  if (snap) deg = Math.round(deg / 15) * 15
  return rotateAbout(d.centre, deg)
}

/** A move from `start` to `p`; with Shift, along whichever axis moved further. */
export function moveBy(start: Pt, p: Pt, constrain: boolean) {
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
export function AxisOverlay({ axis, width, height, unit, onGrab }: { axis: Axis; width: number; height: number; unit: number; onGrab: (e: RPointerEvent) => void }) {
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
export function moveAxis(axis: Axis, p: Pt, width: number, height: number): Axis {
  const clamp = (n: number, max: number) => Math.round(Math.min(max, Math.max(0, n)) * 10) / 10
  if (axis.orientation === 'rotation') return { ...axis, cx: clamp(p.x, width), cy: clamp(p.y, height) }
  return { ...axis, position: axis.orientation === 'vertical' ? clamp(p.x, width) : clamp(p.y, height) }
}

/**
 * A selected shape's outline: the accent line over a dark one, so it shows on
 * any fill (the accent alone is lost on a yellow or cream shape).
 */
export function SelectedOutline({ d }: { d: string }) {
  return (
    <g pointerEvents="none" fill="none" data-selected-outline="">
      <path d={d} stroke="rgb(0 0 0 / 0.6)" strokeWidth={4} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={d} stroke="var(--c-accent)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </g>
  )
}

/** Make's "too thin to cut" spots (make/thinParts.ts): a yellow ring round each with a dark edge, so it shows on light and dark art, the same width at any zoom. */
export const ThinMarks = memo(function ThinMarks({ marks }: { marks: readonly { x: number; y: number; r: number }[] }) {
  return (
    <g fill="none" pointerEvents="none" data-thin-marks={marks.length}>
      {(['halo', 'ring'] as const).map((layer) => (
        <g key={layer} stroke={layer === 'halo' ? 'var(--c-mark-ink)' : 'var(--c-mark)'} strokeWidth={layer === 'halo' ? 5 : 2}>
          {marks.map((m, i) => (
            <circle key={i} cx={m.x} cy={m.y} r={m.r} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      ))}
    </g>
  )
})
