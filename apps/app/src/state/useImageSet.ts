/**
 * A set of images (ADR 0019): several opened at once go through the same
 * three steps as one. The image on screen is an ordinary image, with its own
 * settings and edits; the others wait in the strip under the canvas, each
 * traced in the background in its own look (state/useSetTraces.ts), and keep
 * their settings and edits when you move between them. The Make card is the
 * set's: picking one lays its settings on every image, and Download all zips
 * the card's file for each (lib/setFiles.ts). What an image holds, and what
 * adding takes, is in lib/imageSet.ts.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Settings } from '../engine/presets'
import { NO_INKS } from '../lib/doc'
import { hasEdits, hasShapeEdits, type Edits } from '../lib/edits'
import { ACCEPTED, typed, type Source } from '../lib/image'
import { neighbor, planAdd, retrace, setItem, type SetItem } from '../lib/imageSet'
import { save } from '../lib/save'
import type { Trace } from '../lib/svg'
import type { Drawing } from '../lib/exportSvg'
import type { SetOptions } from '../lib/setFiles'
import { withCard, type MakeCard } from '../make/cards'
import { track } from '../lib/track'
import type { Pending } from './useOpening'
import type { Session } from './useSession'
import { useSetTraces } from './useSetTraces'

const thumbOf = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))

/** What the set's Download makes, given by the workspace each render: the card, its options, and the drawing on screen. */
export type SetMake = { card: MakeCard; options: Omit<SetOptions, 'card'>; drawing: Drawing | null }

type Args = {
  session: Session
  settings: Settings
  svg: string
  /** The trace on screen, kept with the image when it leaves the screen. */
  trace: Trace | null
  /** Whether `svg` is the trace of `settings` and the Clean up list (not one still re-tracing after a change). */
  ready: boolean
  /** The image on screen couldn't be traced. */
  broken: boolean
  setPending: (p: Pending | null) => void
  /** useOpening's hook into the set: an outside open asks first, a paste joins. */
  outside: RefObject<{ size: number; add: (files: File[]) => void } | null>
  /** The settings an image is traced with before it's on screen (lib/guide setImageSettings). */
  pick: (source: Source) => Settings
}

export function useImageSet({ session, settings, svg, trace, ready, broken, setPending, outside, pick }: Args) {
  const [items, setItems] = useState<SetItem[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  /** What the last add left out (SVGs, files that can't open, past the limit), said under the strip. */
  const [note, setNote] = useState<string | null>(null)
  /** The set's Download is making its zip. */
  const [making, setMaking] = useState(false)
  const makeWith = useRef<SetMake | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const currentRef = useRef(current)
  currentRef.current = current
  /** The image the set is opening, not to be traced in the background meanwhile. */
  const opening = useRef<string | null>(null)
  const { source } = session
  const active = items.length > 1
  outside.current = { size: items.length, add: (files) => add(files) }

  // Thumbnails go when their image does, or gets a new one: revoked here, never inside an update (which may run twice).
  const shown = useRef(new Set<string>())
  useEffect(() => {
    const now = new Set(items.flatMap((i) => (i.thumb ? [i.thumb] : [])))
    for (const url of shown.current) if (!now.has(url)) URL.revokeObjectURL(url)
    shown.current = now
  }, [items])
  useEffect(() => () => shown.current.forEach((url) => URL.revokeObjectURL(url)), [])

  /** Lay a change into an image if it still wants it (same `gen`); an SVG brings its thumbnail. */
  const land = (key: string, gen: number, change: Partial<SetItem>) => {
    if (itemsRef.current.find((i) => i.key === key)?.gen !== gen) return false
    const thumb = change.svg ? thumbOf(change.svg) : undefined
    setItems((list) => list.map((i) => (i.key === key && i.gen === gen ? { ...i, ...change, ...(thumb ? { thumb } : {}) } : i)))
    return true
  }
  // A new image's guessed look gets the card's settings too.
  const pickOnCard = (s: Source) => (makeWith.current ? withCard(pick(s), makeWith.current.card) : pick(s))
  useSetTraces({ items, itemsRef, skip: () => [currentRef.current, opening.current], land, pick: pickOnCard })

  const clear = useCallback(() => {
    setItems([])
    setCurrent(null)
    setNote(null)
  }, [])

  // The image on screen changed: one of the set's becomes its current one; one opened from outside (a sample, Start over) ends the set.
  useEffect(() => {
    const key = session.setKey.current
    opening.current = null
    if (source && key && itemsRef.current.some((i) => i.key === key)) setCurrent(key)
    else if (itemsRef.current.length) clear()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new image, not on each new source object (an SVG traced instead keeps its url)
  }, [source?.url])

  /** The image on screen as its item, as it is now: a trace still on its way after a change is traced again in the background. */
  const keepCurrent = () => {
    const key = currentRef.current
    const thumb = ready && svg ? thumbOf(svg) : null
    setItems((list) =>
      list.map((i) => {
        if (i.key !== key) return i
        const kept = { ...i, settings, edits: session.edits, title: session.saving.title, gen: i.gen + 1 }
        return thumb ? { ...kept, svg, thumb, trace, state: 'done' as const } : { ...kept, svg: null, trace: null, state: 'waiting' as const }
      }),
    )
  }

  /** Put `it` on screen; `keep` when it takes over from another of the set, on the same step. */
  const openItem = (it: SetItem, keep: boolean) => {
    opening.current = it.key
    // On screen now, so a background trace of it that's under way is dropped.
    setItems((list) => list.map((i) => (i.key === it.key ? { ...i, gen: i.gen + 1, state: i.state === 'tracing' ? 'waiting' : i.state } : i)))
    const inSet = { key: it.key, keep }
    const opened =
      it.edits && it.settings
        ? session.open(it.file, it.file.name, { restore: { id: it.key, settings: it.settings, edits: it.edits, title: it.title, copy: true }, inSet })
        : session.open(it.file, it.file.name, it.settings ? { start: { settings: () => it.settings!, picked: false }, inSet } : { inSet })
    // It didn't open (a file that won't decode, which says why on screen): it's no longer on its way.
    void opened.then(() => {
      if (opening.current === it.key && session.setKey.current !== it.key) opening.current = null
    })
  }

  /** Nothing on screen can join (an SVG, or nothing at all): the first image opens as any would, after asking if edits would go. */
  const startWith = (fresh: SetItem[], left: string | null = null) => {
    const start = () => {
      setItems(fresh.length > 1 ? fresh : [])
      if (fresh.length > 1) openItem(fresh[0], false)
      // Said once it has opened: opening clears what was said before.
      else void session.open(fresh[0].file, fresh[0].file.name).then(() => left && session.setError(left))
    }
    if (source && hasEdits(session.edits)) setPending({ message: 'Opening this discards your edits. This can’t be undone.', confirm: 'Discard and open', run: start })
    else start()
  }

  /** Add images, starting a set (with the image on screen first, if it can be in one) when there is none. */
  const add = (files: File[]) => {
    const list = itemsRef.current
    const withScreen = !list.length && !!source && !source.svg && !!session.saving.fileRef.current
    const { taken, note: left } = planAdd(files, list.length || (withScreen ? 1 : 0))
    const fresh = taken.map((f) => setItem(f))
    // No set to show it in, and none will form: said where a file that didn't open is.
    if (!list.length && ((!withScreen && fresh.length < 2) || !fresh.length)) {
      if (fresh[0]) startWith(fresh, left)
      else if (left) session.setError(left)
      return
    }
    setNote(left)
    if (!fresh.length) return
    if (list.length) return setItems((now) => [...now, ...fresh])
    if (withScreen) {
      const blob = typed(session.saving.fileRef.current!, source.name)
      const mine: SetItem = { ...setItem(new File([blob], source.name, { type: blob.type })), state: 'done', settings }
      session.setKey.current = mine.key
      setCurrent(mine.key)
      return setItems([mine, ...fresh])
    }
    startWith(fresh)
  }

  /** Add images: a file chooser of its own (not the page's, which replaces the image), whose choice always goes into the set. */
  const pickImages = () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: ACCEPTED.join(',') })
    input.addEventListener('change', () => add([...(input.files ?? [])]))
    input.click()
  }

  /** Put another image of the set on screen, keeping the one there as it is. */
  const show = (key: string) => {
    if (key === currentRef.current) return
    const it = itemsRef.current.find((i) => i.key === key)
    if (!it) return
    keepCurrent()
    openItem(it, true)
  }

  /** Take an image out of the set, after asking if it has edits; the one on screen hands over to its neighbor. One left ends the set. */
  const remove = (key: string) => {
    const it = itemsRef.current.find((i) => i.key === key)
    if (!it) return
    const run = () => {
      const next = key === currentRef.current ? neighbor(itemsRef.current, key) : undefined
      const rest = itemsRef.current.filter((i) => i.key !== key)
      if (rest.length > 1) setItems(rest)
      else clear()
      if (next) openItem(next, rest.length > 1)
    }
    const edits = key === currentRef.current ? session.edits : it.edits
    if (edits && hasEdits(edits)) setPending({ message: `Take ${it.title ?? it.file.name} out of the set? Its edits go with it. This can’t be undone.`, confirm: 'Take it out', run })
    else run()
  }

  /** `i` to be traced again with `next` (null: its look guessed again). */
  /**
   * The card picked on screen, for every other image (make/setCards cardPlan):
   * an image with shape or color edits, which a new trace discards, changes
   * only once you say so; the rest change at once.
   */
  const cardForAll = async (from: MakeCard, to: MakeCard, sticker: Edits['sticker']) => {
    if (!itemsRef.current.length) return
    const { cardPlan } = await import('../make/setCards')
    const { change, edited } = cardPlan(itemsRef.current.filter((i) => i.key !== currentRef.current), from, to, sticker)
    setItems((list) => list.map((i) => (i.key === currentRef.current || edited.has(i.key) ? i : change(i, false))))
    if (!edited.size) return
    const run = () => setItems((list) => list.map((i) => (edited.has(i.key) ? change(i, true) : i)))
    setPending({ message: `${edited.size === 1 ? 'One other image has' : `${edited.size} other images have`} shape or color edits, which ${to.label}’s settings discard. This can’t be undone.`, confirm: 'Discard them', run })
  }

  /** The look and settings on screen, for every image of the set: each is traced again, after asking if any have edits to lose. */
  const lookForAll = () => {
    const others = itemsRef.current.filter((i) => i.key !== currentRef.current)
    const edited = others.filter((i) => i.edits && hasShapeEdits(i.edits)).length
    const look = { ...settings, merge: {} }
    const run = () =>
      setItems((list) => list.map((i) => (i.key === currentRef.current ? i : { ...retrace(i, look), edits: i.edits && { ...i.edits, doc: null, inks: NO_INKS } })))
    if (edited) setPending({ message: `${edited === 1 ? 'One image has' : `${edited} images have`} shape or color edits, which a new look discards. This can’t be undone.`, confirm: 'Use it for all', run })
    else run()
  }

  const others = items.filter((i) => i.key !== current)
  const waiting = others.filter((i) => i.state === 'waiting' || i.state === 'tracing').length + (ready || broken ? 0 : 1)
  const failed = others.filter((i) => i.state === 'failed').length + (broken ? 1 : 0)
  /** How many Download all zips from the trace: every traced image, the one on screen as it is now. */
  const zipped = others.filter((i) => i.trace).length + (ready ? 1 : 0)

  /** The card's file for every image (lib/setFiles.ts), in one zip; any that couldn't be made are said under the strip. */
  const downloadAll = async () => {
    const m = makeWith.current
    if (!m || making) return
    setMaking(true)
    setNote(null)
    try {
      const { zipSet } = await import('../lib/setFiles')
      const on = (i: SetItem) => ({ ...i, title: session.saving.title, settings, edits: session.edits, trace: ready ? trace : null, drawing: (ready && m.drawing) || undefined })
      const got = await zipSet(itemsRef.current.map((i) => (i.key === currentRef.current ? on(i) : i)), { ...m.options, card: m.card.id })
      setNote(got.note)
      if (!got.file) return
      track('batch')
      save(got.file.blob, got.file.name)
    } catch (e) {
      setNote(`Couldn’t make the zip: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setMaking(false)
    }
  }

  /** Files dropped or chosen on the page: several, or any with a set open, go into the set; one on its own opens as usual. */
  const take = (files: File[], open: (file: File) => void) => {
    if (files.length > 1 || (active && files.length)) add(files)
    else if (files[0]) open(files[0])
  }

  return { items, current, active, note, setNote, add, take, show, remove, lookForAll, cardForAll, downloadAll, making, makeWith, waiting, failed, zipped, pickImages, clear }
}

export type ImageSet = ReturnType<typeof useImageSet>
