/**
 * Jobs the site's use-case pages send people here for (/app/?guide=cricut).
 * Each sets the app up for that job: a look to start on when the job wants
 * one, settings that suit it and a sticker if it's one; its Make card
 * (make/cards.ts) picks the download. Every one is an ordinary setting, so
 * nothing is lost by changing them.
 */
import { type PresetId, type Settings } from '../engine/presets'
import { speckChoices } from './guide'
import { MARGINS, STICKER_DEFAULTS, type StickerSettings } from './sticker'

export type UseId = 'cricut' | 'sticker' | 'laser' | 'stencil' | 'plotter' | 'screen-print' | 'blurry-logo' | 'logo'

export type Use = {
  id: UseId
  /** Shown at the top of the panel: "Set up for Cricut and Silhouette". */
  title: string
  /** One line on what the setup does, so the choices made for you aren't a mystery. */
  note: string
  /** The look to start on, given the app's own guess; the guess itself if it suits the job. */
  look: (guess: PresetId) => PresetId
  /** Settings over the look's preset (and the best settings, lib/guide arrivalSettings). */
  settings: (preset: PresetId) => Partial<Settings>
  /** The sticker it opens with, or null. */
  sticker: StickerSettings | null
}

/**
 * Tidy up's "Tidier": weeding, burning or printing a speck is fiddly for nothing. Flat color too, whatever the look:
 * Gradients off where a look has them on, and Logo and Poster told not to turn them on for a shaded image.
 */
const tidier = (preset: PresetId): Partial<Settings> => ({ speckle: speckChoices(preset)[2].value, gradients: false, autoGradients: false })
/**
 * Tiled shapes for a machine that cuts or draws each shape's outline. Cut out, a shape runs on whole under the
 * shapes painted on it, so its outline is the outer edge of all of them: its piece would take in theirs, and the
 * beam or pen would go round their edges again. Tiled, each shape is just what shows of it, and the pieces fit
 * together side by side. Only the looks that offer Tiled (Logo, Illustration, Outline art): a photo's shapes
 * tile already, and line art and centerline are one ink.
 */
const tiled = (preset: PresetId): Partial<Settings> => (preset === 'logo' || preset === 'illustration' || preset === 'outline' ? { shapes: 'tiled' } : {})
/** A photo stays a photo; anything else is cut or printed as flat color. */
const flat = (guess: PresetId): PresetId => (guess === 'photo' || guess === 'lineart' ? guess : 'logo')

export const USES: Use[] = [
  {
    id: 'cricut',
    title: 'Set up for Cricut and Silhouette',
    note: 'Flat colors with tiny specks tidied away, so every piece is big enough to weed, and a layers zip with one file per color.',
    look: flat,
    settings: tidier,
    sticker: null,
  },
  {
    id: 'sticker',
    title: 'Set up for a sticker',
    note: 'A white backing that follows the art, with a cut line for Cricut, Silhouette or a print shop.',
    look: (guess) => guess,
    settings: () => ({}),
    sticker: { ...STICKER_DEFAULTS, margin: MARGINS.medium, cutLine: true },
  },
  {
    id: 'laser',
    title: 'Set up for laser cutting and engraving',
    note: 'Closed outlines for pieces that fit together side by side, with tiny specks tidied away, and a DXF download as well as SVG.',
    look: flat,
    settings: (preset) => ({ ...tidier(preset), ...tiled(preset) }),
    sticker: null,
  },
  {
    id: 'stencil',
    title: 'Set up for a stencil',
    note: 'Two colors, with tiny specks tidied away, and the dark parts cut out of a sheet with bridges that keep the middles of letters like O and A from falling out.',
    look: flat,
    // Laser cut's tidy, tiled pieces, in two colors: what is cut and what is left. A photo's shapes cut out, not stacked.
    settings: (preset) => ({ ...tidier(preset), ...tiled(preset), colors: 2, ...(preset === 'photo' ? { shapes: 'cutout' as const } : {}) }),
    sticker: null,
  },
  {
    id: 'plotter',
    title: 'Set up for a pen plotter',
    note: 'Single-line strokes, so the pen draws each line once down its middle.',
    look: () => 'centerline',
    // Centerline draws strokes; a look in color picked instead draws its shapes tiled, each just what shows.
    settings: tiled,
    sticker: null,
  },
  {
    id: 'screen-print',
    title: 'Set up for screen printing',
    note: 'Flat colors with tiny specks tidied away, and a layers zip with one file per color for your films. Each color is a screen, so use as few as look right.',
    look: flat,
    settings: tidier,
    sticker: null,
  },
  {
    id: 'blurry-logo',
    title: 'Set up for a blurry logo',
    note: 'Flat colors with Remove blur, so soft edges come back sharp, and lettering set in the closest font.',
    look: (guess) => (guess === 'lineart' ? guess : 'logo'),
    // Remove blur is on for every image from the site already; kept so this job says it outright. Its lettering is set in a font.
    settings: () => ({ deblur: true, recogniseText: true }),
    sticker: null,
  },
  {
    id: 'logo',
    title: 'Set up for a logo',
    note: 'Flat colors whose shapes share their edges, so the SVG is small and clean, ready for print, the web or a cutter.',
    look: (guess) => (guess === 'lineart' ? guess : 'logo'),
    settings: () => ({}),
    sticker: null,
  },
]

/** The use a `?guide=` value names, or null for a plain `?guide` (or one this version doesn't know). */
export const findUse = (value: string | null): Use | null => USES.find((u) => u.id === value) ?? null
