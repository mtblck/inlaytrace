/**
 * The studio shell's pieces on a wide screen: the header's dropdowns (the
 * image, the mode, the view), Download with its Export dialog, the static
 * icon rail at the right whose panel opens over the canvas, and the color
 * swatch at the foot of the tool box. A phone keeps its dock and panel
 * (components/Dock.tsx).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { CUT_OVERLAPS } from '../lib/cutFile'
import { usePersisted } from '../lib/persisted'
import type { SwatchFormat } from '../lib/swatches'
import { convert, pngPixels, UNITS, type ExportSize, type Unit } from '../lib/vectorExport'

const CHEVRON = (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink-faint">
    <path d="M3.5 6l4.5 4.5L12.5 6" />
  </svg>
)

/** Close on Escape (before anything else hears it) and put focus back on the button. */
function useEscape(open: boolean, close: () => void, button: { current: HTMLElement | null }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
      button.current?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])
}

/** Arrow keys, Home and End move between a menu's items. */
function menuKeys(e: ReactKeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (step === undefined && e.key !== 'Home' && e.key !== 'End') return
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')]
  if (!items.length) return
  e.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + step! + items.length) % items.length].focus({ preventScroll: true })
}

export type PickItem<T extends string> = { id: T; label: string; hint?: string; mark?: ReactNode }

/**
 * A dropdown that picks one of a few: the mode, the view. The button shows
 * what it sets and the choice in force; the list says what each one is for.
 */
export function PickMenu<T extends string>(p: { name: string; value: T; items: PickItem<T>[]; onPick: (id: T) => void; mark?: ReactNode; data?: string }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEscape(open, () => setOpen(false), button)
  useEffect(() => {
    if (open) (list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>('[role="menuitemradio"]'))?.focus({ preventScroll: true })
  }, [open])
  const current = p.items.find((i) => i.id === p.value)
  return (
    <div className="relative shrink-0" data-pick={p.name} data-value={p.value} data-items={p.data}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${p.name}: ${current?.label ?? ''}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 items-center gap-2 rounded-md border border-rule bg-paper px-2.5 text-[13px] hover:bg-paper-sunk"
      >
        <span className="text-ink-muted">{p.name}</span>
        <span className="font-medium text-ink">{current?.label}</span>
        {p.mark}
        {CHEVRON}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setOpen(false)} />
          <div ref={list} role="menu" aria-label={p.name} onKeyDown={menuKeys} className="absolute top-10 left-0 z-50 w-max max-w-[320px] min-w-full overflow-hidden rounded-lg border border-rule bg-paper py-1 shadow-lg">
            {p.items.map((it) => (
              <button
                key={it.id}
                type="button"
                role="menuitemradio"
                aria-checked={p.value === it.id}
                aria-label={it.label}
                title={it.hint}
                onClick={() => {
                  setOpen(false)
                  button.current?.focus()
                  p.onPick(it.id)
                }}
                className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-paper-sunk"
              >
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={`mt-0.5 shrink-0 text-accent ${p.value === it.id ? '' : 'invisible'}`}>
                  <path d="M3 8.5l3.5 3.5L13 4.5" />
                </svg>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-ink">
                    {it.label}
                    {it.mark}
                  </span>
                  {it.hint && <span className="block text-[12.5px] text-ink-muted">{it.hint}</span>}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** The image's name in the header; its popover holds what the panel's top used to: rename, replace, start over. */
export function FileMenu({ name, children }: { name: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEscape(open, () => setOpen(false), button)
  return (
    <div className="relative min-w-0" data-file-menu="">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Image: ${name}`}
        title="Rename, replace or start over"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 max-w-[200px] items-center gap-2 rounded-md px-2 text-[13.5px] font-medium hover:bg-paper-sunk xl:max-w-[260px]"
      >
        <span className="truncate">{name}</span>
        {CHEVRON}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setOpen(false)} />
          <div id={id} role="group" aria-label="Image" className="absolute top-10 left-0 z-50 w-[300px] rounded-lg border border-rule bg-paper shadow-lg"
            // Replace and Start over act elsewhere (a file picker, a question in the panel), so the menu steps aside; renaming keeps it open.
            onClick={(e) => (e.target as HTMLElement).closest('.btn') && setOpen(false)}
          >
            {children}
          </div>
        </>
      )}
    </div>
  )
}

export type RulerUnit = 'px' | 'in' | 'mm'
const RULER_UNITS: [RulerUnit, string, string][] = [
  ['px', 'Pixels', 'The drawing’s own pixels'],
  ['in', 'Inches', 'Inches at the export size'],
  ['mm', 'Millimeters', 'Millimeters at the export size'],
]

/** Rulers and guides, beside the View dropdown: show or hide each, clear the guides, and the units the rulers read in. */
export function RulerMenu(p: {
  on: boolean
  guidesShown: boolean
  guides: number
  unit: RulerUnit
  keys: string
  onRulers: (on: boolean) => void
  onGuidesShown: (shown: boolean) => void
  onClear: () => void
  onUnit: (u: RulerUnit) => void
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEscape(open, () => setOpen(false), button)
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus({ preventScroll: true })
  }, [open])
  const item = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13.5px] text-ink hover:bg-paper-sunk disabled:cursor-not-allowed disabled:text-ink-faint disabled:hover:bg-transparent'
  const tick = (on: boolean) => (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-accent ${on ? '' : 'invisible'}`}>
      <path d="M3 8.5l3.5 3.5L13 4.5" />
    </svg>
  )
  return (
    <div className="relative shrink-0" data-ruler-menu="" data-rulers-on={p.on ? '' : undefined} data-unit={p.unit}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Rulers and guides"
        title="Rulers and guides"
        onClick={() => setOpen((v) => !v)}
        className={`flex h-9 items-center gap-1.5 rounded-md border border-rule px-2.5 hover:bg-paper-sunk ${p.on ? 'bg-accent-dim text-accent' : 'bg-paper text-ink-muted'}`}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 2.5h13v4h-9v9h-4z" />
          <path d="M5.5 2.5v2M8.5 2.5v2M11.5 2.5v2M2.5 9.5h2M2.5 12.5h2" />
        </svg>
        {CHEVRON}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setOpen(false)} />
          <div ref={list} role="menu" aria-label="Rulers and guides" onKeyDown={menuKeys} className="absolute top-10 left-0 z-50 w-60 overflow-hidden rounded-lg border border-rule bg-paper py-1 shadow-lg">
            <button type="button" role="menuitemcheckbox" aria-checked={p.on} aria-keyshortcuts="Shift+R" className={item} onClick={() => p.onRulers(!p.on)}>
              {tick(p.on)}
              <span className="flex-1">Show rulers</span>
              <span aria-hidden="true" className="font-mono text-[12px] text-ink-faint">
                {p.keys}
              </span>
            </button>
            <button type="button" role="menuitemcheckbox" aria-checked={p.guidesShown} className={item} disabled={!p.on} title={p.on ? undefined : 'Guides show with the rulers'} onClick={() => p.onGuidesShown(!p.guidesShown)}>
              {tick(p.guidesShown)}
              <span className="flex-1">Show guides</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={item}
              disabled={p.guides === 0}
              onClick={() => {
                p.onClear()
                setOpen(false)
                button.current?.focus()
              }}
            >
              {tick(false)}
              <span className="flex-1">Clear guides</span>
              <span aria-hidden="true" className="font-mono text-[12px] text-ink-faint">
                {p.guides || ''}
              </span>
            </button>
            <div className="mt-1 border-t border-rule px-3 pt-2.5 pb-2">
              <span className="field-label" id="ruler-units">
                Units
              </span>
              <div role="group" aria-labelledby="ruler-units" className="mt-1.5 flex gap-px overflow-hidden rounded-md border border-rule bg-rule">
                {RULER_UNITS.map(([u, label, title]) => (
                  <button
                    key={u}
                    type="button"
                    role="menuitemradio"
                    aria-checked={p.unit === u}
                    aria-label={label}
                    title={title}
                    onClick={() => p.onUnit(u)}
                    className={`h-8 flex-1 text-[13px] ${p.unit === u ? 'bg-mark font-medium text-mark-ink' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** Download, and beside it the arrow that opens every other way out. */
export function DownloadSplit(p: { label: string; disabled: boolean; onDownload: () => void; onOptions: () => void; data?: Record<string, string> }) {
  return (
    <div className="ml-1 flex shrink-0 items-stretch gap-px" role="group" aria-label="Download">
      <button className="btn btn-primary h-9 rounded-r-none px-3.5" disabled={p.disabled} onClick={p.onDownload} {...p.data}>
        {p.label}
      </button>
      <button className="btn btn-primary h-9 w-9 rounded-l-none px-0" aria-haspopup="dialog" aria-label="Export options" title="Size and every format" onClick={p.onOptions} data-export-open="">
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="m-auto">
          <path d="M3.5 6l4.5 4.5L12.5 6" />
        </svg>
      </button>
    </div>
  )
}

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
  onPng: (scale: number, dpi: number) => void
  maxPixels: number
  pngError: string | null
  onPdf: () => void
  onEps: () => void
  /** Curves as true arcs, or as short straight pieces for software that reads no arcs. */
  onDxf: (curves: 'arcs' | 'lines') => void
  /** The laser cut file: outlines only, each shared edge once, as an SVG or a DXF (its curves as the DXF's). */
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

const SWATCHES: [SwatchFormat, string, string][] = [
  ['ase', '.ase', 'Adobe Swatch Exchange, for Illustrator, Photoshop and InDesign'],
  ['gpl', '.gpl', 'GIMP palette, for GIMP, Inkscape and Krita'],
  ['css', 'CSS', 'CSS custom properties'],
]
const round = (n: number) => Math.round(n * 100) / 100

/**
 * Every way out, in one dialog: the size all of them share, then each format
 * as a card that says what it is for. Opened from the arrow beside Download.
 */
export function ExportDialog(p: ExportProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const [dxf, setDxf] = usePersisted<{ curves: 'arcs' | 'lines' }>('inlay:dxf', { curves: 'arcs' })
  const curves = dxf.curves === 'lines' ? 'lines' : 'arcs'
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (p.open && !d.open) d.showModal()
    else if (!p.open && d.open) d.close()
  }, [p.open])
  const [scale, setScale] = useState(2)
  const [dpi, setDpi] = useState(300)
  const [draft, setDraft] = useState<{ k: 'width' | 'height'; v: string } | null>(null)
  const physical = p.size.unit !== 'px'
  const px = pngPixels(p.size, scale, dpi)
  const tooBig = px.width * px.height > p.maxPixels
  const setSide = (k: 'width' | 'height', raw: string) => {
    setDraft({ k, v: raw })
    const v = Number(raw)
    if (!Number.isFinite(v) || v <= 0) return
    p.onSize(k === 'width' ? { ...p.size, width: v, height: v / p.aspect } : { ...p.size, height: v, width: v * p.aspect })
  }
  const field = (k: 'width' | 'height', label: string) => (
    <label className="flex min-w-0 items-center gap-2">
      <span className="field-label shrink-0">{label}</span>
      <input
        type="number"
        step="any"
        min={0}
        aria-label={`Export ${k}`}
        className="h-9 w-28 min-w-0 rounded-md border border-rule bg-paper px-2 font-mono text-[13px]"
        value={draft?.k === k ? draft.v : String(round(p.size[k]))}
        onChange={(e) => setSide(k, e.target.value)}
        onBlur={() => setDraft(null)}
      />
    </label>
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
          <select
            aria-label="Export unit"
            className={select}
            value={p.size.unit}
            onChange={(e) => {
              const unit = e.target.value as Unit
              p.onSize({ unit, width: convert(p.size.width, p.size.unit, unit), height: convert(p.size.height, p.size.unit, unit) })
            }}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          {!p.isDefault && (
            <button className="text-[12.5px] text-ink-muted underline underline-offset-2 hover:text-ink" onClick={p.onReset}>
              Reset to the traced size
            </button>
          )}
        </div>
        <p className="field-hint mt-2">Used by every download: the SVG’s width and height, the PDF and EPS page, the DXF’s units, and the PNG. Proportions follow the drawing; 96 px to the inch.</p>
      </section>

      <div className="grid gap-3 p-5 sm:grid-cols-2">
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
              onChange={(e) => setDxf({ curves: e.target.value === 'lines' ? 'lines' : 'arcs' })}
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
          'Outlines only, no fills, as hairlines. Cut lines are red and score lines blue, and an edge two shapes share is written once, so the laser never cuts a line twice.',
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
              onClick={() => p.onPng(scale, dpi)}
              title={tooBig ? 'Too large for browsers to draw: choose a smaller size or resolution' : 'A PNG rendered from the vector'}
            >
              PNG · {px.width} × {px.height}
            </button>
            {physical ? (
              <select aria-label="PNG resolution" className={select} value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
                {[72, 150, 300, 600].map((d) => (
                  <option key={d} value={d}>
                    {d} dpi
                  </option>
                ))}
              </select>
            ) : (
              <select aria-label="PNG scale" className={select} value={scale} onChange={(e) => setScale(Number(e.target.value))}>
                {[1, 2, 3, 4].map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            )}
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
          <button className="btn" disabled={p.disabled} onClick={p.onLayers}>
            Download layers
          </button>,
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

const railIcon = (d: string) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
    <path d={d} />
  </svg>
)
/** The panel rows' icons, by row id (components/Rows.tsx). */
export const PANEL_ICON: Record<string, ReactNode> = {
  type: railIcon('M2.5 2.5h5.5v5.5H2.5zM13 8a2.75 2.75 0 100-5.5A2.75 2.75 0 0013 8zM5.25 10.5l3 5h-6zM10.5 10.5h5v5h-5z'),
  prepare: railIcon('M3 15L11.5 6.5M10 5l3 3M13.5 1.5v3M15 3h-3M5 2.5v2M6 3.5H4M15 10.5v2M16 11.5h-2'),
  adjust: railIcon('M2.5 5h6M12.5 5h3M2.5 13h3M9.5 13h6M10.5 3v4M7.5 11v4'),
  tool: railIcon('M5 3.5l10 6-4.5 1.2L8.2 15z'),
  rotate: railIcon('M14.5 9a5.5 5.5 0 11-1.8-4.1M14.5 2.5v3h-3'),
  levels: railIcon('M2.5 15.5h13M4 15.5V11M7.5 15.5V5M11 15.5V8M14.5 15.5V2.5'),
  cleaned: railIcon('M2.5 3.5h13v11h-13zM2.5 12l3.5-3.5 3 3 2.5-2.5 4 4M12 6.75a.75.75 0 100-.01'),
  shapes: railIcon('M9 2l7 3.75-7 3.75-7-3.75zM2 9.25L9 13l7-3.75M2 12.75l7 3.75 7-3.75'),
  colors: railIcon('M9 2.5a6.5 6.5 0 000 13c1 0 1.5-.6 1.5-1.4 0-.9-.8-1.2-.8-2 0-.7.6-1.1 1.4-1.1h1.6a2.8 2.8 0 002.8-2.8C15.5 5 12.6 2.5 9 2.5zM5.5 9h.01M7 6h.01M10.5 5.5h.01'),
  sticker: railIcon('M3 3h12v7.5L10.5 15H3zM15 10.5h-4.5V15'),
  style: railIcon('M9 2.5c2.5 3 4.5 5.3 4.5 7.8a4.5 4.5 0 01-9 0C4.5 7.8 6.5 5.5 9 2.5z'),
}

export type PanelItem = { id: string; label: string; icon?: ReactNode }

/**
 * The static rail at the right edge: one icon per row of the mode's panel.
 * An icon opens the panel on that row, over the canvas, so the canvas never
 * moves or narrows; the open row's icon closes the panel again.
 */
export function PanelRail(p: { items: PanelItem[]; open: string | null; shown: boolean; onPick: (id: string) => void; onToggle: () => void; panelId: string }) {
  return (
    <nav aria-label="Panels" className="z-30 hidden h-full w-12 shrink-0 flex-col items-center gap-1 border-l border-rule bg-paper py-2 lg:flex" data-panel-rail="">
      {p.items.map((it) => {
        const on = p.shown && p.open === it.id
        return (
          <button
            key={it.id}
            type="button"
            aria-label={it.label}
            aria-expanded={on}
            aria-controls={p.panelId}
            title={it.label}
            onClick={() => p.onPick(it.id)}
            className={`grid size-9 place-items-center rounded-md ${on ? 'bg-accent-dim text-accent' : 'text-ink-muted hover:bg-paper-sunk hover:text-ink'}`}
            data-panel-icon={it.id}
          >
            {it.icon ?? PANEL_ICON[it.id]}
          </button>
        )
      })}
      <span className="grow" />
      <button
        type="button"
        aria-label={p.shown ? 'Hide the panel' : 'Show the panel'}
        aria-expanded={p.shown}
        aria-controls={p.panelId}
        title={p.shown ? 'Hide the panel' : 'Show the panel'}
        onClick={p.onToggle}
        className="grid size-9 place-items-center rounded-md text-ink-faint hover:bg-paper-sunk hover:text-ink"
        data-panel-toggle=""
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={p.shown ? 'rotate-180' : ''}>
          <path d="M8 4L4 8l4 4M12 4L8 8l4 4" />
        </svg>
      </button>
    </nav>
  )
}

/**
 * The color in hand, at the foot of the tool box: the selected shape's fill,
 * or with nothing selected the color new shapes are drawn in. Click it to
 * change that color.
 */
export function FillSwatch(p: { color: string | null; label: string; name: string; hint: string; slim: boolean; onColor: (hex: string) => void; onDone?: () => void }) {
  return (
    <label
      className={`relative flex h-9 cursor-pointer items-center rounded-md text-ink-muted hover:bg-paper-sunk hover:text-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${p.slim ? 'w-9 justify-center' : 'w-full gap-2.5 px-2.5'}`}
      title={p.hint}
      data-fill-swatch={p.color ?? 'mixed'}
    >
      <span
        aria-hidden="true"
        className="size-[18px] shrink-0 rounded-[4px] border border-ink/40"
        // Mixed: a split of two tones, so it reads as more than one color.
        style={{ background: p.color ?? 'linear-gradient(135deg, var(--c-ink-faint) 0 50%, var(--c-paper-sunk) 50% 100%)' }}
      />
      {!p.slim && <span className="flex-1 translate-y-[1.5px] truncate text-left text-[13px] font-medium">{p.name}</span>}
      {!p.slim && <span aria-hidden="true" className="translate-y-px font-mono text-[12px] text-ink-faint">{p.color ? p.color.replace('#', '').toUpperCase() : 'Mixed'}</span>}
      <input type="color" aria-label={p.label} className="absolute inset-0 size-full cursor-pointer opacity-0" value={p.color ?? '#000000'} onChange={(e) => p.onColor(e.target.value)} onBlur={p.onDone} />
    </label>
  )
}
