/**
 * The Make card for a set's images (ADR 0019): what the set's Download names,
 * and the settings an image off screen moves to when another card is picked.
 * Loads with the set's strip and at a card picked in a set.
 */
import { settingsFor, type Settings } from '../engine/presets'
import { NO_INKS } from '../lib/doc'
import { hasShapeEdits, type Edits } from '../lib/edits'
import { retrace, type SetItem } from '../lib/imageSet'
import { withCard, type MakeCard, type MakeCardId } from './cards'
import type { Pending } from '../state/useOpening'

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
  setPending({ message: `${edited.size === 1 ? 'One other image has' : `${edited.size} other images have`} shape or color edits. ${to.label} traces ${them} again with its settings, which discards those edits; Keep editing leaves ${them} as ${edited.size === 1 ? 'it is' : 'they are'}. This can’t be undone.`, confirm: 'Discard and trace again', run })
}

/** The look and settings on screen for every other image: each is traced again, after asking if any have edits to lose. */
export function lookForAll({ items, current, setItems, setPending }: Many, settings: Settings) {
  const edited = items.filter((i) => i.key !== current && i.edits && hasShapeEdits(i.edits)).length
  const look = { ...settings, merge: {} }
  const run = () => setItems((list) => list.map((i) => (i.key === current ? i : { ...retrace(i, look), edits: i.edits && { ...i.edits, doc: null, inks: NO_INKS } })))
  if (edited) setPending({ message: `${edited === 1 ? 'One image has' : `${edited} images have`} shape or color edits, which a new look discards. This can’t be undone.`, confirm: 'Use it for all', run })
  else run()
}
