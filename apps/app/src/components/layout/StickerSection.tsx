/** The sticker and its cut line, a row of the panel. */
import { marginLabel, STICKER_SHAPES } from '../../lib/sticker'
import { onDemand } from '../onDemand'
import { Row } from '../Rows'
import type { Doc } from '../../lib/doc'
import type { Workspace } from '../../state/useWorkspace'

/** Loads with the first trace (loadParts), so the first visit downloads less. */
const StickerPanel = onDemand(() => import('../Sticker').then((m) => m.StickerPanel))

export function StickerSection(w: Workspace & { doc: Doc }) {
  const { doc, size, stickerSettings, stickerInks, commit, side, stickerBusy, stickerError } = w
  return (
    <Row
      id="sticker"
      title="Sticker & cut lines"
      summary={stickerSettings ? `${STICKER_SHAPES.find((t) => t.id === stickerSettings.shape)?.label ?? ''}, ${marginLabel(stickerSettings, side, doc.width, size)}${stickerSettings.cutLine ? ' · cut line' : ''}` : 'Off'}
    >
      <StickerPanel
        sticker={stickerSettings}
        onChange={(next, key) => commit((e) => ({ ...e, sticker: next }), key ?? null)}
        inks={stickerInks}
        marginLabel={stickerSettings ? marginLabel(stickerSettings, side, doc.width, size) : ''}
        busy={stickerBusy}
        error={stickerError}
      />
    </Row>
  )
}
