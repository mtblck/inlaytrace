/** Align and distribute the selection, and snapping for drags (#213): Edit's Select panel. */
import type { AlignHow, DistributeHow } from '../lib/align'
import type { SnapSettings } from '../lib/snap'
import { combo, MOD, TOUCH } from '../lib/keys'

const mod = MOD === '⌘' ? '⌘' : 'Ctrl+'

/** Align and distribute (#213): on the selection's bounds, or the drawing's for one shape or group. */
export function AlignFields(p: { onAlign: (how: AlignHow) => void; onDistribute: (how: DistributeHow) => void }) {
  const align: [AlignHow, string, string][] = [
    ['left', 'Left', 'Align left edges'],
    ['centre', 'Center', 'Align centers, side to side'],
    ['right', 'Right', 'Align right edges'],
    ['top', 'Top', 'Align top edges'],
    ['middle', 'Middle', 'Align middles, top to bottom'],
    ['bottom', 'Bottom', 'Align bottom edges'],
  ]
  return (
    <div className="space-y-1.5">
      <span className="field-label">Align</span>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Align">
        {align.map(([how, label, title]) => (
          <button key={how} className="btn h-7 px-1 text-[12px]" onClick={() => p.onAlign(how)} title={`${title} (one shape or group: to the drawing)`} data-align={how}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Distribute">
        <button className="btn h-7 px-1 text-[12px]" onClick={() => p.onDistribute('horizontal')} title="Even gaps side to side (three or more)" data-distribute="horizontal">
          Space across
        </button>
        <button className="btn h-7 px-1 text-[12px]" onClick={() => p.onDistribute('vertical')} title="Even gaps top to bottom (three or more)" data-distribute="vertical">
          Space down
        </button>
      </div>
    </div>
  )
}

/** Snapping for drags (#213), remembered on this device. */
export function SnapFields(p: { value: SnapSettings; onChange: (s: SnapSettings) => void }) {
  return (
    <div className="space-y-1">
      <span className="field-label">Snap</span>
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={p.value.nodes} onChange={(e) => p.onChange({ ...p.value, nodes: e.target.checked })} data-snap-nodes="" />
        To nodes
      </label>
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted" title={`Smart guides (${combo(MOD, 'U')})`}>
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={p.value.shapes !== false} onChange={(e) => p.onChange({ ...p.value, shapes: e.target.checked })} data-snap-shapes="" />
        To edges and centers
      </label>
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={p.value.grid} onChange={(e) => p.onChange({ ...p.value, grid: e.target.checked })} data-snap-grid="" />
        To whole pixels
      </label>
      {!TOUCH && <p className="field-hint">Hold {mod === '⌘' ? '⌘' : 'Ctrl'} while dragging to turn snapping off.</p>}
    </div>
  )
}

