/** A phone's Download, in reach above the panel even with the panel tucked away (in Clean up, at the panel's top). */

import type { Workspace } from '../../state/useWorkspace'

export function PhoneDownload(w: Workspace) {
  const { exports, exportable } = w
  return (
    <button className="btn btn-primary h-10 shrink-0 px-4" disabled={!exportable} onClick={exports.svg}>
      Download SVG
    </button>
  )
}
