/**
 * The guided trace (components/Guide.tsx): looks named by what they make
 * rather than by preset, a best guess between them, and the few plain choices
 * each look offers, every one of them an existing setting so nothing is lost
 * moving to the full app.
 */
import { maxTraceEdge, presetById, settingsFor, smoothingFor, type PresetId, type Settings } from '../engine/presets'
import { looksInky } from 'inlaytrace/experimental'
import { fineCap, UPSCALE_BELOW } from './image'

export type Look = { id: PresetId; title: string; hint: string }

/** The looks the guide shows first. */
export const LOOKS: Look[] = [
  { id: 'logo', title: 'Flat colors', hint: 'A few solid colors with crisp edges. Logos, icons, stickers.' },
  { id: 'illustration', title: 'Smooth colors', hint: 'More colors and softer curves. Cartoons and drawings.' },
  { id: 'outline', title: 'Colors with outlines', hint: 'Smooth colors, with drawn outlines kept as lines you can edit. Comics, coloring pages.' },
  { id: 'lineart', title: 'Black lines', hint: 'One color of ink. Sketches, scans, tattoo flash, stamps.' },
  { id: 'photo', title: 'Photo bands', hint: 'Photos flattened into bands of color, like a screen print.' },
]

/** Under "More looks". */
export const MORE_LOOKS: Look[] = [
  { id: 'centerline', title: 'Single-line strokes', hint: 'One stroke down the middle of each line, for pen plotters and engraving.' },
  { id: 'pixel', title: 'Pixel art', hint: 'Every pixel a square, nothing smoothed.' },
]

/** The look a preset belongs to (one each). */
export const lookOf = (preset: PresetId): Look => [...LOOKS, ...MORE_LOOKS].find((l) => l.id === preset) ?? LOOKS[0]

/** The full app's name for a look's preset, so the guide points back to it ("Logo preset"). */
export const presetNameOf = (look: Look) => presetById(look.id).label

/**
 * The look to start on: Photo bands for a photo, Smooth colors for a drawing
 * in many colors (a film poster, a detailed cartoon: as Flat colors its small
 * shapes came out hard-edged), Black lines for ink on paper (the package's
 * `looksInky`, on a small copy), otherwise Flat colors. The package's
 * `guessPreset` makes the same guess from the pixels alone; the app's check
 * (lib/image `manyColored`) also knows an opened SVG.
 */
export function guessLook(rgba: ArrayLike<number>, many: 'photo' | 'drawing' | null, width?: number): PresetId {
  if (many) return many === 'photo' ? 'photo' : 'illustration'
  return looksInky(rgba, width) ? 'lineart' : 'logo'
}

/** A three-way choice over one setting. `value` reads which option the settings are on (the nearest). */
export type Choice<T> = { label: string; value: T }

const nearest = (options: Choice<number>[], v: number) => options.reduce((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a))

/** Edges: the fitting tolerance, from ±0.5 px to the preset's own, to a smooth ±1.75 px. */
export function edgeChoices(preset: PresetId): Choice<number>[] {
  const own = presetById(preset).defaults.smoothing
  return [
    { label: 'Sharp', value: Math.min(own, smoothingFor(0.5)) },
    { label: 'Balanced', value: own },
    { label: 'Smooth', value: Math.max(own, smoothingFor(1.75)) },
  ]
}

/** Tiny bits: keep every speck, the preset's own tidying, or tidier still. */
export function speckChoices(preset: PresetId): Choice<number>[] {
  const own = presetById(preset).defaults.speckle
  return [
    { label: 'Keep', value: 0 },
    { label: 'Tidy', value: Math.max(1, own) },
    { label: 'Tidier', value: Math.max(8, Math.round(own * 2.5)) },
  ]
}

/** Line art's ink: only the darkest lines, the image's own split, or faint pencil too. */
export const INK_CHOICES: Choice<number | 'auto'>[] = [
  { label: 'Darkest only', value: 90 },
  { label: 'Auto', value: 'auto' },
  { label: 'Faint lines too', value: 170 },
]

export const chosenEdge = (s: Settings) => nearest(edgeChoices(s.preset), s.smoothing)
export const chosenSpeck = (s: Settings) => nearest(speckChoices(s.preset), s.speckle)
export function chosenInk(s: Settings): Choice<number | 'auto'> | null {
  if (s.threshold === 'auto') return INK_CHOICES[1]
  if (typeof s.threshold !== 'number') return null
  return s.threshold < 128 ? INK_CHOICES[0] : INK_CHOICES[2]
}

/**
 * The looks the guide traces at 2× by default, where it pays. Line art gains
 * most (PerfectVector's lemon: 96.75 to 97.96% within 32 levels, thin lines
 * 72 to 82%) and Logo keeps small marks. Illustration joined them in Dec 2026,
 * at 3–4× the time and 2–3× the bytes: a film poster's face (eyes, brows, the
 * outline round a mouth) only comes out right at 2×, and the canvas now says
 * what the tracer is doing meanwhile (lib/traceLines). Outline art and Poster
 * cost the same (Poster up to 8× the bytes) for little or nothing at normal
 * size (Outline art: on the benchmark and the feature card no gain at all),
 * and Pixel art is never enlarged. Each still offers the switch; the pumpkin
 * sample starts with it on (lib/sample, through `bestSettings`'s `own`).
 */
export const FINE_BY_DEFAULT: ReadonlySet<PresetId> = new Set(['logo', 'lineart', 'illustration'])

/**
 * Trace at 2× for a preset chosen with these settings: its own default
 * (FINE_BY_DEFAULT) while the guide set it, as set once it's been touched.
 */
export const fineFor = (s: Pick<Settings, 'fineDetail' | 'autoFine'>, id: PresetId) => (s.autoFine ? FINE_BY_DEFAULT.has(id) : s.fineDetail)

/**
 * What the guide turns on for an image opened in it on look `id`: whatever
 * makes the best artwork, since a beginner won't know to look for it. Each is
 * a no-op where it doesn't apply (Remove blur and Keep painted outlines outside
 * the color looks, text outside the looks that set it), so they carry across
 * looks as they are. Trace at 2× applies from 512 px up to the raised size cap
 * (FINE_EDGE), in the looks where it pays (`autoFine`: it follows the look
 * until touched); below 512 px the AI upscale does that job.
 *
 * `own`: a sample's own settings. One that asks for Trace at 2× (the pumpkin
 * poster, whose 1.2 px eyes are lost at 1× in Outline art) gets it wherever it
 * applies, as if switched on by hand, so it holds in every look's card and
 * after picking another look; the rest of `own` is the full app's.
 */
export function bestSettings(longEdge: number, id: PresetId, own?: Partial<Settings>): Pick<Settings, 'deblur' | 'keepOutlines' | 'recogniseText' | 'aiUpscale' | 'fineDetail' | 'autoFine'> {
  const finer = longEdge >= UPSCALE_BELOW && longEdge < fineCap(maxTraceEdge('logo'))
  const fine = finer && !!own?.fineDetail
  return {
    deblur: true,
    keepOutlines: true,
    recogniseText: true,
    aiUpscale: longEdge < UPSCALE_BELOW,
    fineDetail: fine || (finer && FINE_BY_DEFAULT.has(id)),
    autoFine: finer && !fine,
  }
}

/** The tracer-side settings a Look card's full-size trace uses with its preset (bestSettings, or the app's own). */
export type PreviewExtras = Pick<Settings, 'deblur' | 'keepOutlines' | 'fineDetail' | 'autoFine'>

/**
 * The settings each look's preview traces with, as choosing it would set them.
 * `extras` adds Remove blur, Keep painted outlines and Trace at 2× (as `fineFor` gives it for the look), so the
 * full-size card shows the trace Tidy up will start on, short of the AI steps
 * (upscaling, text), which the cards don't run: they take a model download.
 * `color`: the image is in color, so the ink looks keep Lines only.
 */
export function previewSettings(id: PresetId, darkBackground: boolean, extras?: PreviewExtras, color = false): Settings {
  const s = settingsFor(id)
  if (extras) Object.assign(s, { deblur: extras.deblur, keepOutlines: extras.keepOutlines, fineDetail: fineFor(extras, id), autoFine: extras.autoFine })
  if ((id === 'lineart' || id === 'centerline') && darkBackground) s.lightInk = true
  if ((id === 'lineart' || id === 'centerline') && color) s.linesOnly = true
  return s
}

/** Colours the stepper allows. */
export const COLOUR_RANGE = { min: 2, max: 64 }

// ---- Remembered skip ----------------------------------------------------------

const SKIP_KEY = 'inlay:guide-skip'

/** Whether the guide should stay shut when a landing page link asks for it. */
export function guideSkipped(): boolean {
  try {
    return localStorage.getItem(SKIP_KEY) === '1'
  } catch {
    return false
  }
}

export function setGuideSkipped(skip: boolean) {
  try {
    if (skip) localStorage.setItem(SKIP_KEY, '1')
    else localStorage.removeItem(SKIP_KEY)
  } catch {
    /* storage blocked: it asks again next time */
  }
}
