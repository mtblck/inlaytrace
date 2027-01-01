/**
 * The images of a set as the strip and All images show them (SetStrip.tsx,
 * SetGrid.tsx): each one's name, picture, state, "Check this" reason and
 * tick, the one on screen as it is now.
 */
import { useEffect, useMemo } from 'react'
import { fromPhoto } from '../../make/cards'
import { manyColored } from '../../lib/image'
import { checkOf, shapesIn, toCheck } from '../../lib/setCheck'
import { THIN_CARDS } from '../../make/thinCheck'
import type { Workspace } from '../../state/useWorkspace'
import { setFiles } from '../../make/setCards'

export type SetRow = {
  key: string
  name: string
  /** Its trace as an image, or null while it traces (or couldn't be). */
  thumb: string | null
  on: boolean
  state: 'current' | 'waiting' | 'tracing' | 'done' | 'failed'
  /** What's said about it after its name: on screen, tracing, or why it couldn't be traced. */
  said: string | null
  /** Why it wants a look before it's used, or null. */
  check: string | null
  /** Ticked: in the Download. */
  ticked: boolean
  message?: string
}

export function useSetRows(w: Workspace) {
  const { imageSet, svg, thin, card, source, settings, session } = w
  const { items, current } = imageSet
  // The image on screen shows its trace as it is now, edits and all.
  const live = useMemo(() => (svg ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : null), [svg])
  useEffect(() => () => void (live && URL.revokeObjectURL(live)), [live])
  // The image on screen, as it is now; kept with it when it leaves the screen.
  const screen = useMemo(() => (source && svg ? checkOf(shapesIn(svg), manyColored(source), settings.preset) : null), [source, svg, settings.preset])
  imageSet.screenCheck.current = screen
  // On screen, only the count made just now: one from the last zip may be of a drawing since changed.
  const shownThin = thin && thin !== 'failed' ? thin.parts : undefined
  /** The ticked images to look at before downloading, in the set's order. */
  const checks = toCheck(items.map((i) => (i.key === current ? { ...i, title: session.saving.title ?? i.title, check: screen, thin: shownThin } : i)), THIN_CARDS.has(card.id))
  const why = new Map(checks.map((c) => [c.key, c.why]))
  const rows: SetRow[] = items.map((it) => {
    const on = it.key === current
    return {
      key: it.key,
      name: it.title ?? it.file.name,
      thumb: on ? live : it.thumb,
      on,
      state: on ? 'current' : it.state,
      said: on ? 'on screen' : it.state === 'done' ? null : it.state === 'failed' ? `couldn’t be traced${it.message ? `: ${it.message}` : ''}` : 'tracing',
      check: why.get(it.key) ?? null,
      ticked: !it.out,
      message: it.message,
    }
  })
  // Engrave and Plotter shading work from each image itself: none waits for a trace.
  const photos = fromPhoto(card.id)
  return { rows, checks, photos, waiting: photos ? 0 : imageSet.waiting, zipped: photos ? items.filter((i) => !i.out).length : imageSet.zipped }
}

export type SetRows = ReturnType<typeof useSetRows>

/** A row's name for a screen reader: its name, its state, whether it's left out, and why to check it. */
export const rowLabel = (r: SetRow) => [r.name, r.said, !r.ticked && 'left out of the download', r.check && `check this: ${r.check}`].filter(Boolean).join(', ')

/** What the strip says of the set: which image is on screen, and, once, what was left out or that every image is ready. */
export function setSaid(w: Workspace, { checks, photos, waiting, zipped }: SetRows) {
  const { items, current, making, note, failed, tracing } = w.imageSet
  const at = items.findIndex((i) => i.key === current)
  const none = zipped === 0 && waiting === 0 && items.every((i) => i.out)
  const toCheck = checks.length ? `, ${checks.length} to check` : ''
  const said = making ? `Making ${setFiles(w.card.id, zipped)}…` : note ?? (none ? 'Every image is left out: tick one to put it in the download.' : !photos && tracing === 0 ? `All ${items.length} images traced${failed ? `, ${failed} couldn’t be` : ''}${toCheck}.` : '')
  return { at, tracing, none, said }
}
