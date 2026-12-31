/** The export dialog of the studio shell (Studio.tsx): every format, with what each is for. */
import { useEffect, useRef, type ReactNode } from 'react'
import { CUT_OVERLAPS } from '../lib/cutFile'
import type { SwatchFormat } from '../lib/swatches'
import type { ExportSize } from '../lib/exportSize'
import { PngResolution, SizeField, SWATCHES, UnitSelect, useDxfCurves, usePngSize } from './controls/ExportSize'

type ExportProps = {
  open: boolean
  onClose: () => void
  name: string
  size: ExportSize
  aspect: number
  onSize: (size: ExportSize) => void
  onReset: () => void
  isDefault: boolean
  disabled: boolean
  onSvg: () => void
  onCopy: () => void
  copied: boolean
  copyError: string | null
  layersError: string | null
  /** PDF, EPS, DXF, the laser cut file or the swatches couldn't be made. */
  fileError: string | null
  onPng: (scale: number, dpi: number) => void
  maxPixels: number
  pngError: string | null
  onPdf: () => void
  onEps: () => void
  /** Curves as true arcs, or as short straight pieces for software that reads no arcs. */
  onDxf: (curves: 'arcs' | 'lines') => void
  /** The laser cut file: outlines only, each shared edge once (or with the Laser cut card's kerf, each piece whole and grown by half of it), as an SVG or a DXF (its curves as the DXF's). */
  onCut: (format: 'svg' | 'dxf', curves: 'arcs' | 'lines') => void
  onLayers: () => void
  onObjects: () => void
  objectsError: string | null
  onSwatches: (format: SwatchFormat) => void
  hasSwatches: boolean
  /** The shapes are stacked, so a cut file would hold the outlines hidden under them too. */
  cutOverlaps?: boolean
  /** What the sticker adds to each file, when it is on. */
  sticker: string | null
}

/**
 * Every way out, in one dialog: the size all of them share, then each format
 * as a card that says what it is for. Opened from the arrow beside Download.
 */
export function ExportDialog(p: ExportProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const [curves, setCurves] = useDxfCurves()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (p.open && !d.open) d.showModal()
    else if (!p.open && d.open) d.close()
  }, [p.open])
  const png = usePngSize(p.size, p.maxPixels)
  const { px, tooBig } = png
  const sized = { size: p.size, aspect: p.aspect, onSize: p.onSize }
  const field = (k: 'width' | 'height', label: string) => (
    <SizeField {...sized} k={k} label={label} className="flex min-w-0 items-center gap-2" labelClass="field-label shrink-0" inputClass="h-9 w-28 min-w-0 rounded-md border border-rule bg-paper px-2 font-mono text-[13px]" />
  )
  const select = 'h-9 rounded-md border border-rule bg-paper px-2 text-[13px]'
  /** A format: its name, what it is for, and its button (named as the button always was, so it reads the same aloud). */
  const card = (ext: string, title: string, what: string, action: ReactNode, wide = false) => (
    <div className={`flex flex-col gap-2 rounded-lg border border-rule bg-paper p-3.5 ${wide ? 'sm:col-span-2' : ''}`} data-export-card={ext}>
      <div className="flex items-baseline gap-2">
        <span className="rounded bg-paper-sunk px-1.5 py-0.5 font-mono text-[12px] font-medium text-ink">{ext}</span>
        <h3 className="text-[13.5px] font-semibold text-ink">{title}</h3>
      </div>
      <p className="grow text-[12.5px] text-ink-muted">{what}</p>
      <div className="flex flex-wrap items-center gap-2">{action}</div>
    </div>
  )
  return (
    <dialog
      ref={ref}
      aria-labelledby="export-title"
      onClose={p.onClose}
      onClick={(e) => e.target === e.currentTarget && p.onClose()}
      className="m-auto max-h-[90vh] w-[min(820px,calc(100vw-32px))] overflow-y-auto rounded-lg border border-rule bg-paper-sunk p-0 text-ink shadow-xl backdrop:bg-ink/30"
      data-export-dialog=""
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-rule bg-paper px-5 py-3">
        <div className="min-w-0">
          <h2 id="export-title" className="font-display text-[22px] leading-tight">
            Export
          </h2>
          <p className="truncate text-[12.5px] text-ink-muted">
            {p.name}
            {p.sticker && ` · ${p.sticker}`}
          </p>
        </div>
        <button className="btn h-8 px-3" onClick={p.onClose}>
          Close
        </button>
      </div>

      <section className="border-b border-rule bg-paper px-5 py-4" aria-labelledby="export-size" id="export">
        <h3 id="export-size" className="text-[13px] font-semibold text-ink">
          Size
        </h3>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          {field('width', 'Width')}
          {field('height', 'Height')}
          <UnitSelect size={p.size} onSize={p.onSize} className={select} />
          {!p.isDefault && (
            <button className="text-[12.5px] text-ink-muted underline underline-offset-2 hover:text-ink" onClick={p.onReset}>
              Reset to the traced size
            </button>
          )}
        </div>
        <p className="field-hint mt-2">Used by every download: the SVG’s width and height, the PDF and EPS page, the DXF’s units, and the PNG. Proportions follow the drawing; 96 px to the inch.</p>
      </section>

      <div className="grid gap-3 p-5 sm:grid-cols-2">
        {p.fileError && (
          <p role="alert" className="text-[12.5px] text-accent sm:col-span-2" data-export-error="">
            {p.fileError}
          </p>
        )}
        <h3 className="field-label sm:col-span-2">Vector</h3>
        {card(
          'SVG',
          'For the web, Cricut, Silhouette and most design apps',
          'The drawing as shapes that scale to any size. The file Download gives you.',
          <>
            <button className="btn btn-primary" disabled={p.disabled} onClick={p.onSvg} data-export-svg="">
              Download SVG
            </button>
            <button className="btn" disabled={p.disabled} onClick={p.onCopy}>
              {p.copied ? 'Copied' : 'Copy SVG'}
            </button>
            {p.copyError && (
              <p role="alert" className="basis-full text-[12.5px] text-accent">
                {p.copyError}
              </p>
            )}
          </>,
        )}
        {card(
          'PDF',
          'For print shops and sharing',
          'A vector PDF, one page at the export size.',
          <button className="btn" disabled={p.disabled} onClick={p.onPdf}>
            Download PDF
          </button>,
        )}
        {card(
          'EPS',
          'For print and cutting software',
          'Encapsulated PostScript, for older print and sign-making tools.',
          <button className="btn" disabled={p.disabled} onClick={p.onEps}>
            Download EPS
          </button>,
        )}
        {card(
          'DXF',
          'For CAD, CNC and laser cutting',
          'One layer per color. For pieces that fit edge to edge, trace Logo, Illustration or Outline art with Shapes: Tiled.',
          <>
            <button className="btn" disabled={p.disabled} onClick={() => p.onDxf(curves)}>
              Download DXF
            </button>
            <select
              aria-label="DXF curves"
              className="min-w-0 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]"
              value={curves}
              onChange={(e) => setCurves(e.target.value)}
              title="True arcs stay smooth at any size. Choose straight segments if your cutter or CAD software opens the arcs wrong"
            >
              <option value="arcs">True arcs</option>
              <option value="lines">Straight segments</option>
            </select>
          </>,
        )}
        {card(
          'Laser cut',
          'For laser cutters and engravers',
          'Outlines only, no fills, as hairlines. Cut lines are red and score lines blue, and an edge two shapes share is written once, so the laser never cuts a line twice. With a kerf set on the Laser cut card, each piece is cut whole, grown by half of it.',
          <>
            {(['svg', 'dxf'] as const).map((format) => (
              <button key={format} className="btn" disabled={p.disabled} onClick={() => p.onCut(format, curves)} aria-label={`Download ${format.toUpperCase()} for laser cutting`}>
                Download {format.toUpperCase()}
              </button>
            ))}
            {p.cutOverlaps && <p className="basis-full text-[12.5px] text-ink-muted" data-cut-overlaps="">{CUT_OVERLAPS}</p>}
          </>,
        )}

        <h3 className="field-label mt-2 sm:col-span-2">Image</h3>
        {card(
          'PNG',
          'For anywhere that needs pixels',
          'A picture rendered from the vector, with a transparent background where the drawing has none.',
          <>
            <button
              className="btn"
              disabled={p.disabled || tooBig}
              onClick={() => p.onPng(png.scale, png.dpi)}
              title={tooBig ? 'Too large for browsers to draw: choose a smaller size or resolution' : 'A PNG rendered from the vector'}
            >
              PNG · {px.width} × {px.height}
            </button>
            <PngResolution png={png} className={select} />
            {(tooBig || p.pngError) && (
              <p className="basis-full text-[12.5px] text-accent" role="alert">
                {p.pngError ?? 'That PNG is larger than browsers can draw. Choose a smaller size or resolution.'}
              </p>
            )}
          </>,
          true,
        )}

        <h3 className="field-label mt-2 sm:col-span-2">In pieces</h3>
        {card(
          'ZIP',
          'One SVG per color',
          'Each ink as its own file, for layered vinyl, screen printing and multi-color cuts.',
          <>
            <button className="btn" disabled={p.disabled} onClick={p.onLayers}>
              Download layers
            </button>
            {p.layersError && (
              <p role="alert" className="basis-full text-[12.5px] text-accent">
                {p.layersError}
              </p>
            )}
          </>,
        )}
        {card(
          'ZIP',
          'One SVG per object',
          'Each icon or sticker on the sheet as its own file, cropped to it.',
          <>
            <button className="btn" disabled={p.disabled} onClick={p.onObjects} data-objects-zip="">
              Download objects
            </button>
            {p.objectsError && (
              <p role="alert" className="basis-full text-[12.5px] text-accent">
                {p.objectsError}
              </p>
            )}
          </>,
        )}
        <div className="sm:col-span-2" data-swatches="">
          {card(
            'Swatches',
            'The colors on their own',
            'The colors as drawn, to load into another program.',
            SWATCHES.map(([format, label, title]) => (
              <button key={format} className="btn" disabled={p.disabled || !p.hasSwatches} onClick={() => p.onSwatches(format)} title={title}>
                {label}
              </button>
            )),
          )}
        </div>
      </div>
    </dialog>
  )
}
