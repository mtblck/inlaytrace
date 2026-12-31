/**
 * The cutting cards' checks (Laser cut, Cricut and Silhouette): the beam's
 * kerf for a laser (lib/cutFile.ts grows each piece by half of it), and "too
 * thin to cut" (make/thinParts.ts), whose spots are circled on the canvas.
 */
import { useId } from 'react'
import { Row } from '../Rows'
import { MOST_SPOTS } from '../../make/thinParts'
import type { Workspace } from '../../state/useWorkspace'

const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

/** What the check found, in words. */
export function thinNote(parts: number | null, mm: number, laser: boolean): string {
  if (!(mm > 0)) return 'Off: set a width to check for parts too thin to cut.'
  if (parts == null) return 'Checking for parts too thin to cut…'
  if (!parts) return `No part is thinner than ${mm} mm at the export size.`
  const what = laser ? 'a laser may burn them away or they may snap' : 'a blade may tear them, and they are hard to weed'
  const count = parts >= MOST_SPOTS ? `${MOST_SPOTS} or more parts are` : parts === 1 ? '1 part is' : `${parts} parts are`
  return `${count} thinner than ${mm} mm, circled on the canvas: ${what}. Make the drawing bigger, tidy more specks away, or edit those shapes.`
}

export function CutChecks({ jobs, thin, card }: Workspace) {
  const { cut, setCut } = jobs
  const laser = card.id === 'laser'
  const ids = { kerf: useId(), thin: useId(), note: useId(), kerfHint: useId() }
  const found = thin?.parts ?? 0
  return (
    <Row id="cut-checks" title="Cutting" summary={[laser ? (cut.kerf > 0 ? `Kerf ${cut.kerf} mm` : 'No kerf') : null, cut.thin > 0 ? (thin ? (found ? `${found >= MOST_SPOTS ? `${MOST_SPOTS}+` : found} too thin` : 'Nothing too thin') : 'Checking…') : 'No thin check'].filter(Boolean).join(' · ')}>
      <div className="space-y-3 px-5 pb-4" data-cut-checks="">
        {laser && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <label htmlFor={ids.kerf} className="field-label w-24">
                Kerf
              </label>
              <input id={ids.kerf} type="number" inputMode="decimal" min={0} max={2} step={0.05} className={number} value={Number.isFinite(cut.kerf) ? cut.kerf : ''} aria-describedby={ids.kerfHint} onChange={(e) => setCut((c) => ({ ...c, kerf: Math.max(0, e.target.valueAsNumber || 0) }))} data-kerf="" />
              <span className="field-hint">mm</span>
            </div>
            <p id={ids.kerfHint} className="field-hint">
              {cut.kerf > 0
                ? 'Each piece is cut on its own, its outline moved out by half the kerf, so it comes out its drawn size and pieces cut from different sheets fit snugly, as an inlay needs.'
                : 'How wide your laser cuts, often 0.1 to 0.3 mm. At 0, an edge two pieces share is cut once, for pieces cut from one sheet.'}
            </p>
          </div>
        )}
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <label htmlFor={ids.thin} className="field-label w-24">
              Thinnest part
            </label>
            <input id={ids.thin} type="number" inputMode="decimal" min={0} step={0.1} className={number} value={Number.isFinite(cut.thin) ? cut.thin : ''} aria-describedby={ids.note} onChange={(e) => setCut((c) => ({ ...c, thin: Math.max(0, e.target.valueAsNumber || 0) }))} data-thin="" />
            <span className="field-hint">mm</span>
          </div>
          <p id={ids.note} role="status" className={`field-hint ${found ? 'text-accent' : ''}`} data-thin-note="">
            {thinNote(thin?.parts ?? null, cut.thin, laser)}
          </p>
        </div>
      </div>
    </Row>
  )
}
