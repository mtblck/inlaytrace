/**
 * The changes a set's images go through (ADR 0019), loaded with the strip and
 * when they are first used: what the set's Download names, the settings an
 * image off screen moves to when another card is picked, a look for all,
 * tracing an image again, and taking one out.
 */
import { settingsFor, type Settings } from '../engine/presets'
import { NO_INKS } from '../lib/doc'
import { hasEdits, hasShapeEdits, type Edits } from '../lib/edits'
import { neighbor, type SetItem } from '../lib/imageSet'
import { withCard, type MakeCard, type MakeCardId } from './cards'
import type { Pending } from '../state/useOpening'

/** `i` to be traced again with `next` (null: its look guessed again). */
export const retrace = (i: SetItem, next: Settings | null): SetItem => ({ ...i, settings: next, trace: null, state: 'waiting', message: undefined, check: null, thin: undefined, gen: i.gen + 1 })

/** What a set's Download zips with each card, one per image (lib/setFiles.ts), for "Download 4 cut files (.zip)". */
const SET_FILES: Record<MakeCardId, [string, string]> = {
  print: ['SVG', 'SVGs'],
  sticker: ['sticker', 'stickers'],
  cricut: ['set of layers', 'sets of layers'],
  laser: ['cut file', 'cut files'],
  stencil: ['stencil', 'stencils'],
  plotter: ['DXF', 'DXFs'],
  'screen-print': ['set of layers', 'sets of layers'],
  engrave: ['engraving', 'engravings'],
  shading: ['plot SVG', 'plot SVGs'],
  tumbler: ['wrap', 'wraps'],
  print3d: ['3D file', '3D files'],
}
export const setFiles = (id: MakeCardId, n: number) => `${n} ${SET_FILES[id][n === 1 ? 0 : 1]}`

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * An image of a set that isn't on screen, moving from card `from` to `to`:
 * what `from` set goes back to its look's own values where it still holds
 * them, and `to`'s go on. Null when its look must be guessed again: it was on
 * the look `from` needed (a plotter's), and `to` needs none.
 */
export function switchCard(s: Settings, from: MakeCard, to: MakeCard): Settings | null {
  if (from.look && s.preset === from.look && !to.look) return null
  const set = from.settings?.(s.preset) ?? {}
  const own = settingsFor(s.preset)
  const back: Partial<Settings> = {}
  for (const k of Object.keys(set) as (keyof Settings)[]) if (same(s[k], set[k])) Object.assign(back, { [k]: own[k] })
  return withCard({ ...s, ...back }, to)
}

/**
 * Moving the images off screen from card `from` to `to`: `change` gives an
 * image its settings (traced again where they change, with its shape edits
 * dropped when `dropEdits`) and the sticker `to` turns on or off; `edited`
 * are the images with shape or color edits a new trace would discard.
 */
export function cardPlan(others: SetItem[], from: MakeCard, to: MakeCard, sticker: Edits['sticker']) {
  const change = (i: SetItem, dropEdits: boolean): SetItem => {
    const edits = i.edits && { ...i.edits, sticker: to.sticker ? (i.edits.sticker ?? sticker) : null, ...(dropEdits ? { doc: null, inks: NO_INKS } : {}) }
    // Not guessed yet: one being traced now goes back to be guessed with this card.
    if (!i.settings) return i.state === 'tracing' ? { ...retrace(i, null), edits } : { ...i, edits }
    const next = switchCard(i.settings, from, to)
    return next && same(next, i.settings) ? { ...i, edits } : { ...retrace(i, next), edits }
  }
  const edited = new Set(others.filter((i) => i.edits && hasShapeEdits(i.edits) && change(i, false).gen !== i.gen).map((i) => i.key))
  return { change, edited }
}

/** A set's images, the one on screen, and the way to change them or ask first (state/useImageSet). */
export type Many = { items: SetItem[]; current: string | null; setItems: (f: (list: SetItem[]) => SetItem[]) => void; setPending: (p: Pending | null) => void }

/**
 * `to` for every image but the one on screen: an image with shape or color
 * edits, which a new trace discards, changes only once you say so; the rest
 * change at once.
 */
export function cardForAll({ items, current, setItems, setPending }: Many, from: MakeCard, to: MakeCard, sticker: Edits['sticker']) {
  const { change, edited } = cardPlan(items.filter((i) => i.key !== current), from, to, sticker)
  setItems((list) => list.map((i) => (i.key === current || edited.has(i.key) ? i : change(i, false))))
  if (!edited.size) return
  const run = () => setItems((list) => list.map((i) => (edited.has(i.key) ? change(i, true) : i)))
  const them = edited.size === 1 ? 'it' : 'them'
  setPending({ title: 'Trace again and discard edits?', message: `${edited.size === 1 ? 'One other image has' : `${edited.size} other images have`} shape or color edits. ${to.label} traces ${them} again with its settings, which discards those edits; Keep editing leaves ${them} as ${edited.size === 1 ? 'it is' : 'they are'}. This can’t be undone.`, confirm: 'Discard and trace again', run })
}

/** The look and settings on screen for every other image: each is traced again, after asking if any have edits to lose. */
export function lookForAll({ items, current, setItems, setPending }: Many, settings: Settings) {
  const edited = items.filter((i) => i.key !== current && i.edits && hasShapeEdits(i.edits)).length
  const look = { ...settings, merge: {} }
  const run = () => setItems((list) => list.map((i) => (i.key === current ? i : { ...retrace(i, look), edits: i.edits && { ...i.edits, doc: null, inks: NO_INKS } })))
  if (edited) setPending({ title: 'Use this look for all?', message: `${edited === 1 ? 'One image has' : `${edited} images have`} shape or color edits, which a new look discards. This can’t be undone.`, confirm: 'Use it for all', run })
  else run()
}

/** What taking an image out needs besides `Many`: the set and the image on screen as they are when it runs, its edits now, and the way to end the set or open another. */
export type Out = Many & { now: () => SetItem[]; screen: () => string | null; edits: Edits; clear: () => void; open: (it: SetItem, keep: boolean) => void }

/** Take an image out of the set, after asking if it has edits; the one on screen hands over to its neighbor. One left ends the set. */
export function takeOut({ items, current, setItems, setPending, now, screen, edits, clear, open }: Out, key: string) {
  const it = items.find((i) => i.key === key)
  if (!it) return
  const run = () => {
    const next = key === screen() ? neighbor(now(), key) : undefined
    const rest = now().filter((i) => i.key !== key)
    if (rest.length > 1) setItems(() => rest)
    else clear()
    if (next) open(next, rest.length > 1)
  }
  const own = key === current ? edits : it.edits
  if (own && hasEdits(own)) setPending({ title: 'Take it out of the set?', message: `The edits to ${it.title ?? it.file.name} go with it. This can’t be undone.`, confirm: 'Take it out', run })
  else run()
}
