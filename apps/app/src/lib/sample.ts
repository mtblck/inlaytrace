/**
 * Samples to try the tool on without hunting for a file, picked from a grid
 * (components/SamplePicker): four images, one per kind of art, each opening
 * on the look that suits it, and a small badge.
 *
 * The badge is drawn here, then rasterized and JPEG-compressed, so it arrives
 * with the same soft edges and compression noise as a real downloaded logo.
 * Tracing a pristine raster would make every preset look better than it will
 * on the user's own images. `npm run score`, `site:assets` and `verify` trace
 * it too (the scripts read ART from this file).
 */
import type { PresetId, Settings } from '../engine/presets'

const ART = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#f3ede1"/>
  <circle cx="200" cy="200" r="168" fill="#1f3b4d"/>
  <circle cx="200" cy="200" r="150" fill="none" stroke="#f3ede1" stroke-width="5"/>
  <circle cx="268" cy="142" r="42" fill="#e9a23b"/>
  <path d="M52 268 L140 158 L196 222 L244 170 L348 268 Q300 330 200 344 Q100 330 52 268Z" fill="#d9542b"/>
  <path d="M140 158 L118 186 L140 178 L156 196 Z M244 170 L226 192 L246 186 L262 202 Z" fill="#f3ede1"/>
  <path d="M70 290 Q200 250 330 290 Q300 332 200 344 Q100 332 70 290Z" fill="#2d6a4f"/>
  <path d="M120 312 Q200 290 280 312" fill="none" stroke="#f3ede1" stroke-width="5" stroke-linecap="round"/>
</svg>`

export type Sample = {
  /** The name it opens as: shown in the app and given to downloads. */
  name: string
  title: string
  /** What it shows off, in a few words. */
  shows: string
  look: PresetId
  /** Settings over the look's preset. */
  settings?: Partial<Settings>
  /** The full image and a small square for the picker, under the app's base; none for the badge, which is drawn here. */
  src?: string
  thumb?: string
}

const base = `${import.meta.env.BASE_URL}samples/`
const photo = (id: string) => ({ src: `${base}${id}.webp`, thumb: `${base}${id}-thumb.webp` })

/**
 * In the picker's order. Images resized from 2–3 K originals: 1,400–1,600 px on the long side, WebP.
 * The pumpkin poster starts with Trace at 2× on, which Outline art doesn't by default (lib/guide
 * FINE_BY_DEFAULT): at 1× the cider-stand man's eyes are about 1.2 px, under the tracer's 1.5 px
 * dot floor, and are lost; at 2× every face mark on the poster is drawn.
 */
export const SAMPLES: Sample[] = [
  { name: 'sample-cardinal', title: 'Cardinal in snow', shows: 'A photo, in bands of color', look: 'photo', ...photo('cardinal') },
  { name: 'sample-blue-jay', title: 'Blue jay', shows: 'Flat colors, crisp edges', look: 'logo', ...photo('blue-jay') },
  { name: 'sample-night-window', title: 'Night window', shows: 'Soft gradients and glow', look: 'illustration', ...photo('night-window') },
  { name: 'sample-pumpkin-patch', title: 'Pumpkin patch poster', shows: 'Fine detail, text set in fonts', look: 'outline', settings: { recogniseText: true, fineDetail: true }, ...photo('pumpkin-patch') },
]

/** The sample opened under this name, if it is one of the four images. */
export const sampleNamed = (name: string | null) => SAMPLES.find((s) => s.name === name)

/** The badge's name as opened. */
export const SAMPLE_NAME = 'sample-badge'

export const BADGE: Sample = { name: SAMPLE_NAME, title: 'Simple badge', shows: 'Five flat colors, fast', look: 'logo' }

/**
 * The guided trace's guess for an image: a sample's own look, which a job
 * from a use-case page still has its say over; otherwise the job's pick, if any.
 */
export function guessWith(sampleLook: PresetId | null, job?: (guess: PresetId) => PresetId): ((guess: PresetId) => PresetId) | undefined {
  if (!sampleLook) return job
  return () => (job ? job(sampleLook) : sampleLook)
}

/** Whether an image opened under this name is one of the samples: it isn't counted as "traced". */
export const isSample = (name: string) => name === SAMPLE_NAME || SAMPLES.some((s) => s.name === name)

/** The sample's image, as the app opens a file. */
export async function sampleFile(sample: Sample): Promise<Blob> {
  if (!sample.src) return sampleImage()
  // Offline, a sample never opened before isn't cached yet (the service worker keeps it after its first use).
  const res = await fetch(sample.src).catch(() => {
    throw new Error('This sample needs a connection the first time you open it.')
  })
  if (!res.ok) throw new Error(`The sample could not be loaded (${res.status}).`)
  const blob = await res.blob()
  // Typed by its name, whatever the server said: the app opens only image types.
  return blob.type === 'image/webp' ? blob : new Blob([blob], { type: 'image/webp' })
}

/** The badge, rasterized at `size` px. */
async function sampleImage(size = 640): Promise<Blob> {
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ART)}`
  await img.decode()
  const canvas = new OffscreenCanvas(size, size)
  canvas.getContext('2d')!.drawImage(img, 0, 0, size, size)
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 })
}
