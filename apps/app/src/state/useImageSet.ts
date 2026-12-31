/**
 * A set of images (ADR 0019): several opened at once go through the same
 * three steps as one. The image on screen is an ordinary image, with its own
 * settings and edits; the others wait in the strip under the canvas, each
 * traced in the background in its own look (engine/batch.ts, on workers of
 * the set's own), and keep their settings and edits when you move between
 * them. Download all zips an SVG of each.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { settingsFor, type Settings } from '../engine/presets'
import { TracePool } from '../engine/pool'
import { NO_INKS, type Edits } from '../lib/doc'
import { hasEdits } from '../lib/edits'
import { kindOf, lookFor, openingSettings } from '../lib/guide'
import { ACCEPTED, cannotOpen, typed } from '../lib/image'
import { optimizeSvg, save } from '../lib/save'
import { newSessionId } from '../lib/session'
import { track } from '../lib/track'
import type { Pending } from './useOpening'
import type { Session } from './useSession'

/** The most images a set holds: each is its file and an SVG, and a zip of a hundred is already a lot to check. */
export const SET_LIMIT = 100

export type SetItem = {
  key: string
  file: File
  /** What it was or will be traced with; null until its look is guessed. */
  settings: Settings | null
  /** Its edits, once it has been on screen. */
  edits: Edits | null
  title: string | null
  /** Its SVG: from a background trace (optimized), or as it was when it left the screen (`raw`, optimized when zipped). */
  svg: string | null
  raw?: boolean
  /** An object URL of `svg`, for the strip. */
  thumb: string | null
  state: 'waiting' | 'tracing' | 'done' | 'failed'
  message?: string
  /** Bumped when its settings change, so a trace started with the old ones is dropped. */
  gen: number
}

const isSvg = (f: { name: string; type: string }) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)
const thumbOf = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
const item = (file: File): SetItem => ({ key: newSessionId(), file, settings: null, edits: null, title: null, svg: null, thumb: null, state: 'waiting', gen: 0 })

type Args = { session: Session; settings: Settings; svg: string; setPending: (p: Pending | null) => void }

export function useImageSet({ session, settings, svg, setPending }: Args) {
  const [items, setItems] = useState<SetItem[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  /** What the last add left out (SVGs, files that can't open, past the limit), said under the strip. */
  const [note, setNote] = useState<string | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const currentRef = useRef(current)
  currentRef.current = current
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  /** The item the set is opening: the next image on screen is it, not one opened from outside the set. */
  const switching = useRef<string | null>(null)
  const { source } = session
  const active = items.length > 1

  const update = (key: string, gen: number, change: Partial<SetItem>) =>
    setItems((list) =>
      list.map((i) => {
        if (i.key !== key || i.gen !== gen) return i
        if (change.thumb !== undefined && i.thumb) URL.revokeObjectURL(i.thumb)
        return { ...i, ...change }
      }),
    )

  const clear = useCallback(() => {
    for (const i of itemsRef.current) if (i.thumb) URL.revokeObjectURL(i.thumb)
    setItems([])
    setCurrent(null)
    setNote(null)
  }, [])

  // The image on screen changed: one the set opened becomes its current one; one opened from outside (a paste, a sample, Start over) ends the set.
  useEffect(() => {
    if (switching.current) {
      setCurrent(switching.current)
      switching.current = null
    } else if (itemsRef.current.length) clear()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new image, not on each new source object (an SVG traced instead keeps its url)
  }, [source?.url])

  /** The image on screen as its item: its settings, edits and SVG as they are now. */
  const keepCurrent = (list: SetItem[]) =>
    list.map((i) => (i.key === currentRef.current && svg ? { ...i, settings: settingsRef.current, edits: session.edits, title: session.saving.title, svg, raw: true, thumb: (i.thumb && URL.revokeObjectURL(i.thumb), thumbOf(svg)), state: 'done' as const } : i))

  const openItem = (it: SetItem) => {
    switching.current = it.key
    if (it.edits && it.settings) void session.open(it.file, it.file.name, { restore: { id: it.key, settings: it.settings, edits: it.edits, title: it.title, copy: true }, fromSet: true })
    else if (it.settings) {
      const own = it.settings
      void session.open(it.file, it.file.name, { start: { settings: () => own, picked: false }, fromSet: true })
    } else void session.open(it.file, it.file.name, { fromSet: true })
  }

  /** Add images to the set, starting one (with the image on screen first, if it can be in one) when there is none. */
  const add = (files: File[]) => {
    const images = files.filter((f) => !isSvg(f) && !cannotOpen(f, f.name))
    const list = itemsRef.current
    const withScreen = !list.length && source && !source.svg && session.saving.fileRef.current
    const room = SET_LIMIT - (list.length || (withScreen ? 1 : 0))
    const taken = images.slice(0, Math.max(0, room)).map(item)
    const left = files.length - taken.length
    setNote(left ? `${left} ${left === 1 ? 'file was' : 'files were'} left out: ${images.length > room ? `a set holds up to ${SET_LIMIT} images` : 'SVGs open on their own, and only images can be traced'}.` : null)
    if (!taken.length) return
    if (list.length) return setItems([...list, ...taken])
    if (withScreen) {
      const blob = typed(session.saving.fileRef.current!, source.name)
      const mine: SetItem = { ...item(new File([blob], source.name, { type: blob.type })), state: 'done', settings }
      setCurrent(mine.key)
      return setItems([mine, ...taken])
    }
    // Nothing on screen that can join (an SVG, or nothing at all): the first image opens, after asking if an SVG's edits would go.
    const start = () => {
      setItems(taken)
      openItem(taken[0])
    }
    if (source && hasEdits(session.edits)) setPending({ message: 'Opening these images discards your edits to the SVG. This can’t be undone.', confirm: 'Discard and open', run: start })
    else start()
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
    setItems(keepCurrent)
    openItem(it)
  }

  /** Take an image out of the set; the one on screen hands over to its neighbor. One left ends the set. */
  const remove = (key: string) => {
    const list = itemsRef.current
    const at = list.findIndex((i) => i.key === key)
    if (at < 0) return
    if (key === currentRef.current) {
      const next = list[at + 1] ?? list[at - 1]
      if (next) openItem(next)
    }
    if (list[at].thumb) URL.revokeObjectURL(list[at].thumb!)
    const rest = list.filter((i) => i.key !== key)
    if (rest.length > 1) setItems(rest)
    else clear()
  }

  /** The look and settings on screen, for every image of the set: each is traced again, after asking if any have edits to lose. */
  const lookForAll = () => {
    const others = itemsRef.current.filter((i) => i.key !== currentRef.current)
    const edited = others.filter((i) => i.edits && (i.edits.doc || i.edits.inks.removed.length || Object.keys(i.edits.inks.recolor).length)).length
    const look = { ...settingsRef.current, merge: {} }
    const run = () => setItems((list) => list.map((i) => (i.key === currentRef.current ? i : { ...i, settings: look, edits: i.edits && { ...i.edits, doc: null, inks: NO_INKS }, svg: null, raw: false, state: 'waiting', message: undefined, gen: i.gen + 1 })))
    if (edited) setPending({ message: `${edited === 1 ? 'One image has' : `${edited} images have`} shape or color edits, which a new look discards. This can’t be undone.`, confirm: 'Use it for all', run })
    else run()
  }

  // ---- Background traces: every image but the one on screen, a few at once -----
  const pool = useRef<TracePool | null>(null)
  const running = useRef(false)
  const [rerun, setRerun] = useState(0)
  useEffect(() => {
    if (running.current || !items.some((i) => i.state === 'waiting' && i.key !== current)) return
    running.current = true
    const claimed = new Set<string>()
    /** A guessed look, from Logo's defaults with your own colors kept, as an image opened alone gets. */
    const pick = (s: Parameters<typeof lookFor>[0]) => openingSettings({ ...settingsFor('logo'), ownColors: settingsRef.current.ownColors, useOwnColors: settingsRef.current.useOwnColors }, lookFor(s), kindOf(s))
    void (async () => {
      const { traceFile } = await import('../engine/batch')
      const workers = (pool.current ??= new TracePool())
      await Promise.all(
        workers.clients.map(async (client) => {
          for (;;) {
            const next = itemsRef.current.find((i) => i.state === 'waiting' && i.key !== currentRef.current && !claimed.has(i.key))
            if (!next || pool.current !== workers) return
            claimed.add(next.key)
            update(next.key, next.gen, { state: 'tracing' })
            try {
              const got = await traceFile(next.file, { settings: next.settings, cleanup: next.edits?.cleanup }, client, pick)
              if (!got) return
              update(next.key, next.gen, { state: 'done', svg: got.svg, raw: false, settings: got.settings, thumb: thumbOf(got.svg) })
            } catch (e) {
              update(next.key, next.gen, { state: 'failed', message: e instanceof Error ? e.message : String(e) })
            } finally {
              claimed.delete(next.key)
            }
          }
        }),
      )
      running.current = false
      // Workers hold memory: put them away until there's more to trace.
      if (pool.current === workers) {
        workers.dispose()
        pool.current = null
      }
      setRerun((n) => n + 1)
    })()
  }, [items, current, rerun])
  useEffect(
    () => () => {
      pool.current?.dispose()
      pool.current = null
    },
    [],
  )
  // The set ended: stop tracing for it.
  useEffect(() => {
    if (items.length || !pool.current) return
    pool.current.dispose()
    pool.current = null
  }, [items.length])

  const waiting = items.filter((i) => i.key !== current && (i.state === 'waiting' || i.state === 'tracing')).length
  const failed = items.filter((i) => i.key !== current && i.state === 'failed').length

  /** One zip, an SVG per image in the strip's order; the one on screen as it is now. Ones that failed are left out. */
  const downloadAll = async () => {
    const { zipSvgs } = await import('../engine/batch')
    const list = itemsRef.current
      .map((i) => (i.key === currentRef.current ? { ...i, title: session.saving.title, svg, raw: true } : i))
      .filter((i) => i.svg)
    const entries = await Promise.all(list.map(async (i) => ({ name: i.title ?? i.file.name, svg: i.raw ? await optimizeSvg(i.svg!).catch(() => i.svg!) : i.svg! })))
    track('batch')
    save(new Blob([zipSvgs(entries) as BlobPart], { type: 'application/zip' }), `inlay-${entries.length}-images.zip`)
  }

  return { items, current, active, note, setNote, add, show, remove, lookForAll, downloadAll, waiting, failed, pickImages, clear }
}

export type ImageSet = ReturnType<typeof useImageSet>
