/**
 * The image on screen and the work done on it: opening files, the name you
 * give it, its edits with undo, and keeping it all on this device
 * (lib/session.ts). What else a new image resets (the view, the look, the
 * tools) is the app's, in `onOpened`.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Settings } from '../engine/presets'
import { NO_EDITS, reserveGroups, reserveIds, type Edits } from '../lib/doc'
import { push, redo, startHistory, undo, type History } from '../lib/history'
import { loadSource, typed, type Source } from '../lib/image'
import { isSample } from '../lib/sample'
import { clearSession, forgetImage, loadSession, newSessionId, saveImage, saveState } from '../lib/session'
import type { OutsideChoice } from '../lib/svgImport'
import { track } from '../lib/track'

/** A saved session's work, reopened with its image instead of fresh settings and no edits. */
/** `copy`: brought from another tab's slot, so the image is saved again in this tab's own. */
export type SavedWork = { id: string; settings: Settings; edits: Edits; title?: string | null; copy?: boolean }
/** A sample's settings, set once it has loaded (not before, so a failed load leaves the image on screen as it was); `picked` when they name its look. */
export type SampleStart = { settings: (s: Settings) => Settings; picked: boolean }
export type OpenOptions = {
  restore?: SavedWork
  start?: SampleStart
  /** An SVG opened again with its shapes outside the artboard deleted or kept. */
  outside?: OutsideChoice
  /** An image of the set (state/useImageSet): its key, kept once it lands; `keep` when it takes over from another of the set, keeping the step you're on. */
  inSet?: { key: string; keep: boolean }
}

/** `previous` is the name of the image that was open before. */
export type OnOpened = (source: Source, how: OpenOptions, previous: string | null) => void

/** `restoreFirst` false starts empty, leaving a saved session where it is; `dropped` opens the image the site handed over (lib/handoff.ts) instead. */
export function useSession({ restoreFirst, dropped = false, onOpened }: { restoreFirst: boolean; dropped?: boolean; onOpened: OnOpened }) {
  const [source, setSource] = useState<Source | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The name you gave the image, which downloads are named after; null keeps the file's own (`source.name`, which stays its identity). */
  const [title, setTitle] = useState<string | null>(null)
  /** 'restored' after bringing back a previous visit; 'saved' once this session is in storage; 'unsaved' when the browser refused to keep it. */
  const [note, setNote] = useState<'restored' | 'saved' | 'unsaved' | null>(null)
  const [history, setHistory] = useState<History<Edits>>(() => startHistory(NO_EDITS))
  const onOpenedRef = useRef(onOpened)
  onOpenedRef.current = onOpened

  /** The open image's name, for counts made outside render (edits). */
  const nameRef = useRef<string | null>(null)
  /** Whether this image's first trace counts as "traced": not the sample, and not a session restored on reload. */
  const counted = useRef(false)
  /** The original file, kept so the session can be saved on this device. */
  const fileRef = useRef<Blob | null>(null)
  /** Bumped by every open, so a slower earlier one (a restore still decoding) can't land on top of a newer one. */
  const openSeq = useRef(0)
  /** The saved session's id for the image on screen: a new one per image, the saved one when restoring. */
  const id = useRef<string | null>(null)
  /** The set image on screen, by its key; null for one opened on its own. */
  const setKey = useRef<string | null>(null)
  // The image is stored once, after it has traced: one that can't be traced is never brought back.
  const imageSaved = useRef(false)

  const swap = (next: Source | null) =>
    setSource((prev) => {
      if (prev) URL.revokeObjectURL(prev.url)
      return next
    })

  const open = useCallback(async (file: Blob, name?: string, how: OpenOptions = {}) => {
    const { restore, outside } = how
    const seq = ++openSeq.current
    setError(null)
    try {
      const called = name ?? (file instanceof File ? file.name : 'image')
      const next = await loadSource(file, called, outside)
      if (seq !== openSeq.current) {
        URL.revokeObjectURL(next.url)
        return
      }
      fileRef.current = typed(file, called)
      const previous = nameRef.current
      nameRef.current = next.name
      counted.current = !restore && !next.svg && !isSample(next.name)
      if (!restore && !outside && next.svg) track('svg_opened', next.name)
      if (!restore && isSample(next.name)) track('sampled')
      id.current = restore?.id ?? newSessionId()
      setTitle(restore?.title ?? null)
      imageSaved.current = !!restore && !restore.copy
      setNote(restore && !how.inSet ? 'restored' : null)
      setKey.current = how.inSet?.key ?? null
      swap(next)
      if (restore) {
        reserveIds(restore.edits.doc)
        reserveGroups(restore.edits.doc)
      }
      setHistory(startHistory(restore ? restore.edits : NO_EDITS))
      onOpenedRef.current(next, how, previous)
    } catch (error) {
      if (seq === openSeq.current) setError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  /** Open the same file again, with the shapes outside an SVG's artboard deleted or kept. It keeps the name you gave it. */
  const reopen = async (outside: OutsideChoice) => {
    const file = fileRef.current
    if (!file || !source) return
    // Typed, so it reads as an SVG though its name has lost the .svg.
    await open(file.type === 'image/svg+xml' ? file : new Blob([file], { type: 'image/svg+xml' }), source.name, { outside })
    if (title) setTitle(title)
  }

  /** Get a file to open. Null when that failed (`error` says why), or when anything opened while it was on its way (a drop, a paste), which wins. */
  const fetchFile = async (get: () => Promise<Blob>, failed: string): Promise<Blob | null> => {
    const seq = ++openSeq.current
    try {
      const file = await get()
      return seq === openSeq.current ? file : null
    } catch (e) {
      if (seq === openSeq.current) setError(e instanceof Error ? e.message : failed)
      return null
    }
  }

  /** Forget everything: the saved session and what's on screen, with whatever `reset` puts away. */
  const clear = async (reset: () => void) => {
    const seq = ++openSeq.current
    id.current = null
    // Cleared before the screen is: once the empty page shows, a reload (or
    // closing the tab) can't bring the old session back.
    const [deleted] = await Promise.all([clearSession(), import('../lib/handoff').then((h) => h.dropHandoff()).catch(() => true)])
    // A file opened while that ran (dropped straight after) stays on screen.
    if (seq !== openSeq.current) return
    fileRef.current = null
    id.current = null
    setKey.current = null
    swap(null)
    setHistory(startHistory(NO_EDITS))
    setNote(null)
    setTitle(null)
    reset()
    // The screen is empty either way; if the browser kept the saved copy, say so rather than look done.
    setError(deleted ? null : 'This browser didn’t delete the saved copy of your image, so a reload may bring it back. Clearing this site’s data in the browser’s settings removes it.')
  }

  const restoredOnce = useRef(false)
  useEffect(() => {
    // StrictMode runs effects twice in development; restore once.
    if (restoredOnce.current) return
    restoredOnce.current = true
    const seqAtStart = openSeq.current
    // lib/handoff.ts loads only here: an image dropped on the site opens, and one left from a tab closed on the way is dropped.
    const handoff = import('../lib/handoff')
    if (dropped) {
      void handoff
        .then((h) => h.takeHandoff())
        .catch(() => null)
        .then((handed) => {
          if (openSeq.current !== seqAtStart) return
          if (handed) void open(handed.file, handed.name)
          else setError('The image you dropped didn’t come through. Choose it again here.')
        })
      return
    }
    void handoff.then((h) => h.dropHandoff()).catch(() => {})
    if (!restoreFirst) return
    void loadSession().then((saved) => {
      // Anything opened meanwhile (a drop, a paste, the sample) wins.
      if (!saved || openSeq.current !== seqAtStart) return
      void open(saved.image.file, saved.image.name, { restore: { settings: saved.settings, edits: saved.edits, id: saved.image.id, title: saved.title, copy: saved.copy }, outside: saved.image.outside })
    })
  }, [open, restoreFirst, dropped])

  /**
   * Record an edit, computed from the latest state rather than the render that
   * started it, so an async step (loading paper.js) or a confirm prompt never
   * reverts edits made in the meantime. Edits sharing a `key` in a row (a drag,
   * a color-picker sweep) undo as one.
   */
  const commit = useCallback(
    (next: (present: Edits) => Edits, key: string | null = null) =>
      setHistory((h) => {
        const edits = next(h.present)
        // A change to the drawing itself (colors or shapes), not export settings such as the sticker. Once per image.
        if ((edits.inks !== h.present.inks || edits.doc !== h.present.doc) && nameRef.current) track('edited', nameRef.current)
        return push(h, edits, key)
      }),
    [],
  )
  /** Lay a change into the edits the image opened with, as if it had come with them: no Undo step (a sticker job's sticker). */
  const settle = useCallback((next: (present: Edits) => Edits) => setHistory((h) => (h.past.length || h.future.length ? h : { ...h, present: next(h.present) })), [])
  const step = useCallback((dir: 'undo' | 'redo') => setHistory((h) => (dir === 'undo' ? undo(h) : redo(h))), [])
  /** Take an opened SVG as an image to trace, rather than as its own shapes. */
  const dropShapes = () => setSource((s) => (s ? { ...s, svg: undefined } : s))

  return {
    source,
    /** What went wrong with the last file, in words for the person; `setError` says it about work on it (Clean up). */
    error,
    setError,
    /** What it's called, and what downloads are named after. */
    name: title ?? source?.name ?? 'image',
    rename: setTitle,
    note,
    edits: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    commit,
    settle,
    step,
    open,
    reopen,
    fetchFile,
    clear,
    dropShapes,
    counted,
    setKey,
    /** For useSavedSession. */
    saving: { title, id, fileRef, imageSaved, setNote },
  }
}

export type Session = ReturnType<typeof useSession>

/** Keep the session on this device from the first trace on: the image once, its settings and edits as you work. */
export function useSavedSession({ source, edits, saving }: Session, settings: Settings, traced: unknown) {
  const { title, id, fileRef, imageSaved, setNote } = saving
  useEffect(() => {
    if (!source || !traced || !fileRef.current || !id.current || imageSaved.current) return
    imageSaved.current = true
    const now = id.current
    const outside = source.svg?.outsideChoice
    void saveImage({ id: now, file: fileRef.current, name: source.name, ...(outside ? { outside } : {}) }).then(async (ok) => {
      // Refused (storage full, blocked site data): the previous image mustn't come back on a reload instead, and it's said.
      if (!ok) await forgetImage()
      if (id.current === now) setNote((n) => (ok ? (n ?? 'saved') : 'unsaved'))
    })
  }, [source, traced, fileRef, id, imageSaved, setNote])
  // Settings and edits, as you work: 600 ms after the last change (a drag is
  // many changes), and at once when the page is hidden or unloads, so a
  // reload straight after a change keeps it (it was lost before).
  const pending = useRef<Parameters<typeof saveState>[0] | null>(null)
  useEffect(() => {
    if (!source || !traced || !id.current) return
    const state = { id: id.current, settings, edits, title }
    pending.current = state
    const t = setTimeout(() => {
      pending.current = null
      void saveState(state)
    }, 600)
    return () => clearTimeout(t)
  }, [source, traced, settings, edits, title, id])
  useEffect(() => {
    const flush = () => {
      const state = pending.current
      if (!state || state.id !== id.current) return
      pending.current = null
      void saveState(state)
    }
    const onHidden = () => document.visibilityState === 'hidden' && flush()
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [id])
}
