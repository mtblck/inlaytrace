/**
 * The Stencil card's options (make/stencil.ts): which parts are cut out of
 * the sheet, the bridges' width and the sheet's margin round the drawing.
 * The canvas shows the stencil meanwhile (StencilStage).
 */
import { useId } from 'react'
import { Row } from '../Rows'
import { MmField } from './MmField'
import type { StencilOptions } from '../../make/options'
import type { Workspace } from '../../state/useWorkspace'

export function StencilSection({ jobs }: Workspace) {
  const { stencil: o, setStencil } = jobs
  const set = (patch: Partial<StencilOptions>) => setStencil((was) => ({ ...was, ...patch }))
  const cutId = useId()
  return (
    <Row id="stencil" title="Stencil" summary={`${o.cut === 'dark' ? 'Dark' : 'Light'} parts cut, ${o.bridge} mm bridges`}>
      <div className="space-y-3 px-5 pb-4" data-stencil="">
        <div className="flex items-center gap-2">
          <label htmlFor={cutId} className="field-label w-24">
            Cut out
          </label>
          <select id={cutId} className="rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]" value={o.cut} onChange={(e) => set({ cut: e.target.value as StencilOptions['cut'] })}>
            <option value="dark">Dark parts</option>
            <option value="light">Light parts</option>
          </select>
        </div>
        <MmField label="Bridges" value={o.bridge} min={0.3} max={20} step={0.5} onChange={(bridge) => set({ bridge })} data="bridge" />
        <MmField label="Margin" value={o.margin} min={0} max={100} step={1} onChange={(margin) => set({ margin })} data="margin" />
        <p className="field-hint">The paint goes through what is cut. Every middle the cut goes all the way round, like an O’s, gets a bridge across to the rest of the sheet so it stays in place; a big one gets two. The sheet runs past the drawing by the margin, at least a bridge wide.</p>
      </div>
    </Row>
  )
}
