/**
 * The Laser cut card's option: the cut shown on a material (CutStage), in
 * place of the outlines over the trace. Off by default, so the trace stays in
 * reach for edits.
 */
import { useId } from 'react'
import { MATERIALS } from 'inlaytrace/experimental'
import { Row } from '../Rows'
import type { CutPreview } from '../../make/options'
import type { Workspace } from '../../state/useWorkspace'

export function LaserSection({ jobs }: Workspace) {
  const { cutOn, setCutOn } = jobs
  const id = useId()
  return (
    <Row id="laser" title="Preview" summary={cutOn === 'off' ? 'Outlines over the trace' : `On ${MATERIALS[cutOn].label.toLowerCase()}`}>
      <div className="space-y-2 px-5 pb-4" data-laser="">
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="field-label w-20">
            Show on
          </label>
          <select id={id} className="min-w-0 flex-1 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]" value={cutOn} aria-describedby={`${id}-hint`} onChange={(e) => setCutOn(e.target.value as CutPreview)}>
            <option value="off">The trace (outlines over it)</option>
            {Object.values(MATERIALS).map((m) => (
              <option key={m.name} value={m.name}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <p id={`${id}-hint`} className="field-hint">
          {cutOn === 'off' ? 'Pick a material to see the pieces cut from it, at the export size.' : 'The canvas shows the cut lines burned into the sheet, at the export size. It’s a preview: real cuts depend on the material and your laser’s settings.'}
        </p>
      </div>
    </Row>
  )
}
