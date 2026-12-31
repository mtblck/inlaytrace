/** A phone's Download, in reach above the panel even with the panel tucked away (in Clean up, at the panel's top). */

import type { Workspace } from '../../state/useWorkspace'

export function PhoneDownload(w: Workspace) {
  const { exports, exportable, card, engravable } = w
  // The Make step's card says what Download saves (make/cards.ts), as the header's does on a wide screen.
  return (
    <button className="btn btn-primary h-10 shrink-0 px-4" disabled={card.id === 'engrave' ? !engravable : !exportable} onClick={() => void card.download.run(exports)} data-download={card.id}>
      {card.download.label}
    </button>
  )
}
