/**
 * The Engrave card's preview: the burn drawn on the material's surface
 * (inlaytrace's materialTexture), at `w` × `h`. The materials are
 * approximations, not color matches: real burns depend on the material and
 * the laser's settings.
 */
import { dither, halftone, materialTexture, MATERIALS } from 'inlaytrace/experimental'
import { clampNum, isHalftone, packageOptions, pixelsAt } from './engrave'
import type { EngraveOptions } from './options'

export function drawEngraving(ctx: CanvasRenderingContext2D, bitmap: ImageBitmap, o: EngraveOptions, w: number, h: number) {
  const pxPerMm = w / clampNum(o.width, 5, 2000)
  const m = MATERIALS[o.material]
  const surface = new ImageData(materialTexture(o.material, w, h, { scale: pxPerMm }) as Uint8ClampedArray<ArrayBuffer>, w, h)
  const photo = pixelsAt(bitmap, w, h)
  if (isHalftone(o.style)) {
    ctx.putImageData(surface, 0, 0)
    ctx.fillStyle = m.burn
    for (const p of halftone(photo, packageOptions(o, pxPerMm)).paths) ctx.fill(new Path2D(p.d))
    return
  }
  const bits = dither(photo, packageOptions(o, pxPerMm)).bits
  // A material's burn is always #rrggbb.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(m.burn.slice(i, i + 2), 16))
  for (let i = 0; i < bits.length; i++) if (bits[i]) surface.data.set([r, g, b, 255], i * 4)
  ctx.putImageData(surface, 0, 0)
}
