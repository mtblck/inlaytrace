/**
 * All images (ADR 0019): every image of a set large, in place of the canvas,
 * the ones marked "Check this" first, each with its tick and why it's marked.
 * Click one to put it on screen; Escape or Back to this image returns to the
 * canvas. Loads with the strip.
 */
import { useEffect, useRef } from 'react'
import { rescueFocus, stageRegion } from '../../lib/focus'
import type { Workspace } from '../../state/useWorkspace'
import { rowLabel, useSetRows } from './setRows'
import { Tick } from './SetStrip'

export function SetGrid(w: Workspace) {
  const { show, include, setGrid, items } = w.imageSet
  const { rows, checks, zipped, waiting } = useSetRows(w)
  // Marked first, then the set's order, as it was when this opened: a mark that arrives later doesn't move a tile under the pointer.
  const order = useRef<string[] | null>(null)
  order.current ??= [...rows].sort((a, b) => Number(!!b.check) - Number(!!a.check)).map((r) => r.key)
  const at = (key: string) => (order.current!.includes(key) ? order.current!.indexOf(key) : Infinity)
  const shown = [...rows].sort((a, b) => at(a.key) - at(b.key))
  const region = useRef<HTMLDivElement>(null)
  useEffect(() => {
    region.current?.focus({ preventScroll: true })
    // Closed with focus inside it: the drawing takes it back.
    return () => rescueFocus(stageRegion())
  }, [])
  const left = rows.filter((r) => !r.ticked).length
  const traced = waiting ? `${waiting} still tracing` : `${zipped} in the download`
  return (
    <div
      ref={region}
      tabIndex={-1}
      role="region"
      aria-label="All images in this set"
      className="flex min-h-0 flex-1 flex-col bg-paper-sunk outline-none"
      data-set-grid=""
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        setGrid(false)
      }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-3 text-[13px] text-ink-muted">
        <h2 className="text-[15px] font-semibold text-ink">All {items.length} images</h2>
        <span>
          {traced}
          {left ? `, ${left} left out` : ''}
          {checks.length ? `, ${checks.length} to check` : ''}. Click one to open it.
        </span>
      </div>
      <ul className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(180px,1fr))] content-start gap-3 overflow-y-auto p-4">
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
          </li>
        ))}
      </ul>
    </div>
  )
}
