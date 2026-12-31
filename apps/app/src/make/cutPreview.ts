/**
 * The Laser cut card's material preview (components/make/CutStage): the cut
 * file's lines (lib/cutFile.ts, each shared edge once) burned into a sheet of
 * the material, at the export size, so a maker sees the pieces in wood or
 * acrylic before cutting. A preview, not a prediction: real kerf and char
 * depend on the laser and its settings.
 */
import { MATERIALS, materialTexture, type MaterialName } from 'inlaytrace/experimental'
import { cutLines } from '../lib/cutFile'
import { convert, type ExportSize } from '../lib/exportSize'
import type { Drawable } from '../lib/vectorExport'
import { serializePath, type Subpath } from '../lib/pathdata'

/** About what a laser's cut burns away, in mm: drawn this wide, and never under 1.5 preview pixels so it shows. */
export const KERF_MM = 0.2

type Page = { x: number; y: number; width: number; height: number }

/** The preview canvas's size for a page: its proportions, its long side `most` pixels at most. */
export function cutPreviewSize(page: Page, most: number) {
  const long = Math.max(page.width, page.height, 1)
  const k = most / long
  return { width: Math.max(1, Math.round(page.width * k)), height: Math.max(1, Math.round(page.height * k)) }
}

/** The part of the drawing the sheet shows, in drawing px: a sticker's page, or the drawing. */
export const pageOfDrawing = (d: Drawable): Page => d.sticker?.box ?? { x: 0, y: 0, width: d.width, height: d.height }

/** A sheet's width in mm (a size in px is at 96 to the inch, as a browser takes it). */
export const sheetMm = (sheet: ExportSize) => convert(sheet.width, sheet.unit, 'mm')

const pathOf = (subs: Subpath[]) => (subs.length ? new Path2D(serializePath(subs)) : null)

/** Draws the sheet and its cuts on `ctx`, `w` × `h` pixels: `sheet` is the page at the export size (lib/exportSvg's pageOf). */
export function drawCut(ctx: CanvasRenderingContext2D, drawing: Drawable, sheet: ExportSize, material: MaterialName, w: number, h: number) {
  const m = MATERIALS[material]
  const page = pageOfDrawing(drawing)
  const mmW = sheetMm(sheet)
  const pxPerMm = mmW > 0 ? w / mmW : 1
  ctx.putImageData(new ImageData(materialTexture(material, w, h, { scale: pxPerMm, seed: 7 }) as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0)
  const { cut, score } = cutLines(drawing)
  const k = w / page.width
  ctx.save()
  ctx.setTransform(k, 0, 0, k, -page.x * k, -page.y * k)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const kerf = Math.max(1.5, KERF_MM * pxPerMm) / k
  ctx.strokeStyle = m.burn
  // Score lines are a lighter mark than a cut.
  const scored = pathOf(score)
  if (scored) {
    ctx.globalAlpha = 0.55
    ctx.lineWidth = kerf * 0.6
    ctx.stroke(scored)
  }
  const cuts = pathOf(cut)
  if (cuts) {
    // The char round a cut, then the cut itself.
    ctx.globalAlpha = 0.25
    ctx.lineWidth = kerf * 2.5
    ctx.stroke(cuts)
    ctx.globalAlpha = 1
    ctx.lineWidth = kerf
    ctx.stroke(cuts)
  }
  ctx.restore()
  return { cuts: cut.length, scores: score.length }
}
