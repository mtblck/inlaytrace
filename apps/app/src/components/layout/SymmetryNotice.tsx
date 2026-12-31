/** Under the canvas: the trace was made symmetrical by itself, or nearly is and could be (state/pipeline/useSymmetric). */
import { useState } from 'react'
import type { Axis } from '../../lib/mirror'
import type { Symmetric } from '../../state/pipeline/useSymmetric'

/** "the left half is mirrored onto the right", for an axis as found (its kept side is always the start). */
export function symmetryDoes(axis: Axis) {
  if (axis.orientation === 'rotation') return `the top slice is repeated ${axis.order} times around the center`
  const [kept, other] = axis.orientation === 'vertical' ? ['left', 'right'] : ['top', 'bottom']
  return `the ${axis.keep === 'start' ? kept : other} half is mirrored onto the ${axis.keep === 'start' ? other : kept}`
}

export function SymmetryNotice({ symmetric }: { symmetric: Symmetric }) {
  const { applied, offered, error, choose } = symmetric
  const found = applied ?? offered
  const pct = found ? Math.floor(found.score * 100) : 0
  const note = error ?? (applied ? `Made exactly symmetrical: ${symmetryDoes(applied)} (${pct}% of the image matched).` : offered ? `This image is nearly symmetrical (${pct}% matches). Making it exact would mean ${symmetryDoes(offered)}.` : null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  return (
    // Always there, so screen readers announce what appears in it.
    <div role="status" aria-live="polite">
      {note && dismissed !== note && (
        <div className={`flex items-start gap-3 border-t border-rule bg-paper-sunk px-4 py-2 text-[13px] ${error ? 'text-accent' : 'text-ink'}`} data-symmetry-notice={applied ? 'applied' : offered ? 'offered' : 'error'}>
          <span className="min-w-0 flex-1">{note}</span>
          {applied && (
            <button type="button" className="shrink-0 underline hover:text-ink" onClick={() => choose(false)}>
              Keep it as drawn
            </button>
          )}
          {offered && !error && (
            <button type="button" className="shrink-0 underline hover:text-ink" onClick={() => choose(true)}>
              Make it symmetrical
            </button>
          )}
          <button type="button" className="shrink-0 text-ink-muted underline hover:text-ink" onClick={() => setDismissed(note)}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
