/**
 * The Tumbler wrap card's options (make/tumbler.ts): the cup's size, how tall
 * the art is on it, and a preview of the flat wrap, outline and all.
 */
import { useId, useMemo } from 'react'
import { artFit, inUnit, wrapProblem, wrapSvg, type WrapOptions, type WrapUnit } from '../../make/tumbler'
import { Row } from '../Rows'
import type { Doc } from '../../lib/doc'
import type { Workspace } from '../../state/useWorkspace'

const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

export function TumblerSection({ doc, edits, jobs }: Workspace & { doc: Doc }) {
  const { wrap: o, setWrap, jobError } = jobs
  const set = (patch: Partial<WrapOptions>) => setWrap((was) => ({ ...was, ...patch }))
  const ids = { unit: useId(), top: useId(), bottom: useId(), height: useId(), art: useId() }
  const problem = wrapProblem(o)
  const fit = problem ? null : artFit(o, doc)
  const preview = useMemo(() => {
    if (problem) return null
    try {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(wrapSvg(doc, edits.inks, o))}`
    } catch {
      return null
    }
  }, [doc, edits.inks, o, problem])
  const field = (key: 'top' | 'bottom' | 'height' | 'art', label: string) => (
    <div className="flex items-center gap-2">
      <label htmlFor={ids[key]} className="field-label w-24">
        {label}
      </label>
      <input id={ids[key]} type="number" inputMode="decimal" min={0} step={o.unit === 'mm' ? 1 : 0.05} className={number} value={Number.isFinite(o[key]) ? o[key] : ''} onChange={(e) => set({ [key]: e.target.valueAsNumber })} />
      <span className="field-hint">{o.unit}</span>
    </div>
  )
  return (
    <Row id="tumbler" title="Tumbler wrap" summary={problem ? 'Needs sizes' : `${o.top} × ${o.bottom} × ${o.height} ${o.unit}`}>
      <div className="space-y-3 px-5 pb-4" data-tumbler="">
        {jobError && (
          <p role="alert" className="field-hint text-accent">
            {jobError}
          </p>
        )}
        {preview ? (
          <figure>
            <img src={preview} alt="The flat wrap: the drawing bent to the cup, inside a red outline to cut along" className="block max-h-56 w-full rounded-md border border-rule bg-white object-contain p-2" data-tumbler-preview="" />
          </figure>
        ) : (
          <p className="field-hint text-accent" role="status">
            {problem}
          </p>
        )}
        <p className="field-hint">Measure the outside of the cup where the art goes: across the top, across the bottom, and the height between them. The same top and bottom make a straight wrap.</p>
        <div className="flex items-center gap-2">
          <label htmlFor={ids.unit} className="field-label w-24">
            Unit
          </label>
          <select id={ids.unit} className="rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]" value={o.unit} onChange={(e) => setWrap((was) => inUnit(was, e.target.value as WrapUnit))}>
            <option value="mm">mm</option>
            <option value="in">inches</option>
          </select>
        </div>
        {field('top', 'Top across')}
        {field('bottom', 'Bottom across')}
        {field('height', 'Band height')}
        {field('art', 'Art height')}
        {fit?.past && (
          <p className="field-hint text-accent" data-wrap-wide="">
            {fit.wraps ? 'The art is wider than the cup goes round, so its ends overlap: make it shorter.' : 'The art goes more than halfway round the cup, so it won’t all show from the front.'}
          </p>
        )}
        <label className="flex items-start justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium text-ink">Leave out the background</span>
            <span className="field-hint block">Only the art goes on the cup, not the shape behind it.</span>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={o.noBackground} onChange={(e) => set({ noBackground: e.target.checked })} />
        </label>
      </div>
    </Row>
  )
}
