/** What the trace is doing, or how long it took. */

import type { Workspace } from '../../state/useWorkspace'

export function StatusLine(w: Workspace) {
  const { status, fresh } = w
  return status.kind === 'tracing' ? (
    'Tracing…'
  ) : status.kind === 'done' ? (
    `Traced in ${status.ms.toLocaleString()} ms${fresh ? '' : ', optimizing…'}`
  ) : status.kind === 'opened' ? (
    `Opened the SVG${fresh ? '' : ', optimizing…'}`
  ) : status.kind === 'error' ? (
    <span className="text-accent">{status.message}</span>
  ) : null
}
