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
import { hasEdits, type Edits } from '../lib/edits'
import { ACCEPTED, typed, type Source } from '../lib/image'
import { setItem, type SetItem } from '../lib/imageSet'
import type { Trace } from '../lib/svg'
import type { Drawing } from '../lib/exportSvg'
import type { ThinFound } from '../make/thinParts'
import type { SetOptions } from '../lib/setFiles'
import { withCard, type MakeCard } from '../make/cards'
import type { Pending } from './useOpening'
import type { Session } from './useSession'
import { useSetTraces } from './useSetTraces'

const thumbOf = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))

/** What the set's Download makes, given by the workspace each render: the card, its options, the drawing on screen, and its parts too thin to cut (while a cut card is picked). */
export type SetMake = { card: MakeCard; options: Omit<SetOptions, 'card'>; drawing: Drawing | null; thin: ThinFound | 'failed' | null }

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
  /** All images: every image of the set large, over the canvas, marked ones first. */
  const [grid, setGrid] = useState(false)
  const makeWith = useRef<SetMake | null>(null)
  /** The card the images off screen were last given: what a card picked moves them from. */
  const applied = useRef<MakeCard | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const currentRef = useRef(current)
  currentRef.current = current
  /** The image the set is opening, not to be traced in the background meanwhile. */
  const opening = useRef<string | null>(null)
  const { source } = session
  const active = items.length > 1
  outside.current = { size: items.length, add: (files) => void add(files) }

  // Thumbnails go when their image does, or gets a new one: revoked here, never inside an update (which may run twice).
  const shown = useRef(new Set<string>())
  useEffect(() => {
    const now = new Set(items.flatMap((i) => (i.thumb ? [i.thumb] : [])))
    for (const url of shown.current) if (!now.has(url)) URL.revokeObjectURL(url)
    shown.current = now
  }, [items])
  useEffect(() => () => shown.current.forEach((url) => URL.revokeObjectURL(url)), [])

  /** Lay a change into an image if it still wants it (same `gen`); an SVG brings its thumbnail (the SVG itself isn't kept). */
  const land = (key: string, gen: number, { svg: drawn, ...change }: Partial<SetItem> & { svg?: string }) => {
    if (itemsRef.current.find((i) => i.key === key)?.gen !== gen) return false
    const thumb = drawn ? thumbOf(drawn) : undefined
    setItems((list) => list.map((i) => (i.key === key && i.gen === gen ? { ...i, ...change, ...(thumb ? { thumb } : {}) } : i)))
    return true
  }
  // A new image's guessed look gets the card's settings too.
  const pickOnCard = (s: Source) => (makeWith.current ? withCard(pick(s), makeWith.current.card) : pick(s))
  useSetTraces({ items, itemsRef, skip: () => [currentRef.current, opening.current], land, pick: pickOnCard })

  const clear = useCallback(() => {
    applied.current = null
    setGrid(false)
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

  /** Why the trace on screen may want a look (lib/setCheck), as the strip last worked it out: kept with the image when it leaves the screen. */
  const screenCheck = useRef<string | null>(null)

  /** The image on screen as its item, as it is now: a trace still on its way after a change is traced again in the background. */
  const keepCurrent = () => {
    const key = currentRef.current
    const thumb = ready && svg ? thumbOf(svg) : null
    const found = makeWith.current?.thin
    const thin = found && found !== 'failed' ? found.parts : undefined
    setItems((list) =>
      list.map((i) => {
        if (i.key !== key) return i
        const kept = { ...i, settings, edits: session.edits, title: session.saving.title, gen: i.gen + 1 }
        return thumb ? { ...kept, thumb, trace, state: 'done' as const, check: screenCheck.current, thin: thin ?? i.thin } : { ...kept, trace: null, state: 'waiting' as const, check: null, thin: undefined }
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
  const add = async (files: File[]) => {
    let planAdd
    try {
      ;({ planAdd } = await import('../lib/setAdd'))
    } catch {
      return session.setError('Couldn’t add the images: part of the app didn’t load.')
    }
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
    // A new set: its images are guessed on the card picked now.
    applied.current = makeWith.current?.card ?? null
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
    input.addEventListener('change', () => void add([...(input.files ?? [])]))
    input.click()
  }

  /** Put another image of the set on screen, keeping the one there as it is; from All images, back to the canvas. */
  const show = (key: string) => {
    setGrid(false)
    if (key === currentRef.current) return
    const it = itemsRef.current.find((i) => i.key === key)
    if (!it) return
    keepCurrent()
    openItem(it, true)
  }

  /** Take an image out of the set, after asking if it has edits; the one on screen hands over to its neighbor. One left ends the set. */
  const remove = (key: string) =>
    import('../make/setCards').then(
      (m) => m.takeOut({ ...many(), now: () => itemsRef.current, screen: () => currentRef.current, edits: session.edits, clear, open: openItem }, key),
      () => setNote('Couldn’t take it out: part of the app didn’t load. Check the connection and try again.'),
    )

  /** What the set's changes to many images work on (make/setCards): the images, the one on screen, and the way to change them or ask first. */
  const many = () => ({ items: itemsRef.current, current: currentRef.current, setItems, setPending })
  /**
   * The card picked on screen, for every other image, moving them from the
   * card they were last given (make/setCards cardForAll).
   */
  const cardForAll = async (picked: MakeCard, to: MakeCard, sticker: Edits['sticker']) => {
    if (!itemsRef.current.length) return
    const from = applied.current ?? picked
    try {
      const { cardForAll: apply } = await import('../make/setCards')
      applied.current = to
      apply(many(), from, to, sticker)
    } catch {
      setNote(`Couldn’t give the other images ${to.label}’s settings: part of the app didn’t load. Check the connection, then pick the card again.`)
    }
  }

  /** The look and settings on screen, for every image of the set (make/setCards lookForAll). */
  const lookForAll = () =>
    import('../make/setCards').then(
      (m) => m.lookForAll(many(), settings),
      () => setNote('Couldn’t copy the look: part of the app didn’t load. Check the connection and try again.'),
    )

  /** Tick or untick an image: unticked, it stays in the set but out of the Download. */
  const include = (key: string, on: boolean) => setItems((list) => list.map((i) => (i.key === key ? { ...i, out: !on } : i)))

  const others = items.filter((i) => i.key !== current)
  const screenOut = !!items.find((i) => i.key === current)?.out
  /** Only the ticked images count towards the Download, and only they hold it up while they trace. */
  const ticked = others.filter((i) => !i.out)
  const waiting = ticked.filter((i) => i.state === 'waiting' || i.state === 'tracing').length + (ready || broken || screenOut ? 0 : 1)
  const failed = others.filter((i) => i.state === 'failed').length + (broken ? 1 : 0)
  /** How many Download all zips from the trace: every ticked, traced image, the one on screen as it is now. */
  const zipped = ticked.filter((i) => i.trace).length + (ready && !screenOut ? 1 : 0)

  /** The card's file for every image (lib/setFiles.ts), in one zip; any that couldn't be made are said under the strip. */
  const downloadAll = async () => {
    const m = makeWith.current
    if (!m || making) return
    setMaking(true)
    setNote(null)
    const on = (i: SetItem) => ({ ...i, title: session.saving.title, settings, edits: session.edits, trace: ready ? trace : null, drawing: (ready && m.drawing) || undefined })
    try {
      const { downloadSet } = await import('../lib/setFiles')
      await downloadSet(itemsRef.current.map((i) => (i.key === currentRef.current ? on(i) : i)), { ...m.options, card: m.card.id }, setNote, setItems)
    } catch (e) {
      setNote(`Couldn’t make the zip: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setMaking(false)
    }
  }

  /** Files dropped or chosen on the page: several, or any with a set open, go into the set; one on its own opens as usual. */
  const take = (files: File[], open: (file: File) => void) => {
    if (files.length > 1 || (active && files.length)) void add(files)
    else if (files[0]) open(files[0])
  }

  return { items, current, active, note, setNote, add, take, show, remove, include, lookForAll, cardForAll, downloadAll, making, makeWith, waiting, failed, zipped, screenCheck, grid, setGrid, pickImages, clear }
}

export type ImageSet = ReturnType<typeof useImageSet>
