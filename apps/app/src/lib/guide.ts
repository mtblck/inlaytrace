/**
 * The guided trace (components/Guide.tsx): looks named by what they make
 * rather than by preset, a best guess between them, and the few plain choices
 * each look offers, every one of them an existing setting so nothing is lost
 * moving to the full app.
 */
import { maxTraceEdge, presetById, settingsFor, smoothingFor, type PresetId, type Settings } from '../engine/presets'
import { UPSCALE_BELOW } from './image'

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
 * Whether an image is ink on paper: almost no pixel has colour, and some are
 * dark: either few, or nearly all of them black. Measured on a small copy
 * (RGBA), transparent pixels left out. A dark gray truck on pale gray (half its
 * pixels dark, few black) is a drawing in gray, not ink: as Black lines it came
 * out a black blot.
 */
export function looksInky(rgba: ArrayLike<number>): boolean {
  let opaque = 0
  let coloured = 0
  let dark = 0
  let black = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    opaque++
    const r = rgba[i]
    const g = rgba[i + 1]
    const b = rgba[i + 2]
    if (Math.max(r, g, b) - Math.min(r, g, b) > 40) coloured++
    const luma = 0.299 * r + 0.587 * g + 0.114 * b
    if (luma < 96) dark++
    if (luma < 32) black++
  }
  // Mostly dark is still ink when the dark is black (a silhouette, a stencil).
  return opaque > 0 && coloured / opaque < 0.03 && dark / opaque > 0.01 && (dark / opaque < 0.35 || black / dark > 0.8)
}

/** The look to start on: Photo bands for a photo, Black lines for ink on paper, otherwise Flat colours. */
export function guessLook(rgba: ArrayLike<number>, photo: boolean): PresetId {
  if (photo) return 'photo'
  return looksInky(rgba) ? 'lineart' : 'logo'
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
 * What the guide turns on for an image opened in it: whatever makes the best
 * artwork, since a beginner won't know to look for it. Each is a no-op where it
 * doesn't apply (Remove blur and Keep painted outlines outside the color looks,
 * text outside the looks that set it), so they carry across looks as they are.
 * Trace at 2× applies from 512 px up to the trace's size cap; below 512 px the
 * AI upscale does that job.
 */
export function bestSettings(longEdge: number): Pick<Settings, 'deblur' | 'keepOutlines' | 'recogniseText' | 'aiUpscale' | 'fineDetail'> {
  return {
    deblur: true,
    keepOutlines: true,
    recogniseText: true,
    aiUpscale: longEdge < UPSCALE_BELOW,
    fineDetail: longEdge >= UPSCALE_BELOW && longEdge < maxTraceEdge('logo'),
  }
}

/** The tracer-side settings a Look card's full-size trace uses with its preset (bestSettings, or the app's own). */
export type PreviewExtras = Pick<Settings, 'deblur' | 'keepOutlines' | 'fineDetail'>

/**
 * The settings each look's preview traces with, as choosing it would set them.
 * `extras` adds Remove blur, Keep painted outlines and Trace at 2×, so the
 * full-size card shows the trace Tidy up will start on, short of the AI steps
 * (upscaling, text), which the cards don't run: they take a model download.
 * `color`: the image is in color, so the ink looks keep Lines only.
 */
export function previewSettings(id: PresetId, darkBackground: boolean, extras?: PreviewExtras, color = false): Settings {
  const s = settingsFor(id)
  if (extras) Object.assign(s, { deblur: extras.deblur, keepOutlines: extras.keepOutlines, fineDetail: extras.fineDetail })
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
