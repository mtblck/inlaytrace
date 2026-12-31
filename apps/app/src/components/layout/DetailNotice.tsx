/** Under the canvas: the area painted with Clean up's Detail brush is being traced at 2×, or couldn't be (state/pipeline/useDetail). */
import type { Detail } from '../../state/pipeline/useDetail'
import { CanvasNotice } from './CanvasNotice'

export function DetailNotice({ detail }: { detail: Detail }) {
  const { status, retry } = detail
  const error = status.kind === 'error' ? status : null
  const note = status.kind === 'working' ? 'Tracing the painted area at 2×…' : error ? error.message : null
  return <CanvasNotice note={note} error={!!error} actions={[error?.retry && { label: 'Try again', act: retry }]} dismiss={!!error} data={{ 'data-detail-notice': status.kind }} />
}
