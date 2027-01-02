/** The Pen, Pencil and Shape tools' settings in the panel (#210). */
import { MAX_SIDES, MIN_SIDES, type ShapeSettings } from '../lib/draw'
import { ALT, SHIFT } from '../lib/keys'
import { AxisNumber } from './AxisNumber'
import { PencilFields, SmoothFields, type PencilProps } from './PencilFields'
import { ShapeKinds } from './ShapeKinds'

/** What shape, its colour (shared with Fill) and a line's width. */
export type DrawProps = {
  shape: ShapeSettings
  onShape: (s: ShapeSettings) => void
  strokeWidth: number
  onStrokeWidth: (w: number) => void
  colour: string
  onColour: (hex: string) => void
  /** Colours in the drawing, offered as swatches. */
  inks: string[]
  /** Arm the eyedropper for the drawing colour; `picking` while it is. */
  onPick: () => void
  picking: boolean
  /** How many nodes the Pen has down, and the panel's Finish and Cancel for it. */
  penNodes: number
  onPenCommand: (kind: 'finish' | 'cancel') => void
  pencil: PencilProps
  /** Draw the chosen shape in the middle of the drawing, without a drag. */
  onAddShape: () => void
}

const SHIFT_HINT = `${SHIFT} makes it square, a circle or a 45° line; ${ALT} draws it from the center.`

export function DrawFields(p: DrawProps & { tool: 'pen' | 'pencil' | 'smooth' | 'shape' }) {
  const swatches = [...new Set(p.inks.map((h) => h.toLowerCase()))].slice(0, 16)
  const set = (patch: Partial<ShapeSettings>) => p.onShape({ ...p.shape, ...patch })
  const lines = p.tool !== 'shape' || p.shape.kind === 'line'
  if (p.tool === 'smooth') return <SmoothFields {...p.pencil} />
  return (
    <div className="space-y-3" data-draw-fields={p.tool}>
      {p.tool === 'pencil' ? (
        <PencilFields {...p.pencil} />
      ) : (
        <p className="field-hint">
          {p.tool === 'pen'
            ? 'Click to put down corners, drag to pull out a curve. Click the first node to close the shape (filled), or press Enter or Esc to end it as a line. Backspace takes back a node.'
            : `Drag to draw. ${SHIFT_HINT} The new shape goes just above the selected one.`}
        </p>
      )}
      {p.tool === 'pen' && (
        // For a Pen without a keyboard: what Enter (or Esc) and Backspace-all do. Always there, so focus
        // stays put when a press ends the path and the buttons turn off.
        <div className="grid grid-cols-2 gap-2">
          <button className="btn" onClick={() => p.onPenCommand('finish')} disabled={p.penNodes < 2} title="End the path here, as a line (Enter)">
            Finish line
          </button>
          <button className="btn" onClick={() => p.onPenCommand('cancel')} disabled={p.penNodes < 1} title="Drop the path you’re drawing">
            Cancel
          </button>
        </div>
      )}
      {p.tool === 'shape' && (
        <>
          <ShapeKinds kind={p.shape.kind} onKind={(kind) => set({ kind })} />
          {p.shape.kind === 'rect' && <AxisNumber id="shape-radius" label="Corner radius" value={p.shape.radius} min={0} max={10000} step={1} onChange={(n) => set({ radius: n })} />}
          {p.shape.kind === 'polygon' && <AxisNumber id="shape-sides" label="Sides" value={p.shape.sides} min={MIN_SIDES} max={MAX_SIDES} step={1} onChange={(n) => set({ sides: Math.round(n) })} />}
          <button className="btn w-full" onClick={p.onAddShape} title="Draw this shape in the middle of the drawing; then move and size it with Select">
            Add shape
          </button>
        </>
      )}
      {lines && <AxisNumber id="draw-stroke" label="Line width" value={p.strokeWidth} min={0.5} max={500} step={0.5} onChange={p.onStrokeWidth} />}
      <div className="flex items-center gap-2">
        <input type="color" className="size-8 shrink-0 cursor-pointer rounded border border-rule" value={p.colour} onChange={(e) => p.onColour(e.target.value)} aria-label="Drawing color" />
        <span className="num grow text-[13px]">{p.colour}</span>
        <button className={`btn ${p.picking ? 'text-accent' : ''}`} onClick={p.onPick} aria-pressed={p.picking} title="Pick the color from the original image">
          Pick
        </button>
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Draw with a color from the drawing">
          {swatches.map((hex) => (
            <button
              key={hex}
              className={`size-6 rounded border ${hex === p.colour.toLowerCase() ? 'border-ink ring-1 ring-ink' : 'border-rule'}`}
              style={{ background: hex }}
              title={hex}
              aria-label={`Draw with ${hex}`}
              aria-pressed={hex === p.colour.toLowerCase()}
              onClick={() => p.onColour(hex)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
