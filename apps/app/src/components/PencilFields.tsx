/** The Pencil's settings in the panel: how much it smooths, and whether it redraws the selected path. */
import { ShareEdges } from './PathNodeFields'
import { Slider } from './controls/fields'

export type PencilProps = { smoothness: number; setSmoothness: (n: number) => void; redraws: boolean; setRedraws: (on: boolean) => void; error: string | null; shareEdges: boolean; onShareEdges: (on: boolean) => void }

export function PencilFields(p: PencilProps) {
  return (
    <div className="space-y-3" data-pencil-fields="">
      <p className="field-hint">Drag to draw a line freehand. End it near where it started, and it closes into a filled shape.</p>
      <Slider label="Smoothness" value={p.smoothness} min={1} max={5} step={1} format={String} onChange={p.setSmoothness} hint="1 keeps to your hand, 5 is smoothest, with the fewest nodes. It counts for the next line you draw." />
      <label className="flex items-start gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={p.redraws} onChange={(e) => p.setRedraws(e.target.checked)} data-pencil-redraws="" />
        Redraw the selected path when I draw along it, or carry it on from its end
      </label>
      {p.redraws && <ShareEdges {...p} />}
      {p.error && (
        <p role="alert" className="text-[12.5px] text-accent">
          {p.error}
        </p>
      )}
    </div>
  )
}
