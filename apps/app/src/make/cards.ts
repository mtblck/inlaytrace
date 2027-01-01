/**
 * The Make step's cards (ADR 0016): what the drawing is for. A card lays its
 * settings over the look, labels the header's Download and picks its file, and
 * can draw a preview on the canvas. The settings come from the site's use-case
 * pages (lib/uses.ts), so `?guide=laser` and the Laser cut card tidy and tile
 * the same way (the link also picks a flat look; a card keeps the look picked). A card that adds a feature of its own (Engrave, a tumbler wrap, a 3D print) adds an
 * entry here, with its own options panel in components/make/.
 */
import { settingsFor, type PresetId, type Settings } from '../engine/presets'
import { USES, type UseId } from '../lib/uses'
import type { StickerSettings } from '../lib/sticker'
import type { useExports } from '../state/useExports'
import type { MakeFiles } from '../state/useMakeJobs'

type Exports = ReturnType<typeof useExports> & MakeFiles

export type MakeCardId = 'print' | 'sticker' | 'cricut' | 'laser' | 'stencil' | 'plotter' | 'screen-print' | 'engrave' | 'shading' | 'tumbler' | 'print3d'

export type MakeCard = {
  id: MakeCardId
  label: string
  /** One line under the card's name. */
  blurb: string
  /** Settings it lays over the look, as its use-case page's (lib/uses.ts). */
  settings?: (preset: PresetId) => Partial<Settings>
  /** A look it needs, whatever was picked in Look: a plotter draws single strokes. */
  look?: PresetId
  /** The sticker it turns on; every other card turns the sticker off. */
  sticker?: StickerSettings
  /** The header's Download: its label, and the file it saves. */
  download: { label: string; run: (x: Exports) => Promise<unknown> | void }
  /** What the canvas draws over the drawing while the card is picked: the outlines a laser or plotter follows. */
  preview?: 'outlines'
}

const job = (id: UseId) => USES.find((u) => u.id === id)!

export const MAKE_CARDS: MakeCard[] = [
  { id: 'print', label: 'Print or web', blurb: 'The SVG as it is, for print, the web or another app.', download: { label: 'Download SVG', run: (x) => x.svg() } },
  {
    id: 'sticker',
    label: 'Sticker',
    blurb: job('sticker').note,
    sticker: job('sticker').sticker!,
    download: { label: 'Download sticker SVG', run: (x) => x.svg() },
  },
  { id: 'cricut', label: 'Cricut and Silhouette', blurb: job('cricut').note, settings: job('cricut').settings, download: { label: 'Download layers (.zip)', run: (x) => x.layers() } },
  {
    id: 'laser',
    label: 'Laser cut',
    blurb: 'Outlines for pieces that fit together side by side, with tiny specks tidied away, saved as a cut file: red cut lines, each shared edge cut once, or each piece whole with a kerf.',
    settings: job('laser').settings,
    download: { label: 'Download cut file', run: (x) => x.cut('svg') },
    preview: 'outlines',
  },
  {
    id: 'stencil',
    label: 'Stencil',
    blurb: 'The dark parts cut out of a sheet to paint or spray through, in two colors, with bridges that keep the middles of letters like O and A from falling out.',
    // Laser cut's tidy, tiled pieces, in two colors: what is cut and what is left. A photo's shapes cut out, not stacked.
    settings: (preset) => ({ ...job('laser').settings(preset), colors: 2, ...(preset === 'photo' ? { shapes: 'cutout' as const } : {}) }),
    download: { label: 'Download stencil SVG', run: (x) => x.stencil() },
  },
  { id: 'plotter', label: 'Pen plotter', blurb: job('plotter').note, look: 'centerline', settings: job('plotter').settings, download: { label: 'Download DXF', run: (x) => x.dxf() }, preview: 'outlines' },
  { id: 'screen-print', label: 'Screen print', blurb: job('screen-print').note, settings: job('screen-print').settings, download: { label: 'Download layers (.zip)', run: (x) => x.layers() } },
  {
    id: 'engrave',
    label: 'Engrave a photo',
    blurb: 'The photo itself, not the trace, as dots a laser burns: a PNG at your laser’s dots per inch, or halftone dots or lines as an SVG.',
    download: { label: 'Download engraving', run: (x) => x.engraving() },
  },
  {
    id: 'shading',
    label: 'Plotter shading',
    blurb: 'The photo itself, not the trace, drawn in pen strokes for a plotter: crosshatching, a spiral or one unbroken line, as an SVG sized in mm.',
    download: { label: 'Download plot SVG', run: (x) => x.shading() },
  },
  {
    id: 'tumbler',
    label: 'Tumbler wrap',
    blurb: 'The drawing laid flat for a cup, bent to the cup’s taper so it stands straight once wrapped, with the wrap’s outline to cut along.',
    download: { label: 'Download wrap SVG', run: (x) => x.wrap() },
  },
  {
    id: 'print3d',
    label: '3D print',
    blurb: 'The drawing as a solid to print: each color raised to its own height on a plate, a cookie cutter around its outline, or a keychain, as a 3MF or STL.',
    // Flat colors with specks tidied away, as for Cricut: a speck would print as a pin, and a gradient has no height.
    settings: job('cricut').settings,
    download: { label: 'Download 3D file', run: (x) => x.model() },
  },
]

export const cardById = (id: MakeCardId): MakeCard => MAKE_CARDS.find((c) => c.id === id) ?? MAKE_CARDS[0]

/** The card a use-case page's job opens on: its own, or Print or web for a job that isn't a Make card (a blurry logo). */
export const cardForUse = (id: UseId | undefined): MakeCardId => MAKE_CARDS.find((c) => c.id === id)?.id ?? 'print'

/** The cards that work from the opened photo, not the trace. */
export const fromPhoto = (id: MakeCardId) => id === 'engrave' || id === 'shading'
/** Download is off until there is something to save: the drawing, or for Engrave and Plotter shading the photo itself (the header's and a phone's). */
export const downloadOff = (w: { card: MakeCard; engravable: boolean; exportable: boolean }) => (fromPhoto(w.card.id) ? !w.engravable : !w.exportable)
type MakeView = { docked: boolean; workMode: string; card: MakeCard; jobs: { cutOn: string } }
/** The Engrave card's view is up: the canvas shows the photo engraved (components/make/EngraveStage). */
export const showsEngraving = (w: Omit<MakeView, 'jobs'>) => w.docked && w.workMode === 'sticker' && w.card.id === 'engrave'
/** The Stencil card's view is up: the canvas shows the stencil sheet (components/make/StencilStage). */
export const showsStencil = (w: Omit<MakeView, 'jobs'>) => w.docked && w.workMode === 'sticker' && w.card.id === 'stencil'
/** The Plotter shading card's view is up: the canvas shows the photo in pen strokes (components/make/ShadeStage). */
export const showsShading = (w: Omit<MakeView, 'jobs'>) => w.docked && w.workMode === 'sticker' && w.card.id === 'shading'
/** Laser cut's material preview is up (components/make/CutStage). */
export const showsCut = (w: MakeView) => w.docked && w.workMode === 'sticker' && w.card.id === 'laser' && w.jobs.cutOn !== 'off'
/** A material view stands in for the trace: its views, overlays, history and zoom step aside, and the trace is out of reach. */
export const showsMaterial = (w: MakeView) => showsEngraving(w) || showsShading(w) || showsCut(w) || showsStencil(w)

/** The settings an image of a set gets on `card`: the look it needs, or its own look with the card's settings laid over. */
export function withCard(s: Settings, card: MakeCard): Settings {
  if (card.look) return s.preset === card.look ? { ...s, ...card.settings?.(card.look) } : { ...settingsFor(card.look), ownColors: s.ownColors, useOwnColors: s.useOwnColors, ...card.settings?.(card.look) }
  return { ...s, ...card.settings?.(s.preset) }
}
