/**
 * Jobs the site's use-case pages send people here for (/app/?guide=cricut).
 * Each sets the guided trace up for that job: a look to start on when the
 * job wants one, settings that suit it, the finish to start on and the
 * downloads to offer. Every one is an ordinary setting, so the full app shows
 * the same choices and nothing is lost by changing them.
 */
import { type PresetId, type Settings } from '../engine/presets'
import { speckChoices } from './guide'
import { MARGINS, STICKER_DEFAULTS, type StickerSettings } from './sticker'

export type UseId = 'cricut' | 'sticker' | 'laser' | 'plotter' | 'screen-print' | 'blurry-logo'

/** Downloads the guide's Finish offers beside SVG, PNG and PDF. */
export type ExtraDownload = 'layers' | 'dxf'

export type Use = {
  id: UseId
  /** Shown at the top of the guide: "Set up for Cricut and Silhouette". */
  title: string
  /** The badge on the look it starts on, in place of "Best guess". */
  badge: string
  /** One line on what the setup does, so the choices made for you aren't a mystery. */
  note: string
  /** The look to start on, given the guide's own guess; the guess itself if it suits the job. */
  look: (guess: PresetId) => PresetId
  /** Settings over the look's preset (and the guide's best settings). */
  settings: (preset: PresetId) => Partial<Settings>
  /** The finish Finish starts on: a sticker, or just the SVG (null). */
  sticker: StickerSettings | null
  downloads: ExtraDownload[]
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
    badge: 'Best for cutting vinyl',
    title: 'Set up for Cricut and Silhouette',
    note: 'Flat colors with tiny specks tidied away, so every piece is big enough to weed, and a layers zip with one file per color.',
    look: flat,
    settings: tidier,
    sticker: null,
    downloads: ['layers'],
  },
  {
    id: 'sticker',
    badge: 'Best guess',
    title: 'Set up for a sticker',
    note: 'A white backing that follows the art, with a cut line for Cricut, Silhouette or a print shop.',
    look: (guess) => guess,
    settings: () => ({}),
    sticker: { ...STICKER_DEFAULTS, margin: MARGINS.medium, cutLine: true },
    downloads: [],
  },
  {
    id: 'laser',
    badge: 'Best for a laser',
    title: 'Set up for laser cutting and engraving',
    note: 'Closed outlines for pieces that fit together side by side, with tiny specks tidied away, and a DXF download as well as SVG.',
    look: flat,
    settings: (preset) => ({ ...tidier(preset), ...tiled(preset) }),
    sticker: null,
    downloads: ['dxf'],
  },
  {
    id: 'plotter',
    badge: 'Best for a plotter',
    title: 'Set up for a pen plotter',
    note: 'Single-line strokes, so the pen draws each line once down its middle.',
    look: () => 'centerline',
    // Centerline draws strokes; a look in color picked instead draws its shapes tiled, each just what shows.
    settings: tiled,
    sticker: null,
    downloads: ['dxf'],
  },
  {
    id: 'screen-print',
    badge: 'Best for screens',
    title: 'Set up for screen printing',
    note: 'Flat colors with tiny specks tidied away, and a layers zip with one file per color for your films. Each color is a screen, so use as few as look right.',
    look: flat,
    settings: tidier,
    sticker: null,
    downloads: ['layers'],
  },
  {
    id: 'blurry-logo',
    badge: 'Best for a logo',
    title: 'Set up for a blurry logo',
    note: 'Flat colors with Remove blur, so soft edges come back sharp, and lettering set in the closest font.',
    look: (guess) => (guess === 'lineart' ? guess : 'logo'),
    // The guide already turns Remove blur on for every image; kept so this job says it outright.
    settings: () => ({ deblur: true }),
    sticker: null,
    downloads: [],
  },
]

/** The use a `?guide=` value names, or null for a plain `?guide` (or one this version doesn't know). */
export const findUse = (value: string | null): Use | null => USES.find((u) => u.id === value) ?? null
