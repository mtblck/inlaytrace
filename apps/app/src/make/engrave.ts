/**
 * The Engrave card's file (make/cards.ts): the opened photo, not the trace,
 * made into something a laser burns in one pass. Dithered styles give a
 * black-and-white PNG at the laser's dots per inch, with that resolution
 * written into the file so laser software opens it at its real size; the
 * halftone styles give an SVG of dots or lines, sized in millimeters. The
 * work is the package's (inlaytrace/experimental: engraveGray, dither,
 * halftone); here are the sizes, the pixels and the file.
 */
import { bitmapToRgba, dither, halftone, MATERIALS, type MaterialName } from 'inlaytrace/experimental'
import type { EngraveOptions, EngraveStyle } from './options'
import { MAX_PNG_PIXELS } from '../lib/save'

export { ENGRAVE_DEFAULTS, type EngraveOptions, type EngraveStyle } from './options'


export const ENGRAVE_STYLES: { id: EngraveStyle; label: string; hint: string }[] = [
  { id: 'floyd-steinberg', label: 'Fine dots', hint: 'Floyd–Steinberg dithering: smooth tones, the usual choice for wood and leather.' },
  { id: 'atkinson', label: 'Crisp dots', hint: 'Atkinson dithering: more contrast and cleaner whites, good on slate and anodized metal.' },
  { id: 'ordered', label: 'Pattern', hint: 'An even crosshatch pattern that hides the laser’s line-to-line wobble.' },
  { id: 'dots', label: 'Halftone dots', hint: 'Round dots that grow with darkness, as an SVG: big enough to see, like newsprint.' },
  { id: 'lines', label: 'Halftone lines', hint: 'Lines that swell with darkness, as an SVG.' },
]


export const isHalftone = (s: EngraveStyle): s is 'dots' | 'lines' => s === 'dots' || s === 'lines'

/** A material's own default: invert where its burn is the light mark. */
export const forMaterial = (o: EngraveOptions, material: MaterialName): EngraveOptions => ({ ...o, material, invert: MATERIALS[material].lightBurn })

/**
 * The dithered file's pixels for a photo `w` × `h`: the width in mm at the dpi, capped so the browser can draw it,
 * and the dpi that gives (lower than asked when capped), so the file still opens at its width in mm.
 */
export function engravePixels(o: Pick<EngraveOptions, 'width' | 'dpi'>, w: number, h: number) {
  const wide = Math.max(1, Math.round((clampNum(o.width, 5, 2000) / 25.4) * clampNum(o.dpi, 50, 1200)))
  let width = wide
  let height = Math.max(1, Math.round((wide * h) / w))
  const over = Math.sqrt((width * height) / MAX_PNG_PIXELS)
  if (over > 1) {
    width = Math.floor(width / over)
    height = Math.floor(height / over)
  }
  return { width, height, capped: over > 1, dpi: (width / clampNum(o.width, 5, 2000)) * 25.4 }
}

/** The photo drawn at `width` × `height`, as pixels. */
export function pixelsAt(bitmap: ImageBitmap, width: number, height: number): ImageData {
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

/** The package's options for a style. A halftone cell in mm becomes image px at `pxPerMm`. */
export function packageOptions(o: EngraveOptions, pxPerMm: number) {
  const gray = { brightness: o.brightness, contrast: o.contrast, invert: o.invert }
  if (isHalftone(o.style)) return { ...gray, shape: o.style === 'dots' ? ('dot' as const) : ('line' as const), cell: clampNum(o.cell, 0.3, 10) * pxPerMm }
  return { ...gray, method: o.style }
}

/**
 * How a halftone is laid out for a photo `w` × `h`: its size in mm, the pixels it is traced at, and
 * the spacing it gets. That is the spacing asked for, unless the grid would pass the package's
 * 400,000 cells, when it is as fine as that allows. The photo is traced at 3 px a cell or more
 * (redrawn larger where it is small), at least 2,400 px across where it is that big, and at most 6,000.
 */
export function halftoneGrid(o: Pick<EngraveOptions, 'width' | 'cell'>, w: number, h: number) {
  const mmW = clampNum(o.width, 5, 2000)
  const mmH = (mmW * h) / w
  const asked = clampNum(o.cell, 0.3, 10)
  let cell = Math.max(asked, Math.sqrt((mmW * mmH) / 400_000))
  const long = Math.max(w, h)
  const want = Math.max(Math.min(long, 2400), Math.ceil((3 * Math.max(mmW, mmH)) / cell))
  const s = Math.min(want, 6000) / long
  const pw = Math.max(1, Math.round(w * s))
  const ph = Math.max(1, Math.round(h * s))
  const pxPerMm = pw / mmW
  // The package draws no cell under 2 px.
  cell = Math.max(cell, 2 / pxPerMm)
  return { mmW, mmH, pw, ph, pxPerMm, cell, changed: cell > asked * 1.01 }
}

/** A halftone's paths as an SVG sized in mm, its viewBox the pixels it was traced at. */
export function halftoneSvg(paths: { d: string }[], g: Pick<ReturnType<typeof halftoneGrid>, 'mmW' | 'mmH' | 'pw' | 'ph'>): string {
  const body = paths.map((p) => `<path d="${p.d}" fill="#000000"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${mm(g.mmW)}mm" height="${mm(g.mmH)}mm" viewBox="0 0 ${g.pw} ${g.ph}">${body}</svg>`
}

/** The engraving as a file, named after the photo. */
export async function engraveFile(bitmap: ImageBitmap, o: EngraveOptions, name: string): Promise<{ blob: Blob; name: string }> {
  const w = bitmap.width
  const h = bitmap.height
  if (isHalftone(o.style)) {
    const g = halftoneGrid(o, w, h)
    const result = halftone(pixelsAt(bitmap, g.pw, g.ph), packageOptions({ ...o, cell: g.cell }, g.pxPerMm))
    return { blob: new Blob([halftoneSvg(result.paths, g)], { type: 'image/svg+xml' }), name: `${name}-engrave.svg` }
  }
  const { width, height, dpi } = engravePixels(o, w, h)
  const bits = dither(pixelsAt(bitmap, width, height), packageOptions(o, 0))
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(bitmapToRgba(bits, '#000000', '#ffffff') as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0)
  const png = await canvas.convertToBlob({ type: 'image/png' })
  return { blob: new Blob([withDpi(new Uint8Array(await png.arrayBuffer()), dpi)], { type: 'image/png' }), name: `${name}-engrave.png` }
}

/**
 * A PNG with its resolution written in (a pHYs chunk, pixels per meter), so
 * LightBurn and other laser software open it at its real size, not at 72 or 96 dpi.
 * Any pHYs chunk it had is replaced; anything that isn't a PNG comes back as it was.
 */
export function withDpi(png: Uint8Array<ArrayBuffer>, dpi: number): Uint8Array<ArrayBuffer> {
  const SIG = [137, 80, 78, 71, 13, 10, 26, 10]
  if (png.length < 33 || SIG.some((b, i) => png[i] !== b)) return png
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const ppm = Math.round(dpi / 0.0254)
  const chunk = new Uint8Array(21)
  const c = new DataView(chunk.buffer)
  c.setUint32(0, 9)
  chunk.set([112, 72, 89, 115], 4) // pHYs
  c.setUint32(8, ppm)
  c.setUint32(12, ppm)
  chunk[16] = 1 // the unit is the meter
  c.setUint32(17, crc32(chunk.subarray(4, 17)))
  // Copied chunk by chunk, an old pHYs left out and the new one put straight after IHDR.
  const parts: Uint8Array[] = [png.subarray(0, 8)]
  let at = 8
  while (at + 12 <= png.length) {
    const len = view.getUint32(at)
    const end = at + 12 + len
    if (end > png.length) return png
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    if (type !== 'pHYs') parts.push(png.subarray(at, end))
    if (type === 'IHDR') parts.push(chunk)
    at = end
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

let table: Uint32Array | null = null
function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const mm = (v: number) => String(Math.round(v * 100) / 100)
/** A typed number held to a range; an empty field's NaN is the low end. */
export const clampNum = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo)
