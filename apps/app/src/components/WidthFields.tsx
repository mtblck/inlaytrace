/** The Width tool's panel: the width point in hand by number, and the way back to one width. */
import { ALT, TOUCH } from '../lib/keys'
import type { WidthState } from '../state/editing/useWidth'
import { AxisNumber } from './AxisNumber'

/** Looks off but keeps focus: a disabled button would pass it on as its own press turns it off. */
const OFF = 'cursor-default opacity-45 hover:border-rule'
const shown = (v: number) => Math.round(v * 100) / 100

export function WidthFields({ width: w }: { width: WidthState['width'] }) {
  const { point } = w
  return (
    <div className="mb-3 space-y-3" data-width-fields="">
      <p className="field-hint">
        Drag out from a line to make it wider there, or back to make it narrower.{TOUCH ? '' : ` Hold ${ALT} to change one side alone.`} Drag a width point’s diamond to slide it along the line. It works on lines, not on filled shapes.
      </p>
      {point && (
        <>
          <AxisNumber id="width-all" label="Width here" value={shown(point.l + point.r)} min={0} max={5000} step={0.5} onChange={(n) => w.set(null, n)} />
          <div className="grid grid-cols-2 gap-2">
            <AxisNumber id="width-side-1" label="Side 1" value={shown(point.l)} min={0} max={5000} step={0.5} onChange={(n) => w.set('l', n)} />
            <AxisNumber id="width-side-2" label="Side 2" value={shown(point.r)} min={0} max={5000} step={0.5} onChange={(n) => w.set('r', n)} />
          </div>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button className={`btn ${point ? '' : OFF}`} onClick={w.removePoint} aria-disabled={!point || undefined} title="Take the picked width point out (Delete)">
          Remove point
        </button>
        <button className={`btn ${w.points ? '' : OFF}`} onClick={w.evenOut} aria-disabled={!w.points || undefined} title="Take all its width points out: a plain line again, as wide as it was">
          Make even
        </button>
      </div>
      <p className="field-hint text-ink" role="status" data-width-note="">
        {w.note}
      </p>
    </div>
  )
}
