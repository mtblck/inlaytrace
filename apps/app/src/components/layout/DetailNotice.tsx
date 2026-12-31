/** Under the canvas: the area painted with Clean up's Detail brush is being traced at 2×, or couldn't be (state/pipeline/useDetail). */
import { useState } from 'react'
import type { Detail } from '../../state/pipeline/useDetail'

export function DetailNotice({ detail }: { detail: Detail }) {
  const { status, retry } = detail
  const note = status.kind === 'working' ? 'Tracing the painted area at 2×…' : status.kind === 'error' ? status.message : null
  const [dismissed, setDismissed] = useState<string | null>(null)
  return (
    // Always there, so screen readers announce what appears in it.
    <div role="status" aria-live="polite">
      {note && dismissed !== note && (
        <div className={`flex items-start gap-3 border-t border-rule bg-paper-sunk px-4 py-2 text-[13px] ${status.kind === 'error' ? 'text-accent' : 'text-ink'}`} data-detail-notice={status.kind}>
          <span className="min-w-0 flex-1">{note}</span>
          {status.kind === 'error' && (
            <>
              <button type="button" className="shrink-0 underline hover:text-ink" onClick={retry}>
                Try again
              </button>
              <button type="button" className="shrink-0 text-ink-muted underline hover:text-ink" onClick={() => setDismissed(note)}>
                Dismiss
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
