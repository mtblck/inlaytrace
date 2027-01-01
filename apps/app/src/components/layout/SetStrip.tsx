/**
 * The strip under the canvas when several images are open (ADR 0019): each
 * image's trace, the one on screen marked, the others traced in the
 * background. Click one to put it on screen; × takes it out of the set.
 * Add images and Download all, which zips the Make card's file for each
 * image, sit at its end. Loads with the first set.
 */
import { useEffect, useMemo, useRef } from 'react'
import { rescueFocus, stageRegion } from '../../lib/focus'
import { neighbor } from '../../lib/imageSet'
import { fromPhoto } from '../../make/cards'
import { setFiles } from '../../make/setCards'
import type { Workspace } from '../../state/useWorkspace'

export function SetStrip(w: Workspace) {
  const { imageSet, svg, card } = w
  const { items, current, show, remove, failed, downloadAll, making, pickImages, note, setNote } = imageSet
  // Engrave and Plotter shading work from each image itself: none waits for a trace.
  const photos = fromPhoto(card.id)
  const waiting = photos ? 0 : imageSet.waiting
  const zipped = photos ? items.length : imageSet.zipped
  // The image on screen shows its trace as it is now, edits and all.
  const live = useMemo(() => (svg ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : null), [svg])
  useEffect(() => () => void (live && URL.revokeObjectURL(live)), [live])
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
  const said = making ? `Making ${setFiles(card.id, zipped)}…` : note ?? (!photos && waiting === 0 ? `All ${items.length} images traced${failed ? `, ${failed} couldn’t be` : ''}.` : '')
  return (
    <div className="shrink-0 border-t border-rule bg-paper" data-set-strip="">
      <div className="flex items-center gap-3 px-3 pt-2 text-[12.5px] text-ink-muted">
        <span data-set-status="">
          {at >= 0 ? `${at + 1} of ${items.length}` : `${items.length} images`}
          {waiting > 0 && `, tracing ${waiting} more`}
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
      </div>
      <div className="flex items-center gap-2 overflow-x-auto px-3 pt-1.5 pb-2.5">
        <ul ref={list} aria-label="Images in this set" className="flex gap-2">
          {items.map((it) => {
            const on = it.key === current
            const thumb = on ? live : it.thumb
            const state = on ? 'on screen' : it.state === 'done' ? null : it.state === 'failed' ? `couldn’t be traced${it.message ? `: ${it.message}` : ''}` : 'tracing'
            const name = it.title ?? it.file.name
            return (
              <li key={it.key} className="group relative shrink-0" data-set-item={on ? 'current' : it.state} data-set-key={it.key}>
                <button
                  type="button"
                  aria-current={on ? 'true' : undefined}
                  aria-label={state ? `${name}, ${state}` : name}
                  title={it.message ?? name}
                  onClick={() => show(it.key)}
                  className={`flex w-[76px] flex-col items-center gap-1 rounded-md p-1 ${on ? 'border-2 border-ink' : 'border-2 border-transparent hover:border-rule'}`}
                >
                  <span className="grid size-[60px] place-items-center overflow-hidden rounded-sm border border-rule-soft bg-white">
                    {thumb ? (
                      <img src={thumb} alt="" loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" draggable={false} />
                    ) : (
                      // On white in both themes, so a fixed dark gray.
                      <span className="text-[11px] text-[#5b6a63]">{it.state === 'failed' ? 'Failed' : 'Tracing…'}</span>
                    )}
                  </span>
                  <span className="w-full truncate text-center text-[12px] text-ink-muted">{name}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Take ${name} out of the set`}
                  title="Take it out of the set"
                  onClick={() => {
                    const to = neighbor(items, it.key)?.key
                    handOn.current = to ? { from: it.key, to } : null
                    remove(it.key)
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
