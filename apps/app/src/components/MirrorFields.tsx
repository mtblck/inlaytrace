/** Mirror's settings in the panel: the axis or the turn, and the symmetry found in the image. */
import { MAX_ORDER, MIN_ORDER, sameAxis, type Axis, type MirrorAxis, type TurnAxis } from '../lib/mirror'
import { AxisNumber } from './AxisNumber'
import { Choice } from './controls/fields'

export const withoutScore = ({ score: _, ...axis }: Axis & { score: number }): Axis => axis as Axis

function describe(axis: Axis) {
  if (axis.orientation === 'rotation') return `repeats ${axis.order} times round (${axis.cx}, ${axis.cy})`
  return `mirrors across a ${axis.orientation} axis at ${axis.orientation === 'vertical' ? 'x' : 'y'} = ${axis.position}`
}

/** What the image looks like it has, and a way back to it after changing the axis. */
export function Detected({ detected, current, onUse }: { detected: Axis & { score: number }; current: Axis; onUse: () => void }) {
  const using = sameAxis(detected, current)
  return (
    <div className="rounded-md border border-rule-soft bg-paper-sunk px-3 py-2 text-[12.5px]" data-detected="">
      <p>
        The image {describe(detected)}: {Math.floor(detected.score * 100)}% of it matches.
      </p>
      {!using && (
        <button className="mt-1 text-ink-muted underline hover:text-ink" onClick={onUse}>
          Use this axis
        </button>
      )}
    </div>
  )
}

export function MirrorFields({ axis, width, height, onAxis }: { axis: MirrorAxis; width: number; height: number; onAxis: (a: Axis) => void }) {
  const v = axis.orientation === 'vertical'
  const max = v ? width : height
  const set = (patch: Partial<MirrorAxis>) => onAxis({ ...axis, ...patch })
  return (
    <>
      <Choice
        label="Keep"
        value={axis.keep}
        options={
          v
            ? [
                ['start', 'Left'],
                ['end', 'Right'],
              ]
            : [
                ['start', 'Top'],
                ['end', 'Bottom'],
              ]
        }
        onChange={(k) => set({ keep: k })}
      />
      <div>
        <AxisNumber id="axis-pos" label="Position" value={axis.position} min={0} max={max} step={0.5} onChange={(n) => set({ position: n })} action={['Center', () => set({ position: max / 2 })]} />
        <p className="field-hint mt-1">Drag the dashed line on the canvas, or type a position. The faded side gets replaced.</p>
      </div>
    </>
  )
}

export function TurnFields({ axis, width, height, onAxis }: { axis: TurnAxis; width: number; height: number; onAxis: (a: Axis) => void }) {
  const set = (patch: Partial<TurnAxis>) => onAxis({ ...axis, ...patch })
  return (
    <>
      <AxisNumber id="turn-order" label="Repeats" value={axis.order} min={MIN_ORDER} max={MAX_ORDER} step={1} onChange={(n) => set({ order: Math.round(n) })} />
      <div>
        <div className="grid grid-cols-2 gap-2">
          <AxisNumber id="turn-x" label="Center x" value={axis.cx} min={0} max={width} step={0.5} onChange={(n) => set({ cx: n })} />
          <AxisNumber id="turn-y" label="Center y" value={axis.cy} min={0} max={height} step={0.5} onChange={(n) => set({ cy: n })} />
        </div>
        <p className="field-hint mt-1">Drag the dot on the canvas to move the center. Inside the circle, the slice pointing up is kept and the faded rest is replaced by copies of it. Outside the circle stays as it is.</p>
      </div>
    </>
  )
}
