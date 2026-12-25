/** Several images traced at once. */
import { BatchDialog } from '../Batch'
import { track } from '../../lib/track'
import { save } from '../../lib/save'

import type { Workspace } from '../../state/useWorkspace'

export function BatchWindow(w: Workspace) {
  const { batch, setBatch, settings } = w
  if (!batch) return null
  return (
    <BatchDialog
      key={batch.map((f) => f.name).join('|')}
      files={batch}
      settings={settings}
      onClose={() => setBatch(null)}
      onSave={(zip) => {
        track('batch')
        save(zip, `inlay-${settings.preset}-${batch.length}.zip`)
      }}
    />
  )
}
