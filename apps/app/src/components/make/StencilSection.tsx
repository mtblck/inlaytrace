/**
 * The Stencil card's options (make/stencil.ts): which parts are cut out of
 * the sheet, the bridges' width and the sheet's margin round the drawing.
 * The canvas shows the stencil meanwhile (StencilStage).
 */
import { useId } from 'react'
import { Row } from '../Rows'
import type { StencilOptions } from '../../make/options'
import type { Workspace } from '../../state/useWorkspace'

const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

export function StencilSection({ jobs }: Workspace) {
  const { stencil: o, setStencil } = jobs
  const set = (patch: Partial<StencilOptions>) => setStencil((was) => ({ ...was, ...patch }))
  const ids = { cut: useId(), bridge: useId(), margin: useId() }
  const mm = (key: 'bridge' | 'margin', label: string, step: number) => (
    <div className="flex items-center gap-2">
      <label htmlFor={ids[key]} className="field-label w-24">
        {label}
      </label>
      <input id={ids[key]} type="number" inputMode="decimal" min={0} step={step} className={number} value={Number.isFinite(o[key]) ? o[key] : ''} onChange={(e) => set({ [key]: Math.max(0, e.target.valueAsNumber || 0) })} data-stencil-field={key} />
      <span className="field-hint">mm</span>
    </div>
  )
  return (
    <Row id="stencil" title="Stencil" summary={`${o.cut === 'dark' ? 'Dark' : 'Light'} parts cut, ${o.bridge} mm bridges`}>
      <div className="space-y-3 px-5 pb-4" data-stencil="">
        <div className="flex items-center gap-2">
          <label htmlFor={ids.cut} className="field-label w-24">
            Cut out
          </label>
          <select id={ids.cut} className="rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]" value={o.cut} onChange={(e) => set({ cut: e.target.value as StencilOptions['cut'] })}>
            <option value="dark">Dark parts</option>
            <option value="light">Light parts</option>
          </select>
        </div>
        {mm('bridge', 'Bridges', 0.5)}
        {mm('margin', 'Margin', 1)}
        <p className="field-hint">The paint goes through what is cut. Every middle the cut goes all the way round, like an O’s, gets a bridge across to the rest of the sheet so it stays in place; a big one gets two. The sheet runs past the drawing by the margin.</p>
      </div>
    </Row>
  )
}
