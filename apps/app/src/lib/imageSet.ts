/** A set of images (ADR 0019): what an image of it holds, and what adding files to it takes and says. state/useImageSet.ts runs it. */
import type { Settings } from '../engine/presets'
import type { Edits } from './edits'
import type { Trace } from './svg'
import { newSessionId } from './tabSlot'

export type SetItem = {
  key: string
  file: File
  /** What it was or will be traced with; null until its look is guessed. */
  settings: Settings | null
  /** Its edits, once it has been on screen. */
  edits: Edits | null
  title: string | null
  /** The trace its drawing is made from, for the Make card's file: the background trace's SVG, or the trace it left the screen with. */
  trace?: Trace | string | null
  /** An object URL of its SVG (optimized from a background trace, or as it was when it left the screen), for the strip. */
  thumb: string | null
  state: 'waiting' | 'tracing' | 'done' | 'failed'
  message?: string
  /** Why its trace may want a look before it's used ("Check this"), from its background trace; null when nothing stood out. */
  check?: string | null
  /** How many parts of its cut file were too thin to cut, found when the set's cut files were last made. */
  thin?: number
  /** Unticked: left out of the set's Download. */
  out?: boolean
  /** Bumped when what it should be traced with changes (or it goes on screen), so a trace started before is dropped. */
  gen: number
}

export const setItem = (file: File, key = newSessionId()): SetItem => ({ key, file, settings: null, edits: null, title: null, thumb: null, state: 'waiting', gen: 0 })

/** Where focus and the screen go when the image on screen leaves the set: the next one, or the one before the last. */
export const neighbor = (items: SetItem[], key: string) => {
  const at = items.findIndex((i) => i.key === key)
  return at < 0 ? undefined : (items[at + 1] ?? items[at - 1])
}

