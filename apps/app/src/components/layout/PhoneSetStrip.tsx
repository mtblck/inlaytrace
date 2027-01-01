/**
 * A set's strip on a phone (ADR 0019): one row of small pictures under the
 * canvas, the one on screen outlined and the ones to check marked, so the
 * canvas keeps its share of the screen. Tap one to put it on screen. The
 * ticks, taking images out, Add images and Download all are in All images,
 * which a phone shows over the whole screen (SetGrid.tsx).
 */
import { useEffect, useRef } from 'react'
import { rescueFocus, stageRegion } from '../../lib/focus'
import type { Workspace } from '../../state/useWorkspace'
import { rowLabel, setSaid, useSetRows } from './setRows'

export function PhoneSetStrip(w: Workspace) {
  const { items, show, note, setNote, setGrid, failed } = w.imageSet
  const set = useSetRows(w)
  const { rows, checks } = set
  const { at, said, none } = setSaid(w, set)
  /** What wants a look, in a line: the names are in All images. */
  const line = none ? 'Every image is left out: tick one in All to put it in the download.' : [failed > 0 && `${failed} couldn’t be traced`, checks.length > 0 && `${checks.length} to check (marked with a dot)`].filter(Boolean).join(', ')
  useEffect(() => () => rescueFocus(stageRegion()), [])
  // The picture on screen stays in view in a long set.
  const list = useRef<HTMLUListElement>(null)
  const { current } = w.imageSet
  useEffect(() => {
    // The row alone scrolls: scrollIntoView would move the page too.
    const ul = list.current
    const on = ul?.querySelector<HTMLElement>('[aria-current]')?.parentElement
    if (!ul || !on) return
    if (on.offsetLeft < ul.scrollLeft) ul.scrollLeft = on.offsetLeft
    else if (on.offsetLeft + on.offsetWidth > ul.scrollLeft + ul.clientWidth) ul.scrollLeft = on.offsetLeft + on.offsetWidth - ul.clientWidth
  }, [current])
  return (
    <div className="shrink-0 border-t border-rule bg-paper" data-set-strip="" data-set-phone="">
      <span role="status" className="sr-only">
        {said}
      </span>
      {note && (
        <div className="flex items-start gap-2 px-3 pt-1.5 text-[12.5px] text-ink" data-set-note="">
          <span className="min-w-0 flex-1">{note}</span>
          <button type="button" className="shrink-0 underline" onClick={() => setNote(null)}>
            Dismiss
          </button>
        </div>
      )}
      {line && !note && (
        <p className="px-3 pt-1.5 text-[12.5px] text-ink" data-set-line="">
          {line}
        </p>
      )}
      <div className="flex items-center gap-2 px-3 py-1.5">
        <ul ref={list} aria-label="Images in this set" className="relative flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1">
          {rows.map((r) => (
            <li key={r.key} className="shrink-0" data-set-item={r.state} data-set-key={r.key} data-set-check-mark={r.check ? '' : undefined} data-set-out={r.ticked ? undefined : ''}>
              <button
                type="button"
                aria-current={r.on ? 'true' : undefined}
                aria-label={rowLabel(r)}
                onClick={() => show(r.key)}
                className={`relative grid size-11 place-items-center rounded-md bg-white ${r.on ? 'border-2 border-ink' : r.check ? 'border-2 border-mark' : 'border border-rule'}`}
              >
                {r.thumb ? (
                  <img src={r.thumb} alt="" decoding="async" className={`max-h-full max-w-full rounded-[5px] object-contain ${r.ticked ? '' : 'opacity-45'}`} draggable={false} />
                ) : (
                  // On white in both themes, so a fixed dark gray.
                  <span aria-hidden="true" className={`text-[15px] text-[#5b6a63] ${r.ticked ? '' : 'opacity-45'}`}>
                    {r.state === 'failed' ? '!' : '…'}
                  </span>
                )}
                {r.check && <span aria-hidden="true" className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-mark-ink bg-mark" />}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn shrink-0" onClick={() => setGrid(true)} aria-label={`All ${items.length} images${checks.length ? `, ${checks.length} to check` : ''}`} data-set-grid-toggle="">
          <span aria-hidden="true">{at >= 0 ? `${at + 1} of ${items.length}` : items.length}</span>
          <span>All</span>
        </button>
      </div>
    </div>
  )
}
