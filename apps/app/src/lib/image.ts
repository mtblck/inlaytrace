/**
 * Getting pixels out of whatever the user dropped.
 *
 * Tracing time grows with pixel count (a 4 MP poster took ~7 s in testing,
 * the same image at 2048 px about a quarter of that), so large images are
 * scaled down before tracing. The SVG is then emitted at the traced size; it is
 * a vector, so its display size is free to change afterwards.
 */
import { inColor, isPhotograph, looksLikePhoto as photoPixels } from 'inlaytrace/experimental'
import type { OutsideChoice, SvgImport } from './svgImport'

export type Source = {
  name: string
  /** Object URL of the original file, for the "before" side of the comparison. */
  url: string
  originalWidth: number
  originalHeight: number
  bitmap: ImageBitmap
  /** An SVG opened to edit: its shapes, and what it couldn't keep. The bitmap is it drawn, for comparing. */
  svg?: SvgImport
}

/** `upscale` is the factor applied before tracing (1 = none). */
export type Pixels = { rgba: Uint8ClampedArray; width: number; height: number; upscale: number }

/**
 * Sources whose long edge is below UPSCALE_BELOW are upscaled to UPSCALE_TO
 * before tracing. A 146×156 logo has 2–3 px features, and VTracer faithfully
 * follows their pixel steps; upscaled with smoothing and a light blur the same
 * logo traced to clean curves with every slit and tooth intact (README, "Small
 * images"). The 640 px sample badge already traced to 0.93% wrong pixels at
 * native size, so mid-size images are left alone rather than paying 2.5× the
 * pixels for nothing.
 */
export const UPSCALE_BELOW = 512
const UPSCALE_TO = 1024
const MAX_UPSCALE = 8
/**
 * Fine detail: larger images traced at up to this many times their size. On a
 * painted 820 × 1162 poster, eyes, brows and mouths are 1 px lines that the
 * tracer drops as specks at native size and keeps at 2×, for about 2.5× the
 * time and 3× the file. Across eight images (Dec 2026) it took 3–4× the time
 * and 2–3× the file in Logo and Illustration, Poster's 3–8×, and paid at
 * normal size mostly in Line art and Logo: the guide turned it on for those
 * only, and since 17 Dec 2026 for Illustration too, whose painted faces need it (lib/guide FINE_BY_DEFAULT).
 */
const FINE_SCALE = 2
/**
 * And up to this long an edge, past the size other traces stop at. Capped at the usual 2048 px, a
 * 1073 × 1600 poster was enlarged only 1.28×: its hay riders' faces are 17 px wide, their eyes came
 * to 3 by 2 px and traced as slivers or not at all. At a full 2× the eyes, brows and mouths are drawn,
 * for about three times the time (37 s against 13 s) and a file nearly twice the size.
 */
export const FINE_EDGE = 3200

/** The long edge fine detail raises the trace's size cap to (never lowers it: pixel art's is higher). */
export const fineCap = (maxEdge: number) => Math.max(maxEdge, FINE_EDGE)

/**
 * Whether fine detail changes how this image is traced: 512 px or more, and either room under the raised
 * size cap to enlarge it, or a cap fine detail raises (a 4000 px photo traces at 3200 px with it, 2048 without).
 */
export const canTraceFiner = (source: Source, maxEdge: number) => {
  const long = Math.max(source.bitmap.width, source.bitmap.height)
  return long >= UPSCALE_BELOW && (long < fineCap(maxEdge) || maxEdge < FINE_EDGE)
}

/** What opens. AVIF and HEIC only where the browser itself reads them (HEIC: Safari); TIFF through tiff.ts. */
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/svg+xml', 'image/avif', 'image/heic', 'image/heif', 'image/tiff']
/** The endings of the kinds many systems have no type for: they give the file none. */
const ENDINGS: Record<string, string> = { svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', hif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff' }
/** For a file input's `accept`: the types, and the newer kinds' endings, for a file dialog that doesn't know their types. */
export const ACCEPTED = [...TYPES, '.avif', '.heic', '.heif', '.tif', '.tiff']

/** The file with its type, from its name's ending where the system gave none: a saved session keeps its name without one. */
export function typed(file: Blob, name: string): Blob {
  const type = file.type || ENDINGS[/\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '']
  return !type || type === file.type ? file : file.slice(0, file.size, type)
}

/** A file's kind in plain words, for an error: "a text file", not "text/plain". */
function kindOf(type: string) {
  if (!type) return 'a file of an unknown kind'
  if (type === 'application/pdf') return 'a PDF'
  if (type === 'application/zip' || type === 'application/x-zip-compressed') return 'a zip file'
  const top = type.split('/')[0]
  if (top === 'text') return 'a text file'
  if (top === 'video') return 'a video'
  if (top === 'audio') return 'a sound file'
  if (top === 'image') return `an image kind Inlay can’t open (${type.slice(6).toUpperCase()})`
  return `a ${type} file`
}

/** Why this file can't be opened, or null when it may be: checked before anything is discarded for it. */
export function cannotOpen(given: Blob, name = 'image'): string | null {
  const { type } = typed(given, name)
  return type === 'image/svg+xml' || TYPES.includes(type) ? null : `That’s ${kindOf(type)}. Open a PNG, JPG, WebP, AVIF, HEIC, TIFF, GIF, BMP or SVG.`
}

/** `outside`: for an SVG, what to do with shapes outside its artboard (asked once it has opened). */
export async function loadSource(given: Blob, name = 'image', outside?: OutsideChoice): Promise<Source> {
  const file = typed(given, name)
  const { type } = file
  if (type === 'image/svg+xml') return loadSvg(file, name, outside)
  const refused = cannotOpen(file, name)
  if (refused) throw new Error(refused)
  if (type === 'image/tiff') return loadTiff(file, name)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    if (type === 'image/heic' || type === 'image/heif')
      throw new Error('This browser can’t open HEIC photos. Open Inlay in Safari, or save the photo as a JPG first (on a Mac: open it in Preview, then File > Export).')
    if (type === 'image/avif') throw new Error('This browser could not open that AVIF. Try a newer browser, or save the image as a PNG or JPG.')
    throw new Error('That image could not be read. It may be damaged or in an unsupported format.')
  }
  return {
    name: baseName(name),
    url: URL.createObjectURL(file),
    originalWidth: bitmap.width,
    originalHeight: bitmap.height,
    bitmap,
  }
}

/** A TIFF, read by tiff.ts, and from here on a PNG: the "before" side is an <img>, which most browsers show no TIFF in. */
async function loadTiff(file: Blob, name: string): Promise<Source> {
  const { readTiff } = await import('./tiff')
  const { rgba, width, height } = readTiff(await file.arrayBuffer())
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(rgba, width, height), 0, 0)
  const png = await canvas.convertToBlob({ type: 'image/png' })
  return { name: baseName(name), url: URL.createObjectURL(png), originalWidth: width, originalHeight: height, bitmap: await createImageBitmap(canvas) }
}

/**
 * An SVG to edit. Its shapes are read as data (svgImport.ts); the file itself
 * is only ever drawn as an image, where browsers run no scripts and load
 * nothing else, for the "before" side and the eyedropper.
 */
async function loadSvg(file: Blob, name: string, outside?: OutsideChoice): Promise<Source> {
  const text = await file.text()
  const { importSvg } = await import('./svgImport')
  const svg = importSvg(text, outside)
  if (!svg.trace.paths.length) throw new Error(`That SVG has no shapes this can edit${svg.notes.length ? ` (it has ${svg.notes.join(', ')})` : ''}.`)
  const { width, height } = svg.trace
  const url = URL.createObjectURL(new Blob([svg.grown ? grownPicture(text, svg.grown, width, height) : text], { type: 'image/svg+xml' }))
  // Drawn at least 1024 px on its long edge, so the eyedropper has real pixels.
  const scale = Math.max(1, 1024 / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const canvas = new OffscreenCanvas(w, h)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
  } catch {
    // Some SVGs won't draw as an image (no size, or an error); the shapes still open.
  }
  return { name: baseName(name), url, originalWidth: width, originalHeight: height, bitmap: await createImageBitmap(canvas), svg }
}

/**
 * The original as drawn on an artboard grown round shapes outside it: the
 * file, as an image, placed where its own artboard now sits. Still only ever
 * shown as an image, so nothing in it runs. Every number here is our own.
 */
function grownPicture(text: string, art: { x: number; y: number; width: number; height: number }, width: number, height: number): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  const n = (v: number) => String(Math.round(v * 1000) / 1000)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" width="${n(width)}" height="${n(height)}">` +
    `<image x="${n(art.x)}" y="${n(art.y)}" width="${n(art.width)}" height="${n(art.height)}" preserveAspectRatio="none" href="data:image/svg+xml;base64,${btoa(bin)}"/></svg>`
  )
}

/** How many times its size an image with this long edge is traced at: under 1 for one past the cap. */
export function traceScale(long: number, maxEdge: number, allowUpscale = true, fineDetail = false): number {
  if (allowUpscale && long < UPSCALE_BELOW) return Math.min(MAX_UPSCALE, UPSCALE_TO / long)
  // Fine detail raises the cap to FINE_EDGE: enlarge only below it, shrink only past it.
  if (allowUpscale && fineDetail) {
    const cap = fineCap(maxEdge)
    return long < cap ? Math.min(FINE_SCALE, cap / long) : cap / long
  }
  return Math.min(1, maxEdge / long)
}

export function pixelsOf(source: Source, maxEdge: number, allowUpscale = true, fineDetail = false): Pixels {
  const long = Math.max(source.bitmap.width, source.bitmap.height)
  const scale = traceScale(long, maxEdge, allowUpscale, fineDetail)
  const small = allowUpscale && long < UPSCALE_BELOW
  const width = Math.max(1, Math.round(source.bitmap.width * scale))
  const height = Math.max(1, Math.round(source.bitmap.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  // Pixel art must stay hard-edged; everything else is smoothed when resized.
  ctx.imageSmoothingEnabled = allowUpscale
  ctx.imageSmoothingQuality = 'high'
  // When upscaling, a blur of half the scale factor melts the stair-steps that
  // smoothing alone leaves on diagonal edges. Browsers without canvas filters
  // ignore this and still get the smoothed upscale.
  // Fine detail skips the blur: it's there to keep the 1 px lines it would soften.
  if (small && scale > 1) ctx.filter = `blur(${(scale / 2).toFixed(1)}px)`
  ctx.drawImage(source.bitmap, 0, 0, width, height)
  return { rgba: ctx.getImageData(0, 0, width, height).data, width, height, upscale: scale > 1 ? scale : 1 }
}

/**
 * Whether the image sits on a dark background, judged by its border pixels.
 * Line art uses this to start in "light on dark" for logos like a white mark
 * on black, so the shapes, not the background, are what get traced.
 */
export function hasDarkBackground(source: Source): boolean {
  const size = 64
  const canvas = new OffscreenCanvas(size, size)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source.bitmap, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)
  let sum = 0
  let n = 0
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (x > 1 && x < size - 2 && y > 1 && y < size - 2) continue
      const i = (y * size + x) * 4
      if (data[i + 3] < 128) continue // transparent border says nothing
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      n++
    }
  return n > 0 && sum / n < 96
}

/**
 * Whether the image is in color (the package's `inColor` on a 64 px copy). Line art and
 * Centerline start on Lines only for an image in color, so its dark areas
 * (shadows, a dark mug) don't come out as solid ink. The guide's look guess
 * (`looksInky`) uses the same test on its own copy.
 */
export function hasColor(source: Source): boolean {
  const size = 64
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source.bitmap, 0, 0, size, size)
  return inColor(ctx.getImageData(0, 0, size, size).data)
}

/**
 * The pixels an image's blur is judged on (`edgeBlur`, in the worker: it
 * takes a tenth of a second and more): the image at the size it is traced
 * at (`maxEdge` at most), never enlarged, since enlarging softens it. Null
 * for an SVG.
 */
export function blurPixels(source: Source, maxEdge: number): { rgba: Uint8ClampedArray; width: number; height: number } | null {
  if (source.svg) return null
  const long = Math.max(source.bitmap.width, source.bitmap.height)
  const k = Math.min(1, maxEdge / long)
  const width = Math.max(1, Math.round(source.bitmap.width * k))
  const height = Math.max(1, Math.round(source.bitmap.height * k))
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source.bitmap, 0, 0, width, height)
  return { rgba: ctx.getImageData(0, 0, width, height).data, width, height }
}
/**
 * An image whose `edgeBlur` is past this many px looks blurred. Crisp art
 * reads 0.3–0.9 px, even as a JPEG; the same art blurred by 2 px reads
 * 1.9–2.3, and a soft photo of a printed logo 5. Photos read 0.9–1.5.
 */
export const BLURRY = 1.6

/**
 * Whether the image looks like a photo, which Poster suits better than the
 * flat-color presets: the package's check (more than 30 colors cover 90% of
 * it) on a 96 px copy, drawn here with the browser's own smoothing. An SVG
 * opened to edit never is.
 */
export function looksLikePhoto(source: Source): boolean {
  if (source.svg) return false
  const long = Math.max(source.bitmap.width, source.bitmap.height)
  const width = Math.max(1, Math.round((source.bitmap.width / long) * 96))
  const height = Math.max(1, Math.round((source.bitmap.height / long) * 96))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source.bitmap, 0, 0, width, height)
  return photoPixels(ctx.getImageData(0, 0, width, height))
}

/** The photograph test reads the middle of the image, this many px across at most and never shrunk: shrinking averages a photo's grain away. */
const KIND_EDGE = 1024
const kinds = new WeakMap<Source, 'photo' | 'drawing' | null>()

/**
 * What a many-colored image is: a `photo` (grain and soft shading, the package's `isPhotograph`), which Poster
 * suits, or a `drawing` (a film poster, a detailed cartoon: flat paint, however many colors), which Illustration
 * does. Null for anything with few colors, and for an SVG opened to edit. Measured once per image.
 */
export function manyColored(source: Source): 'photo' | 'drawing' | null {
  if (kinds.has(source)) return kinds.get(source)!
  let kind: 'photo' | 'drawing' | null = null
  if (looksLikePhoto(source)) {
    const width = Math.min(source.bitmap.width, KIND_EDGE)
    const height = Math.min(source.bitmap.height, KIND_EDGE)
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(source.bitmap, (source.bitmap.width - width) >> 1, (source.bitmap.height - height) >> 1, width, height, 0, 0, width, height)
    const middle = ctx.getImageData(0, 0, width, height)
    // A middle too plain to judge (a photo's clear sky) leaves it a photo, as it was taken for before this test.
    kind = isPhotograph(middle) || !photoPixels(middle) ? 'photo' : 'drawing'
  }
  kinds.set(source, kind)
  return kind
}

export function baseName(name: string) {
  const stem = name.replace(/\.[^.]+$/, '').trim()
  return (stem || 'image').replace(/[^\w.-]+/g, '-').slice(0, 60)
}

/**
 * A name typed in to rename the image, made safe as the start of a file name
 * the way an opened file's is: an image or export extension dropped, anything
 * but letters, digits, `.`, `_` and `-` turned into `-`. Null when nothing is
 * left, so the image keeps its own name.
 */
export function fileTitle(typed: string): string | null {
  const name = typed
    .trim()
    .replace(/\.(svg|png|jpe?g|webp|gif|bmp|avif|heic|pdf|eps|dxf)$/i, '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 60)
    .replace(/[-.]+$/, '')
  return name || null
}

// One full-size copy of the original's pixels per image, made on the first pick.
const pickCache = new WeakMap<ImageBitmap, ImageData>()

/**
 * The original image's colour at (fx, fy), as fractions of its width and
 * height: what the eyedropper picks. Read from the original, never the trace,
 * so it gives back what the artist used. Transparent pixels give null.
 */
export function colourAt(source: Source, fx: number, fy: number): string | null {
  const bm = source.bitmap
  let data = pickCache.get(bm)
  if (!data) {
    const c = new OffscreenCanvas(bm.width, bm.height)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bm, 0, 0)
    data = ctx.getImageData(0, 0, bm.width, bm.height)
    pickCache.set(bm, data)
  }
  const x = Math.min(bm.width - 1, Math.max(0, Math.floor(fx * bm.width)))
  const y = Math.min(bm.height - 1, Math.max(0, Math.floor(fy * bm.height)))
  const i = (y * bm.width + x) * 4
  if (data.data[i + 3] < 128) return null
  return `#${[0, 1, 2].map((k) => data!.data[i + k].toString(16).padStart(2, '0')).join('')}`
}
