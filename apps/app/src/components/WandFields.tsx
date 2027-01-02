/** The Magic wand's setting in the panel: how close a color has to be. */
import { MAX_TOLERANCE } from '../lib/wand'
import { Slider } from './controls/fields'

export function WandFields({ tolerance, onTolerance }: { tolerance: number; onTolerance: (n: number) => void }) {
  return (
    <div className="mb-3" data-wand-fields="">
      <Slider label="Tolerance" value={tolerance} min={0} max={MAX_TOLERANCE} step={1} format={String} onChange={onTolerance} hint="How far a shape’s color can be from the one you click: 0 takes only that exact color. Change it after a click to pick more or fewer." />
    </div>
  )
}
