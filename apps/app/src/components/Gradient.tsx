/**
 * The Gradient tool's panel: add a gradient to the selected shapes, choose
 * linear or radial, and edit its stops on a bar (click the bar to add one,
 * drag or arrow a stop to move it, pick its color). Where the gradient runs
 * is set on the drawing: drag across the shape, or drag the line's ends.
 */
import { useRef } from 'react'
import type { Gradient } from '../lib/svg'
import { addStop, angleOf, colorStop, MAX_STOPS, moveStop, removeStop, reversed, withAngle, withType } from '../lib/gradientEdit'

type Props = {
  /** The first selected shape's gradient, or null when it has none. */
  gradient: Gradient | null
  /** Selected shapes a gradient can fill (not outlines). */
  shapes: number
  /** Change every selected shape's gradient. Edits sharing a key undo as one step. */
  onChange: (f: (g: Gradient) => Gradient, key: string) => void
  onAdd: () => void
  onRemove: () => void
  /** The stop being edited, shared by the panel and the bar. */
  picked: number
  onPicked: (index: number) => void
}

const paintOf = (g: Gradient) => `linear-gradient(to right, ${g.stops.map((s) => `${s.color} ${Math.round(s.offset * 1000) / 10}%`).join(', ')})`
const StyleSwitch = ({ g, onChange, keyOf }: { g: Gradient; onChange: Props['onChange']; keyOf: (k: string) => string }) => (
  <div role="radiogroup" aria-label="Gradient style" className="flex shrink-0 gap-px overflow-hidden rounded-md border border-rule bg-rule">
    {(['linear', 'radial'] as const).map((t) => (
      <button key={t} role="radio" aria-checked={g.type === t} className={`px-2.5 py-1 ${g.type === t ? 'bg-ink text-paper' : 'bg-paper hover:bg-paper-sunk'}`} onClick={() => onChange((x) => withType(x, t), keyOf(`type-${t}`))}>
        {t === 'linear' ? 'Linear' : 'Radial'}
      </button>
    ))}
  </div>
)

/**
 * The Gradient tool in the context bar: what takes one click. Style, a look at
 * the gradient (a click opens the panel's stop editor), the picked stop's
 * color, the angle of a linear one, Reverse and Remove. Stops are added and
 * moved in the panel, where the bar has room for handles.
 */
export function GradientBar(p: Props & { onOpenPanel: () => void }) {
  const seq = useRef(0)
  const key = (k: string) => `gradient-bar-${k}-${seq.current}`
  const done = () => seq.current++
  const g = p.gradient
  if (!p.shapes) return null
  if (!g)
    return (
      <button className="btn h-8 shrink-0 px-2.5" onClick={p.onAdd} data-bar-gradient-add="">
        Add a gradient
      </button>
    )
  const at = Math.min(p.picked, g.stops.length - 1)
  return (
    <div className="flex min-w-0 items-center gap-2.5" data-bar-gradient="" onPointerUp={done} onKeyUp={done} onBlur={done}>
      <StyleSwitch g={g} onChange={p.onChange} keyOf={key} />
      <button className="h-6 w-[120px] shrink-0 rounded border border-rule" style={{ background: paintOf(g) }} onClick={p.onOpenPanel} aria-label={`Gradient of ${g.stops.length} stops. Edit its stops in the panel`} title="Edit the stops in the panel" data-bar-gradient-preview="" />
      <label className="flex shrink-0 items-center gap-1.5">
        <span className="text-ink-muted">Stop {at + 1}</span>
        <input type="color" className="size-7 cursor-pointer rounded border border-rule" value={g.stops[at].color} onChange={(e) => p.onChange((x) => colorStop(x, at, e.target.value), key(`color-${at}`))} aria-label={`Color of stop ${at + 1}`} data-bar-gradient-color="" />
      </label>
      {g.type === 'linear' && (
        <label className="flex shrink-0 items-center gap-1.5">
          <span className="text-ink-muted">Angle</span>
          <input
            type="number"
            step={15}
            className="w-16 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
            value={angleOf(g)}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (e.target.value.trim() && Number.isFinite(v)) p.onChange((x) => withAngle(x, ((v % 360) + 360) % 360), key('angle'))
            }}
            aria-label="Gradient angle, degrees"
            data-bar-gradient-angle=""
          />
          <span className="text-ink-muted">°</span>
        </label>
      )}
      <button className="btn h-8 shrink-0 px-2.5" onClick={() => p.onChange(reversed, key('reverse'))} title="Swap the gradient’s ends">
        Reverse
      </button>
      <button className="btn h-8 shrink-0 px-2.5" onClick={p.onRemove} data-bar-gradient-remove="">
        Remove
      </button>
    </div>
  )
}

export function GradientFields(p: Props) {
  const { picked, onPicked: setPicked } = p
  const bar = useRef<HTMLDivElement>(null)
  const seq = useRef(0)
  const key = (k: string) => `gradient-${k}-${seq.current}`
  const done = () => seq.current++
  const g = p.gradient

  if (!p.shapes)
    return (
      <p className="field-hint" data-gradient-fields="">
        Click a filled shape to select it, then add a gradient to it.
      </p>
    )
  if (!g)
    return (
      <div className="space-y-3" data-gradient-fields="">
        <button className="btn w-full" onClick={p.onAdd} data-gradient-add="">
          Add a gradient
        </button>
        <p className="field-hint">Or drag across the shape on the drawing: the gradient runs from where you press to where you let go.</p>
      </div>
    )

  const at = Math.min(picked, g.stops.length - 1)
  const stop = g.stops[at]
  const offsetAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect()
    return r.width > 0 ? Math.min(1, Math.max(0, (clientX - r.left) / r.width)) : 0
  }
  const paint = paintOf(g)
  return (
    <div className="space-y-3" data-gradient-fields="" onPointerUp={done} onKeyUp={done} onBlur={done}>
      <div className="flex items-center gap-2 text-[12.5px]">
        <span className="text-ink-muted">Style</span>
        <StyleSwitch g={g} onChange={p.onChange} keyOf={key} />
        <button className="btn ml-auto h-7 px-2 text-[12.5px]" onClick={() => p.onChange(reversed, key('reverse'))} title="Swap the gradient’s ends">
          Reverse
        </button>
      </div>

      {/* The stops: the bar shows the gradient, each stop a handle under its place on it. */}
      <div className="px-5 lg:px-2.5">
        <div
          ref={bar}
          className="relative h-7 cursor-copy rounded border border-rule"
          style={{ background: paint }}
          title={g.stops.length < MAX_STOPS ? 'Click to add a stop' : `A gradient has ${MAX_STOPS} stops at most`}
          data-gradient-bar=""
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget || g.stops.length >= MAX_STOPS) return
            const made = addStop(g, offsetAt(e.clientX))
            if (made.index < 0) return
            const offset = offsetAt(e.clientX)
            p.onChange((x) => addStop(x, offset).gradient, key('add'))
            setPicked(made.index)
          }}
        >
          {g.stops.map((s, i) => (
            <button
              key={i}
              role="slider"
              aria-label={`Stop ${i + 1} of ${g.stops.length}, ${s.color}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(s.offset * 100)}
              aria-valuetext={`${Math.round(s.offset * 100)}%`}
              data-gradient-stop={i}
              data-picked={i === at ? '' : undefined}
              className={`absolute top-full grid size-11 -translate-x-1/2 lg:size-6 cursor-ew-resize touch-none place-items-center rounded-sm border bg-paper shadow-sm ${i === at ? 'z-10 border-ink ring-1 ring-ink' : 'border-rule'}`}
              style={{ left: `${s.offset * 100}%`, marginTop: 3 }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                setPicked(i)
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const offset = offsetAt(e.clientX)
                p.onChange((x) => moveStop(x, i, offset), key(`move-${i}`))
              }}
              onKeyDown={(e) => {
                const step = (e.shiftKey ? 0.1 : 0.01) * (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0)
                if (step) {
                  e.preventDefault()
                  e.stopPropagation()
                  p.onChange((x) => moveStop(x, i, (x.stops[i]?.offset ?? 0) + step), key(`move-${i}`))
                } else if ((e.key === 'Delete' || e.key === 'Backspace') && g.stops.length > 2) {
                  e.preventDefault()
                  e.stopPropagation()
                  p.onChange((x) => removeStop(x, i), key('remove'))
                  setPicked(Math.max(0, i - 1))
                }
              }}
            >
              <span aria-hidden="true" className="size-3.5 rounded-[2px] border border-rule" style={{ background: s.color }} />
            </button>
          ))}
        </div>
        <div className="h-13 lg:h-8" />
      </div>

      <div className="flex items-center gap-2 text-[13px]">
        <input type="color" className="size-8 shrink-0 cursor-pointer rounded border border-rule" value={stop.color} onChange={(e) => p.onChange((x) => colorStop(x, at, e.target.value), key(`color-${at}`))} aria-label={`Color of stop ${at + 1}`} data-gradient-color="" />
        <span className="num">{stop.color}</span>
        <label className="ml-auto flex items-center gap-1.5">
          <span className="text-ink-muted">At</span>
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            className="w-16 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
            value={Math.round(stop.offset * 100)}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (e.target.value.trim() && Number.isFinite(v)) p.onChange((x) => moveStop(x, at, v / 100), key(`move-${at}`))
            }}
            aria-label={`Place of stop ${at + 1}, percent`}
          />
          <span className="text-ink-muted">%</span>
        </label>
      </div>
      <div className="flex gap-2">
        <button
          className="btn grow"
          disabled={g.stops.length <= 2}
          onClick={() => {
            p.onChange((x) => removeStop(x, at), key('remove'))
            setPicked(Math.max(0, at - 1))
          }}
          data-gradient-remove-stop=""
        >
          Remove stop
        </button>
        <button className="btn grow" onClick={p.onRemove} data-gradient-remove="">
          Remove gradient
        </button>
      </div>
      <p className="field-hint">
        Click the bar to add a stop (up to {MAX_STOPS}); drag a stop, or use the arrow keys, to move it. On the drawing, drag across the shape to set where the gradient runs, or drag the ends of its
        line.{p.shapes > 1 ? ` Changes apply to all ${p.shapes} selected shapes.` : ''} SVG, PDF and EPS keep gradients; DXF and cutting machines don’t.
      </p>
    </div>
  )
}
