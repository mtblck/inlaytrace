/**
 * All images (ADR 0019): every image of a set large, in place of the canvas,
 * the ones marked "Check this" first, each with its tick and why it's marked.
 * Click one to put it on screen; Escape or Back to this image returns to the
 * canvas. A phone shows it over the whole screen, with what its small strip
 * has no room for: taking an image out, Add images and Download all.
 * Loads with the strip.
 */
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { rescueFocus, stageRegion, useRowFocusRescue } from '../../lib/focus'
import type { Workspace } from '../../state/useWorkspace'
import { rowLabel, setSaid, useSetRows } from './setRows'
import { DownloadAll, Tick } from './SetStrip'
import { Prompts } from './Prompts'

export function SetGrid(w: Workspace) {
  const { show, include, setGrid, items, remove, pickImages } = w.imageSet
  const set = useSetRows(w)
  const { rows, checks, zipped, waiting } = set
  const phone = !w.wide
  const list = useRef<HTMLUListElement>(null)
  // A phone's × takes an image out: the next one's × takes focus.
  const rowFocus = useRowFocusRescue(list, '[data-set-remove]', items)
  // Marked first, then the set's order, as it was when this opened: a mark that arrives later doesn't move a tile under the pointer.
  const order = useRef<string[] | null>(null)
  order.current ??= [...rows].sort((a, b) => Number(!!b.check) - Number(!!a.check)).map((r) => r.key)
  const at = (key: string) => (order.current!.includes(key) ? order.current!.indexOf(key) : Infinity)
  const shown = [...rows].sort((a, b) => at(a.key) - at(b.key))
  const region = useRef<HTMLDivElement>(null)
  useEffect(() => {
    region.current?.focus({ preventScroll: true })
    // A phone's is a modal over the whole page: the rest can't be reached while it's open.
    const app = phone ? document.getElementById('root') : null
    if (app) app.inert = true
    return () => {
      if (app) app.inert = false
      // Closed with focus inside it: a phone's All button takes it back, else the drawing.
      rescueFocus((phone && document.querySelector<HTMLElement>('[data-set-grid-toggle]')) || stageRegion())
    }
  }, [phone])
  const left = rows.filter((r) => !r.ticked).length
  const traced = waiting ? `${waiting} still tracing` : `${zipped} in the download`
  const none = !waiting && !zipped && left === items.length
  const view = (
    <div
      ref={region}
      tabIndex={-1}
      role={phone ? 'dialog' : 'region'}
      aria-label="All images in this set"
      aria-modal={phone || undefined}
      className={`flex min-h-0 flex-col bg-paper-sunk outline-none ${phone ? 'fixed inset-0 z-50' : 'flex-1'}`}
      data-set-grid=""
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-3 text-[13px] text-ink-muted">
        <h2 className="text-[15px] font-semibold text-ink">All {items.length} images</h2>
        <span className={phone ? 'order-last w-full' : ''}>
          {traced}
          {left ? `, ${left} left out` : ''}
          {checks.length ? `, ${checks.length} to check` : ''}. {none ? 'Every image is left out: tick one to put it in the download.' : `${phone ? 'Tap' : 'Click'} one to open it.`}
        </span>
        {phone && (
          <button type="button" className="btn ml-auto" onClick={() => setGrid(false)} data-set-grid-close="">
            Done
          </button>
        )}
      </div>
      <ul ref={list} {...rowFocus} className={`grid min-h-0 flex-1 content-start overflow-y-auto ${phone ? 'grid-cols-2 gap-2.5 p-3' : 'grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 p-4'}`}>
        {shown.map((r) => (
          <li key={r.key} className="relative" data-set-tile={r.key} data-set-check-mark={r.check ? '' : undefined}>
            <button
              type="button"
              aria-current={r.on ? 'true' : undefined}
              aria-label={rowLabel(r)}
              onClick={() => show(r.key)}
              className={`flex w-full flex-col items-center gap-2 rounded-lg bg-paper p-3 text-left hover:border-ink ${r.on ? 'border-2 border-ink' : r.check ? 'border-2 border-mark' : 'border border-rule'}`}
            >
              <span className={`grid aspect-square w-full place-items-center overflow-hidden rounded bg-white ${r.on && r.check ? 'outline-2 outline-mark' : ''}`}>
                {r.thumb ? (
                  <img src={r.thumb} alt="" loading="lazy" decoding="async" className={`max-h-full max-w-full object-contain ${r.ticked ? '' : 'opacity-45'}`} draggable={false} />
                ) : (
                  // On white in both themes, so a fixed dark gray.
                  <span className="text-[12px] text-[#5b6a63]">{r.state === 'failed' ? 'Couldn’t be traced' : 'Tracing…'}</span>
                )}
              </span>
              <span className="w-full truncate text-center text-[13px] font-medium text-ink">{r.name}</span>
              <span className={`w-full text-center text-[12px] leading-snug ${r.check ? 'text-ink' : 'text-ink-muted'}`}>
                {[r.on && 'On screen', !r.ticked && 'Left out', r.check ? `Check this: ${r.check}` : r.on || !r.ticked ? null : r.state === 'done' ? 'Ready' : r.state === 'failed' ? (r.message ?? 'Couldn’t be traced') : 'Tracing…'].filter(Boolean).join(' · ')}
              </span>
            </button>
            <Tick row={r} include={include} className="absolute top-2 left-2" />
            {phone && (
              <button type="button" aria-label={`Take ${r.name} out of the set`} onClick={() => remove(r.key)} className="absolute top-1 right-1 grid size-9 place-items-center rounded-full text-[17px] leading-none text-ink-muted" data-set-remove="">
                <span className="grid size-6 place-items-center rounded-full border border-rule bg-paper" aria-hidden="true">
                  ×
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {/* The strip's own status is under the inert page while this is open. */}
      {phone && (
        <span role="status" className="sr-only">
          {setSaid(w, set).said}
        </span>
      )}
      {phone && <Prompts {...w} />}
      {phone && (
        <div className="flex gap-2 border-t border-rule bg-paper px-3 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
          <button type="button" className="btn shrink-0" onClick={pickImages}>
            Add images
          </button>
          <DownloadAll w={w} set={set} className="flex-1 justify-center" />
        </div>
      )}
    </div>
  )
  // A phone's goes on the page itself, outside the app it makes inert.
  return phone ? createPortal(view, document.body) : view
}
