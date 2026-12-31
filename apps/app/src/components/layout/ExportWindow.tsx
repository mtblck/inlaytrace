/** The export dialog, with a trace open: Make's other file types and sizes, and a phone's Files. */
import { MAX_PNG_PIXELS } from '../../lib/save'
import type { Workspace } from '../../state/useWorkspace'
import { onDemand } from '../onDemand'

const ExportDialog = onDemand(() => import('../ExportDialog').then((m) => m.ExportDialog))

export function ExportWindow(w: Workspace) {
  const { doc, shown, size, stickerSettings, exports, cutOverlaps, docked, exportOpen, setExportOpen, exportSize, setExportSize, edits, fileBase, exportable } = w
  if (!docked || !doc) return null
  return (
    <ExportDialog
      open={exportOpen}
      onClose={() => setExportOpen(false)}
      name={fileBase}
      sticker={stickerSettings ? `sticker${stickerSettings.cutLine ? ' with a cut line' : ''}` : null}
      size={size}
      aspect={doc.width / doc.height}
      onSize={(s) => setExportSize({ width: s.width, unit: s.unit })}
      onReset={() => setExportSize(null)}
      isDefault={exportSize === null}
      disabled={!exportable}
      onSvg={exports.svg}
      onCopy={exports.copy}
      copied={exports.copied}
      copyError={exports.copyError}
      layersError={exports.layersError}
      fileError={exports.fileError}
      onPng={exports.png}
      maxPixels={MAX_PNG_PIXELS}
      pngError={exports.pngError}
      onPdf={exports.pdf}
      onEps={exports.eps}
      onDxf={exports.dxf}
      onCut={exports.cut}
      cutOverlaps={cutOverlaps}
      onLayers={exports.layers}
      onObjects={exports.objects}
      objectsError={exports.objectsError}
      onSwatches={exports.swatches}
      hasSwatches={shown.length > 0 || !!edits.background}
    />
  )
}
