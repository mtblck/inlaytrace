/** The Pencil's and Smooth's settings in the panel: how much the one smooths and whether it redraws the selected path, and how strong the other is. */
import { ALT, TOUCH } from '../lib/keys'
import { ShareEdges } from './PathNodeFields'
import { Slider } from './controls/fields'

export type PencilProps = {
  smoothness: number
  setSmoothness: (n: number) => void
  redraws: boolean
  setRedraws: (on: boolean) => void
  strength: number
  setStrength: (n: number) => void
  /** What Smooth's last stroke did. */
  note: string | null
  error: string | null
  shareEdges: boolean
  onShareEdges: (on: boolean) => void
}

const Failed = ({ error }: { error: string | null }) =>
  error && (
    <p role="alert" className="text-[12.5px] text-accent">
      {error}
    </p>
  )

export function PencilFields(p: PencilProps) {
  return (
    <div className="space-y-3" data-pencil-fields="">
      <p className="field-hint">Drag to draw a line freehand. End it near where it started, and it closes into a filled shape.{TOUCH ? '' : ` Hold ${ALT} to smooth an outline instead.`}</p>
      <Slider label="Smoothness" value={p.smoothness} min={1} max={5} step={1} format={String} onChange={p.setSmoothness} hint="1 keeps to your hand, 5 is smoothest, with the fewest nodes. It counts for the next line you draw." />
      <label className="flex items-start gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={p.redraws} onChange={(e) => p.setRedraws(e.target.checked)} data-pencil-redraws="" />
        Redraw the selected path when I draw along it, or carry it on from its end
      </label>
      {p.redraws && <ShareEdges {...p} />}
      <p className={p.note ? 'text-[12.5px] text-ink-muted' : 'sr-only'} role="status">
        {p.note}
      </p>
      <Failed error={p.error} />
    </div>
  )
}

export function SmoothFields(p: PencilProps) {
  return (
    <div className="space-y-3" data-smooth-fields="">
      <p className="field-hint">Drag along a wobbly outline, and that stretch is evened out. The selected shapes come first.</p>
      <Slider label="Strength" value={p.strength} min={1} max={5} step={1} format={String} onChange={p.setStrength} hint="How much one stroke evens out. It goes by what you see, so zoom in for fine detail, and go over a stretch again for more." />
      <ShareEdges {...p} />
      <p className="text-[12.5px] text-ink-muted" role="status">
        {p.note}
      </p>
      <Failed error={p.error} />
    </div>
  )
}
