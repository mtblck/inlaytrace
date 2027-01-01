/**
 * The strip under the canvas when several images are open (ADR 0019): each
 * image's trace, the one on screen marked, the others traced in the
 * background. Click one to put it on screen; × takes it out of the set,
 * and its tick leaves it out of the Download. A trace that may want a look
 * has a "Check this" mark, and the line at the top of the strip names them. Add images,
 * All images and Download all, which zips the Make card's file for each
 * ticked image, sit at its ends. Loads with the first set.
 */
import { useEffect, useRef } from 'react'
import { rescueFocus, stageRegion } from '../../lib/focus'
import { neighbor } from '../../lib/imageSet'
import { setFiles } from '../../make/setCards'
import type { Workspace } from '../../state/useWorkspace'
import { rowLabel, useSetRows } from './setRows'

/** The names of the images to check, with why, as a line: "2 to check: fox.png (looks like a photo…), sign.jpg (…)". */
function CheckLine({ checks, show }: { checks: { key: string; name: string; why: string }[]; show: (key: string) => void }) {
  if (!checks.length) return null
  return (
    <span className="min-w-0 text-ink" data-set-check="">
      {checks.length} to check:{' '}
      {checks.slice(0, 3).map((c, n) => (
        <span key={c.key}>
          {n > 0 && ', '}
          <button type="button" className="underline hover:text-ink" onClick={() => show(c.key)}>
            {c.name}
          </button>{' '}
          ({c.why})
        </span>
      ))}
      {checks.length > 3 && ` and ${checks.length - 3} more`}. They’re in the download.
    </span>
  )
}

export function SetStrip(w: Workspace) {
  const { imageSet, card } = w
  const { items, current, show, remove, include, failed, downloadAll, making, pickImages, note, setNote, grid, setGrid } = imageSet
  const { rows, checks, photos, waiting, zipped } = useSetRows(w)
  // An image taken out with its own × hands focus to its neighbor's thumbnail once it's gone; the set ending hands it to the drawing.
  const list = useRef<HTMLUListElement>(null)
  const handOn = useRef<{ from: string; to: string } | null>(null)
  useEffect(() => {
    const hand = handOn.current
    // Not before it's out: taking out an image with edits asks first.
    if (!hand || items.some((i) => i.key === hand.from)) return
    handOn.current = null
    rescueFocus(list.current?.querySelector<HTMLElement>(`[data-set-key="${hand.to}"] > button`))
  }, [items])
  useEffect(() => () => rescueFocus(stageRegion()), [])
  const at = items.findIndex((i) => i.key === current)
  /** Said once, not on each image traced: what was left out, or that every image is ready. */
  const tracing = imageSet.tracing
  const none = zipped === 0 && waiting === 0 && items.every((i) => i.out)
  const toCheck = checks.length ? `, ${checks.length} to check` : ''
  const said = making ? `Making ${setFiles(card.id, zipped)}…` : note ?? (none ? 'Every image is left out: tick one to put it in the download.' : !photos && tracing === 0 ? `All ${items.length} images traced${failed ? `, ${failed} couldn’t be` : ''}${toCheck}.` : '')
  return (
    <div className="shrink-0 border-t border-rule bg-paper" data-set-strip="">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-2 text-[12.5px] text-ink-muted">
        <span data-set-status="">
          {at >= 0 ? `${at + 1} of ${items.length}` : `${items.length} images`}
          {!photos && tracing > 0 && `, tracing ${tracing} more`}
          {failed > 0 && `, ${failed} couldn’t be traced`}
        </span>
        <span role="status" className="sr-only">
          {said}
        </span>
        {note && (
          <span className="flex min-w-0 items-center gap-2 text-ink" data-set-note="">
            <span className="truncate" title={note}>
              {note}
            </span>
            <button className="shrink-0 underline hover:text-ink" onClick={() => setNote(null)}>
              Dismiss
            </button>
          </span>
        )}
        <CheckLine checks={checks} show={show} />
        {none && <span className="text-ink">Every image is left out: tick one to put it in the download.</span>}
        <button type="button" className="ml-auto shrink-0 underline hover:text-ink" onClick={() => setGrid(!grid)} data-set-grid-toggle="">
          {grid ? 'Back to this image' : 'All images'}
        </button>
      </div>
      <div className="flex items-center gap-2 overflow-x-auto px-3 pt-1.5 pb-2.5">
        <ul ref={list} aria-label="Images in this set" className="flex gap-2">
          {rows.map((r) => {
            const { key, name, on } = r
            return (
              <li key={key} className="group relative shrink-0" data-set-item={r.state} data-set-key={key} data-set-check-mark={r.check ? '' : undefined} data-set-out={r.ticked ? undefined : ''}>
                <button
                  type="button"
                  aria-current={on ? 'true' : undefined}
                  aria-label={rowLabel(r)}
                  title={r.check ? `Check this: ${r.check}` : (r.message ?? name)}
                  onClick={() => show(key)}
                  className={`flex w-[76px] flex-col items-center gap-1 rounded-md p-1 ${on ? 'border-2 border-ink' : 'border-2 border-transparent hover:border-rule'}`}
                >
                  <span className={`grid size-[60px] place-items-center overflow-hidden rounded-sm bg-white ${r.check ? 'border-2 border-mark' : 'border border-rule-soft'}`}>
                    {r.thumb ? (
                      <img src={r.thumb} alt="" loading="lazy" decoding="async" className={`max-h-full max-w-full object-contain ${r.ticked ? '' : 'opacity-45'}`} draggable={false} />
                    ) : (
                      // On white in both themes, so a fixed dark gray.
                      <span className="text-[11px] text-[#5b6a63]">{r.state === 'failed' ? 'Failed' : 'Tracing…'}</span>
                    )}
                  </span>
                  <span className="w-full truncate text-center text-[12px] text-ink-muted">{name}</span>
                  {r.check && (
                    <span aria-hidden="true" className="absolute top-[46px] left-1/2 -translate-x-1/2 rounded-sm bg-mark px-1.5 text-[11px] leading-[16px] font-medium whitespace-nowrap text-mark-ink">
                      Check
                    </span>
                  )}
                </button>
                <Tick row={r} include={include} className="absolute -top-1 -left-1" />
                <button
                  type="button"
                  aria-label={`Take ${name} out of the set`}
                  title="Take it out of the set"
                  onClick={() => {
                    const to = neighbor(items, key)?.key
                    handOn.current = to ? { from: key, to } : null
                    remove(key)
                  }}
                  className="absolute -top-1 -right-1 grid size-6 place-items-center rounded-full border border-rule bg-paper text-[13px] leading-none text-ink-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100"
                >
                  ×
                </button>
              </li>
            )
          })}
        </ul>
        <button type="button" className="grid h-[76px] w-[76px] shrink-0 place-items-center rounded-md border border-dashed border-ink-faint text-center text-[12px] text-ink-muted hover:text-ink" onClick={pickImages}>
          Add images
        </button>
        <button type="button" className="btn btn-primary ml-auto shrink-0" disabled={waiting > 0 || zipped === 0}
          // Not disabled while the zip is made, so focus stays on it: a second press does nothing.
          aria-disabled={making || undefined}
          onClick={() => void downloadAll()} data-set-download="">
          {making ? `Making ${setFiles(card.id, zipped)}…` : waiting > 0 ? `Tracing ${waiting} more…` : `Download ${setFiles(card.id, zipped)} (.zip)`}
        </button>
      </div>
    </div>
  )
}

/** An image's tick: unticked, it stays in the set but out of the Download. */
export function Tick({ row, include, className = '' }: { row: { key: string; name: string; ticked: boolean }; include: (key: string, on: boolean) => void; className?: string }) {
  return (
    <label className={`grid size-6 cursor-pointer place-items-center rounded-full border border-rule bg-paper ${className}`} title={row.ticked ? 'In the download: untick to leave it out' : 'Left out of the download: tick to put it back'}>
      <input type="checkbox" className="size-3.5 accent-[var(--c-accent)]" checked={row.ticked} onChange={(e) => include(row.key, e.target.checked)} aria-label={`Include ${row.name} in the download`} data-set-tick="" />
    </label>
  )
}
