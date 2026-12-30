/** What the trace is doing, or how long it took. */

import type { Workspace } from '../../state/useWorkspace'

export function StatusLine(w: Workspace) {
  const text = statusText(w)
  return w.status.kind === 'error' ? <span className="text-accent">{text}</span> : text
}

/** The status as plain text, also the status strip's title for a line it cuts short. */
export function statusText({ status, fresh }: Pick<Workspace, 'status' | 'fresh'>): string | null {
  if (status.kind === 'tracing') return 'Tracing…'
  if (status.kind === 'done') return `Traced in ${status.ms.toLocaleString()} ms${fresh ? '' : ', optimizing…'}`
  if (status.kind === 'opened') return `Opened the SVG${fresh ? '' : ', optimizing…'}`
  if (status.kind === 'error') return status.message
  return null
}
