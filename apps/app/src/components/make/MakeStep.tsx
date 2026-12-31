/**
 * The Make step (ADR 0016): what the drawing is for, as cards
 * (make/cards.ts). The card picked sets its settings, Download (the header's, a phone's above the panel)
 * and the canvas's preview; the Sticker card has the sticker's own options.
 * Every other file type and the size are in the export dialog; a failed
 * download says so at the top of the panel (SidePanel). Loads on demand.
 */
import { useEffect, useRef } from 'react'
import { MAKE_CARDS } from '../../make/cards'
import { CUT_OVERLAPS } from '../../lib/cutFile'
import { StickerSection } from '../layout/StickerSection'
import { EngraveSection } from './EngraveSection'
import { ShadeSection } from './ShadeSection'
import { TumblerSection } from './TumblerSection'
import { LaserSection } from './LaserSection'
import { CutChecks } from './CutChecks'
import { StencilSection } from './StencilSection'
import { PrintSection } from './PrintSection'
import type { Workspace } from '../../state/useWorkspace'

/** The row a card opens on: its own options, or Cricut's cutting check. */
const PANELS: Record<string, string> = { sticker: 'sticker', laser: 'laser', stencil: 'stencil', engrave: 'engrave', shading: 'shading', tumbler: 'tumbler', print3d: 'print3d', cricut: 'cut-checks' }
/** The card whose row was last opened, for the page's life. */
let lastCard: string | null = null

export function MakeStep(w: Workspace) {
  const { card, chooseCard, doc, setExportOpen, cutOverlaps, openRow, wide, settings } = w
  // A card with options of its own opens them once it is the card (a cancelled re-trace leaves it unpicked):
  // only on a change of card, kept across visits to Make, so a row folded by hand stays folded.
  const open = useRef(openRow)
  open.current = openRow
  useEffect(() => {
    if (card.id === lastCard) return
    lastCard = card.id
    if (PANELS[card.id]) open.current('sticker', PANELS[card.id])
  }, [card.id])
  return (
    <>
      <section className="border-b border-rule px-5 py-4" data-section="make" aria-labelledby="make-title">
        <h2 id="make-title" className="mb-3 text-[13px] font-semibold text-ink">
          Made for
        </h2>
        <div role="radiogroup" aria-label="Made for" aria-describedby="make-blurb" className="grid grid-cols-2 gap-2" data-make-cards="">
          {MAKE_CARDS.map((c) => {
            const on = c.id === card.id
            return (
              <button
                key={c.id}
                role="radio"
                aria-checked={on}
                onClick={() => chooseCard(c.id)}
                className={`flex min-h-12 items-center rounded-md px-3 py-2 text-left text-[13.5px] leading-snug ${on ? 'border-2 border-ink bg-paper-sunk font-semibold text-ink' : 'border border-rule bg-paper font-medium text-ink hover:border-ink-faint'}`}
                data-make-card={c.id}
              >
                {c.label}
              </button>
            )
          })}
        </div>
        <p id="make-blurb" className="field-hint mt-2" aria-live="polite" data-make-blurb="">
          {card.blurb} <span className="text-ink">{card.download.label} is {wide ? 'in the header' : 'above the panel'}.</span>
        </p>
        {card.id === 'laser' && settings.preset === 'lowpoly' && (
          <p className="field-hint mt-2 text-accent" data-cut-overlaps="">
            Low-poly’s triangles overlap a hair so no seams show, so the laser would cut each edge between two colors twice. For a cut file, pick another look.
          </p>
        )}
        {card.id === 'laser' && cutOverlaps && (
          <p className="field-hint mt-2 text-accent" data-cut-overlaps="">
            {CUT_OVERLAPS}
          </p>
        )}
        <button className="mt-3 text-[12.5px] font-medium text-accent hover:underline" onClick={() => setExportOpen(true)} data-every-type="">
          Other file types and sizes…
        </button>
      </section>
      {card.id === 'sticker' && doc && <StickerSection {...w} doc={doc} />}
      {card.id === 'laser' && <LaserSection {...w} />}
      {(card.id === 'laser' || card.id === 'cricut') && <CutChecks {...w} />}
      {card.id === 'stencil' && <StencilSection {...w} />}
      {card.id === 'engrave' && <EngraveSection {...w} />}
      {card.id === 'shading' && <ShadeSection {...w} />}
      {card.id === 'tumbler' && doc && <TumblerSection {...w} doc={doc} />}
      {card.id === 'print3d' && doc && <PrintSection {...w} doc={doc} />}
    </>
  )
}
