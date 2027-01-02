/**
 * The studio shell's pieces on a wide screen: the image's menu in the header,
 * the rulers' menu over the canvas, Download with its Export dialog, and the
 * color swatch at the foot of the tool box. A phone keeps its dock and panel
 * (components/Dock.tsx).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { MOD } from '../lib/keys'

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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listens while open; button is a ref, close only closes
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
            // Replace and Start over act elsewhere (a file picker, a popup), so the menu steps aside; renaming keeps it open.
            onClick={(e) => {
              if (!(e.target as HTMLElement).closest('.btn')) return
              setOpen(false)
              // Where focus comes back to when the picker or the popup closes: the clicked button goes with the menu.
              button.current?.focus()
            }}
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

/** Rulers and guides, at the canvas's top right: show or hide each, clear the guides, and the units the rulers read in. */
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
        className={`flex h-9 items-center gap-1.5 rounded-md border border-rule bg-paper px-2.5 shadow-sm hover:bg-paper-sunk ${p.on ? 'text-accent' : 'text-ink-muted'}`}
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
          <div ref={list} role="menu" aria-label="Rulers and guides" onKeyDown={menuKeys} className="absolute top-10 right-0 z-50 w-60 overflow-hidden rounded-lg border border-rule bg-paper py-1 shadow-lg">
            <button type="button" role="menuitemcheckbox" aria-checked={p.on} aria-keyshortcuts="Shift+R" className={item} onClick={() => p.onRulers(!p.on)}>
              {tick(p.on)}
              <span className="flex-1">Show rulers</span>
              <span aria-hidden="true" className="font-mono text-[12px] text-ink-faint">
                {p.keys}
              </span>
            </button>
            <button type="button" role="menuitemcheckbox" aria-checked={p.guidesShown} aria-keyshortcuts="Meta+; Control+;" className={item} disabled={!p.on} title={p.on ? undefined : 'Guides show with the rulers'} onClick={() => p.onGuidesShown(!p.guidesShown)}>
              {tick(p.guidesShown)}
              <span className="flex-1">Show guides</span>
              <span aria-hidden="true" className="font-mono text-[12px] text-ink-faint">
                {MOD} ;
              </span>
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
