/** The export row: a phone's Export view, and a wide screen's before a trace opens. */
import { Row } from '../Rows'
import { MAX_PNG_PIXELS } from '../../lib/save'
import type { Workspace } from '../../state/useWorkspace'
import { onDemand } from '../onDemand'

const ExportOptions = onDemand(() => import('../ExportOptions').then((m) => m.ExportOptions))

export function ExportSection(w: Workspace) {
  const { doc, shown, size, exports, cutOverlaps, exportSize, setExportSize, edits, exportable } = w
  return (
    <Row id="export" title="Export" phone="export" summary={doc ? `SVG · ${size.width.toLocaleString()} × ${size.height.toLocaleString()} ${size.unit}` : 'SVG'}>
      <div className="grid grid-cols-2 gap-2" id="export">
        <button className="btn" disabled={!exportable} onClick={exports.copy}>
          {exports.copied ? 'Copied' : 'Copy SVG'}
        </button>
        <button className="btn" disabled={!exportable} onClick={exports.layers} title="One SVG per ink, in a .zip">
          Layers (.zip)
        </button>
        <button className="btn col-span-2" disabled={!exportable} onClick={exports.objects} title="One SVG per object (each icon or sticker), cropped to it, in a .zip" data-objects-zip="">
          Objects (.zip)
        </button>
        {[exports.copyError, exports.fileError, exports.layersError, exports.objectsError].map(
          (error, i) =>
            error && (
              <p key={i} role="alert" className="col-span-2 text-[12.5px] text-accent">
                {error}
              </p>
            ),
        )}
      </div>
      {doc && (
        <ExportOptions
          size={size}
          aspect={doc.width / doc.height}
          onSize={(s) => setExportSize({ width: s.width, unit: s.unit })}
          maxPixels={MAX_PNG_PIXELS}
          pngError={exports.pngError}
          onReset={() => setExportSize(null)}
          isDefault={exportSize === null}
          disabled={!exportable}
          onPng={exports.png}
          onPdf={exports.pdf}
          onEps={exports.eps}
          onDxf={exports.dxf}
          onCut={exports.cut}
          cutOverlaps={cutOverlaps}
          onSwatches={exports.swatches}
          hasSwatches={shown.length > 0 || !!edits.background}
        />
      )}
    </Row>
  )
}
