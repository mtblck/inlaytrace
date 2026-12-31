/** A phone's Download, in reach above the panel even with the panel tucked away (in Image, at the panel's top). */

import { downloadOff } from '../../make/cards'
import type { Workspace } from '../../state/useWorkspace'

export function PhoneDownload(w: Workspace) {
  const { exports, card, workMode, downloadCleanPng } = w
  // As the header's on a wide screen: Image saves the cleaned image, the other steps what the Make card says (make/cards.ts).
  if (workMode === 'clean')
    return (
      <button className="btn btn-primary h-10 shrink-0 px-4" onClick={downloadCleanPng} data-download-png="">
        Download PNG
      </button>
    )
  return (
    <button className="btn btn-primary h-10 shrink-0 px-4" disabled={downloadOff(w)} onClick={() => void card.download.run(exports)} data-download={card.id}>
      {card.download.label}
    </button>
  )
}
