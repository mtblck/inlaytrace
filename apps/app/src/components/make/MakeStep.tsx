/**
 * The studio's Make step (ADR 0016): what the drawing is for, as cards
 * (make/cards.ts). The card picked sets its settings, the header's Download
 * and the canvas's preview; the Sticker card has the sticker's own options.
 * Every other file type and the size are in the export dialog. Loads on demand.
 */
import { MAKE_CARDS } from '../../make/cards'
import { StickerSection } from '../layout/StickerSection'
import type { Workspace } from '../../state/useWorkspace'

export function MakeStep(w: Workspace) {
  const { card, chooseCard, doc, setExportOpen, exports } = w
  const errors = [exports.copyError, exports.fileError, exports.layersError].filter(Boolean)
  return (
    <>
      <section className="border-b border-rule px-5 py-4" data-section="make" aria-labelledby="make-title">
        <h3 id="make-title" className="mb-3 text-[13px] font-semibold text-ink">
          Made for
        </h3>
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
        <p id="make-blurb" className="field-hint mt-2" data-make-blurb="">
          {card.blurb} <span className="text-ink">{card.download.label} is in the header.</span>
        </p>
        {errors.map((e) => (
          <p key={e} role="alert" className="mt-2 text-[12.5px] text-accent">
            {e}
          </p>
        ))}
        <button className="mt-3 text-[12.5px] font-medium text-accent hover:underline" onClick={() => setExportOpen(true)} data-every-type="">
          Every file type and size…
        </button>
      </section>
      {card.id === 'sticker' && doc && <StickerSection {...w} doc={doc} />}
    </>
  )
}
