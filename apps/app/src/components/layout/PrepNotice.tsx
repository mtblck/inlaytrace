/** Under the canvas, where it's seen: a small image's upscale failed (the trace without it stays), or its trace waits because of edits. Prepare says the same. */
import { useState } from 'react'
import type { Workspace } from '../../state/useWorkspace'

export function PrepNotice({ prep, takeSharper }: Pick<Workspace, 'prep' | 'takeSharper'>) {
  const failed = prep.error && !prep.errorBlocks ? prep.error : null
  const ready = takeSharper ? 'The upscaled image is ready. You’ve edited this trace, so it stays until you choose.' : null
  const note = failed ?? ready
  const [dismissed, setDismissed] = useState<string | null>(null)
  return (
    // Always there, so screen readers announce what appears in it.
    <div role="status" aria-live="polite">
      {note && dismissed !== note && (
        <div className={`flex items-start gap-3 border-t border-rule bg-paper-sunk px-4 py-2 text-[13px] ${failed ? 'text-accent' : 'text-ink'}`} data-prep-notice="">
          <span className="min-w-0 flex-1">{note}</span>
          {failed ? (
            <button type="button" className="shrink-0 underline hover:text-ink" onClick={prep.retry}>
              Try again
            </button>
          ) : (
            <button type="button" className="shrink-0 underline hover:text-ink" onClick={() => takeSharper?.()}>
              Trace the upscaled image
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
