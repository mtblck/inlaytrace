/** Under the canvas, where it's seen: a small image's upscale failed (the trace without it stays), or its trace waits because of edits. Prepare says the same. */
import type { Workspace } from '../../state/useWorkspace'
import { CanvasNotice } from './CanvasNotice'

export function PrepNotice({ prep, takeSharper }: Pick<Workspace, 'prep' | 'takeSharper'>) {
  const failed = prep.error && !prep.errorBlocks ? prep.error : null
  const ready = takeSharper ? 'The upscaled image is ready. You’ve edited this trace, so it stays until you choose.' : null
  return <CanvasNotice note={failed ?? ready} error={!!failed} actions={[failed ? { label: 'Try again', act: prep.retry } : { label: 'Trace the upscaled image', act: () => takeSharper?.() }]} data={{ 'data-prep-notice': '' }} />
}
