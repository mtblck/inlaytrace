/**
 * The cutting cards' checks (Laser cut, Cricut and Silhouette): the beam's
 * kerf for a laser (lib/cutFile.ts grows each piece by half of it), and "too
 * thin to cut" (make/thinParts.ts), whose spots are circled on the canvas.
 */
import { useId } from 'react'
import { Row } from '../Rows'
import { MmField } from './MmField'
import { KERF_NESTED } from '../../lib/cutFile'
import { MOST_KERF, MOST_SPOTS } from '../../make/options'
import { showsCut } from '../../make/cards'
import type { ThinFound } from '../../make/thinParts'
import type { Workspace } from '../../state/useWorkspace'

/** What the check found, in words. `hidden`: a material preview covers the canvas, so the circles don't show. */
export function thinNote(found: ThinFound | 'failed' | null, mm: number, o: { laser: boolean; hidden?: boolean }): string {
  if (!(mm > 0)) return 'Off: set a width to check for parts too thin to cut.'
  if (found === 'failed') return 'The thin-part check couldn’t run. The files still download.'
  if (found == null) return 'Checking for parts too thin to cut…'
  if (found.coarse) return `The drawing is too big to check for parts ${mm} mm wide at this size: try a larger width.`
  const parts = found.parts
  if (!parts) return `No part is thinner than ${mm} mm at the export size.`
  const what = o.laser ? 'a laser may burn them away or they may snap' : 'a blade may tear them, and they are hard to weed'
  const count = parts >= MOST_SPOTS ? `${MOST_SPOTS} or more parts are` : parts === 1 ? '1 part is' : `${parts} parts are`
  const where = o.hidden ? 'circled on the canvas once the preview is off' : 'circled on the canvas'
  return `${count} thinner than ${mm} mm, ${where}: ${what}. Make the drawing bigger, tidy more specks away, or edit those shapes.`
}

/** The row's one-line summary. */
function summaryOf(laser: boolean, kerf: number, thinMm: number, found: ThinFound | 'failed' | null) {
  const parts = found && found !== 'failed' && !found.coarse ? found.parts : null
  const thin = !(thinMm > 0) ? 'No thin check' : found === 'failed' ? 'Thin check off' : found == null ? 'Checking…' : parts == null ? 'Too big to check' : parts ? `${parts >= MOST_SPOTS ? `${MOST_SPOTS}+` : parts} too thin` : 'Nothing too thin'
  return [laser ? (kerf > 0 ? `Kerf ${kerf} mm` : 'No kerf') : null, thin].filter(Boolean).join(' · ')
}

export function CutChecks(w: Workspace) {
  const { jobs, thin, card } = w
  const { cut, setCut, tiled } = jobs
  const laser = card.id === 'laser'
  const ids = { note: useId(), kerfHint: useId() }
  const flagged = !!thin && thin !== 'failed' && thin.parts > 0
  return (
    <Row id="cut-checks" title="Cutting" summary={summaryOf(laser, cut.kerf, cut.thin, thin)}>
      <div className="space-y-3 px-5 pb-4" data-cut-checks="">
        {laser && (
          <div className="space-y-1">
            <MmField label="Kerf" value={cut.kerf} min={0} max={MOST_KERF} step={0.05} describedBy={ids.kerfHint} onChange={(kerf) => setCut((c) => ({ ...c, kerf }))} data="kerf" />
            <p id={ids.kerfHint} className={`field-hint ${cut.kerf > 0 && !tiled ? 'text-accent' : ''}`} data-kerf-hint="">
              {cut.kerf > 0
                ? tiled
                  ? 'Each piece is cut on its own, its outline moved out by half the kerf, so it comes out its drawn size and pieces cut from different sheets fit snugly, as an inlay needs.'
                  : KERF_NESTED
                : 'How wide your laser cuts, often 0.1 to 0.3 mm. At 0, an edge two pieces share is cut once, for pieces cut from one sheet.'}
            </p>
          </div>
        )}
        <div className="space-y-1">
          <MmField label="Thinnest part" value={cut.thin} min={0} max={20} step={0.1} describedBy={ids.note} onChange={(mm) => setCut((c) => ({ ...c, thin: mm }))} data="thin" />
          <p id={ids.note} role="status" className={`field-hint ${flagged ? 'text-accent' : ''}`} data-thin-note="">
            {thinNote(thin, cut.thin, { laser, hidden: showsCut(w) })}
          </p>
        </div>
      </div>
    </Row>
  )
}
