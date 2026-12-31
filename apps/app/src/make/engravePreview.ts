/**
 * The Engrave card's preview: the burn drawn on the material's surface
 * (inlaytrace's materialTexture). The materials are approximations, not
 * color matches: real burns depend on the material and the laser's settings.
 */
import { dither, halftone, materialTexture, MATERIALS, type MaterialName } from 'inlaytrace/experimental'
import { clampNum, engravePixels, halftoneGrid, isHalftone, packageOptions, pixelsAt } from './engrave'
import type { EngraveOptions } from './options'

/**
 * The preview's size: the file's own pixels where they fit, so the dots look as they will,
 * within `most` × `most` · 3/4 pixels in all, however tall the photo.
 */
export function previewSize(o: EngraveOptions, w: number, h: number, most: number) {
  // A halftone at the pixels its file is traced at, so the cells are as big as the file's.
  const wide = isHalftone(o.style) ? halftoneGrid(o, w, h).pw : engravePixels(o, w, h).width
  const fit = Math.min(1, Math.sqrt((most * most * 0.75) / (wide * ((wide * h) / w))))
  const pw = Math.max(1, Math.round(wide * fit))
  return { width: pw, height: Math.max(1, Math.round((pw * h) / w)) }
}

// The surface and the resized photo, kept while only the tone or style changes (a slider drag redraws a few times a second).
let surfaceKept: { key: string; data: Uint8ClampedArray } | null = null
let photoKept: { bitmap: ImageBitmap; key: string; data: ImageData } | null = null

/** Lets go of the kept pixels, when the preview goes. */
export function forgetEngravePreview() {
  surfaceKept = null
  photoKept = null
}

function surface(material: MaterialName, w: number, h: number, scale: number) {
  const key = `${material} ${w} ${h} ${scale.toFixed(4)}`
  if (surfaceKept?.key !== key) surfaceKept = { key, data: materialTexture(material, w, h, { scale }) }
  return new ImageData(new Uint8ClampedArray(surfaceKept.data), w, h)
}

function photo(bitmap: ImageBitmap, w: number, h: number) {
  const key = `${w} ${h}`
  if (photoKept?.bitmap !== bitmap || photoKept.key !== key) photoKept = { bitmap, key, data: pixelsAt(bitmap, w, h) }
  return photoKept.data
}

export function drawEngraving(ctx: CanvasRenderingContext2D, bitmap: ImageBitmap, o: EngraveOptions, w: number, h: number) {
  const pxPerMm = w / clampNum(o.width, 5, 2000)
  const m = MATERIALS[o.material]
  const out = surface(o.material, w, h, pxPerMm)
  const image = photo(bitmap, w, h)
  if (isHalftone(o.style)) {
    ctx.putImageData(out, 0, 0)
    ctx.fillStyle = m.burn
    // The spacing the file gets (halftoneGrid), at the preview's pixels.
    const cell = halftoneGrid(o, bitmap.width, bitmap.height).cell
    for (const p of halftone(image, packageOptions({ ...o, cell }, pxPerMm)).paths) ctx.fill(new Path2D(p.d))
    return
  }
  const bits = dither(image, packageOptions(o, pxPerMm)).bits
  // A material's burn is always #rrggbb.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(m.burn.slice(i, i + 2), 16))
  const d = out.data
  for (let i = 0; i < bits.length; i++)
    if (bits[i]) {
      d[i * 4] = r
      d[i * 4 + 1] = g
      d[i * 4 + 2] = b
    }
  ctx.putImageData(out, 0, 0)
}
