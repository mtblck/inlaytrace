/** A set of images (ADR 0019): what an image of it holds, and what adding files to it takes and says. state/useImageSet.ts runs it. */
import type { Settings } from '../engine/presets'
import type { Edits } from './edits'
import type { Trace } from './svg'
import { cannotOpen, isSvgFile } from './fileKind'
import { newSessionId } from './tabSlot'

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
  /** Its SVG, for its thumbnail: from a background trace (optimized), or as it was when it left the screen. */
  svg: string | null
  /** The trace its drawing is made from, for the Make card's file: the background trace's SVG, or the trace it left the screen with. */
  trace?: Trace | string | null
  /** An object URL of `svg`, for the strip. */
  thumb: string | null
  state: 'waiting' | 'tracing' | 'done' | 'failed'
  message?: string
  /** Bumped when what it should be traced with changes (or it goes on screen), so a trace started before is dropped. */
  gen: number
}

/** `i` to be traced again with `next` (null: its look guessed again). */
export const retrace = (i: SetItem, next: Settings | null): SetItem => ({ ...i, settings: next, svg: null, trace: null, state: 'waiting', message: undefined, gen: i.gen + 1 })

export const setItem = (file: File, key = newSessionId()): SetItem => ({ key, file, settings: null, edits: null, title: null, svg: null, thumb: null, state: 'waiting', gen: 0 })

/**
 * Of `files`, the images a set can take, given `held` already in it (the
 * image on screen counts, when it would join), and a line saying what was
 * left out and why, or null when nothing was.
 */
export function planAdd(files: File[], held: number): { taken: File[]; note: string | null } {
  const svgs = files.filter((f) => isSvgFile(f, f.name)).length
  const images = files.filter((f) => !isSvgFile(f, f.name) && !cannotOpen(f, f.name))
  const room = Math.max(0, SET_LIMIT - held)
  const taken = images.slice(0, room)
  const why = [
    images.length > room && `a set holds up to ${SET_LIMIT} images`,
    svgs > 0 && `SVGs are already vectors: open one on its own to edit it`,
    files.length - svgs - images.length > 0 && `only images can be traced`,
  ].filter(Boolean)
  const left = files.length - taken.length
  return { taken, note: left ? `${left} ${left === 1 ? 'file was' : 'files were'} left out: ${why.join('; ')}.` : null }
}

/** Where focus and the screen go when the image on screen leaves the set: the next one, or the one before the last. */
export const neighbor = (items: SetItem[], key: string) => {
  const at = items.findIndex((i) => i.key === key)
  return at < 0 ? undefined : (items[at + 1] ?? items[at - 1])
}
