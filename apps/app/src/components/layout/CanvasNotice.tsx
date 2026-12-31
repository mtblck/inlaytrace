/** A note under the canvas, where it's seen (PrepNotice, DetailNotice, SymmetryNotice): what happened, what you can do, and Dismiss. */
import { useState } from 'react'
import { rescueFocus, stageRegion } from '../../lib/focus'

export type NoticeAction = { label: string; act: () => void } | false | null | undefined

/** `data`: the notice's own data attribute, which the browser checks find it by. */
export function CanvasNotice({ note, error = false, actions = [], dismiss = true, data }: { note: string | null; error?: boolean; actions?: NoticeAction[]; dismiss?: boolean; data: Record<`data-${string}`, string> }) {
  const [dismissed, setDismissed] = useState<string | null>(null)
  // Each button takes the notice, or itself, away: the drawing gets focus, not the page (WCAG 2.4.3).
  const then = (act: () => void) => () => (act(), setTimeout(() => rescueFocus(stageRegion())))
  return (
    // Always there, so screen readers announce what appears in it.
    <div role="status" aria-live="polite">
      {note && dismissed !== note && (
        <div className={`flex items-start gap-3 border-t border-rule bg-paper-sunk px-4 py-2 text-[13px] ${error ? 'text-accent' : 'text-ink'}`} {...data}>
          <span className="min-w-0 flex-1">{note}</span>
          {actions.map(
            (a) =>
              a && (
                <button key={a.label} type="button" className="shrink-0 underline hover:text-ink" onClick={then(a.act)}>
                  {a.label}
                </button>
              ),
          )}
          {dismiss && (
            <button type="button" className="shrink-0 text-ink-muted underline hover:text-ink" onClick={then(() => setDismissed(note))}>
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  )
}
