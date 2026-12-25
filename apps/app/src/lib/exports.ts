/**
 * Every file the app exports, each a plain function of the drawing on screen
 * and the export's own options. They return the file; saving it, counting it
 * and saying why one failed is the caller's (state/useExports.ts).
 */
import { strToU8, zipSync } from 'fflate'
import { buildCutDxf, buildCutSvg } from './cutFile'
import { layerFiles, visiblePaths, type Doc, type Edits } from './doc'
import { objectFiles } from './objects'
import { MAX_PNG_PIXELS, optimizeHere } from './save'
import { pageSize, withoutBackground, withoutCutLine, type StickerShapes } from './sticker'
import { normalizeHex } from './svg'
import { swatchColors, swatchFile, type SwatchFormat } from './swatches'
import { buildDxf, buildEps, buildPdf, pngPixels, withSize, type ExportSize } from './vectorExport'

/** What there is to export: the drawing with its edits, at a size, under a name. */
export type Drawing = {
  /** What files are named after, without an extension. */
  name: string
  doc: Doc
  edits: Pick<Edits, 'inks' | 'background'>
  sticker: StickerShapes | null
  /** The drawing's own size; a sticker's page grows round it. */
  size: ExportSize
  /** The drawing as SVG, and the same optimized once the worker has done it. */
  svg: string
  optimized: string | null
}

export type ExportedFile = { blob: Blob; name: string }
export type DxfCurves = 'arcs' | 'lines'

/** An export that can't be made, in words for the person who asked for it. */
export class ExportError extends Error {}

/** The page every whole export is: the drawing at the export size, or with a sticker, its box at the same scale. */
export const pageOf = (d: Drawing): ExportSize => pageSize(d.size, d.doc, d.sticker?.box)

const optimizedSvg = async (d: Drawing) => d.optimized ?? (await optimizeHere(d.svg))

/** The optimized SVG at the export size: what's copied, and what's in the SVG file. */
export const svgText = async (d: Drawing) => withSize(await optimizedSvg(d), pageOf(d))

export const svgFile = async (d: Drawing): Promise<ExportedFile> => ({ blob: new Blob([await svgText(d)], { type: 'image/svg+xml' }), name: `${d.name}.svg` })

/** What the formats that aren't SVG draw: the shapes as shown, with the background. */
function drawable({ doc, edits, sticker }: Drawing) {
  const paths = visiblePaths(doc, edits.inks)
  // As the SVG: a sticker's backing takes the drawing's background shape's place.
  return { width: doc.width, height: doc.height, background: edits.background ? normalizeHex(edits.background) : null, paths: sticker ? withoutBackground(paths, doc.width, doc.height) : paths, sticker }
}

export const pdfFile = (d: Drawing): ExportedFile => ({ blob: new Blob([buildPdf(drawable(d), pageOf(d), d.name) as BlobPart], { type: 'application/pdf' }), name: `${d.name}.pdf` })
export const epsFile = (d: Drawing): ExportedFile => ({ blob: new Blob([buildEps(drawable(d), pageOf(d), d.name)], { type: 'application/postscript' }), name: `${d.name}.eps` })
export const dxfFile = (d: Drawing, curves: DxfCurves = 'arcs'): ExportedFile => ({ blob: new Blob([buildDxf(drawable(d), pageOf(d), { curves })], { type: 'application/dxf' }), name: `${d.name}.dxf` })

/** The laser cut file: outlines only, each shared edge once, red cuts and blue score lines. */
export function cutFile(d: Drawing, format: 'svg' | 'dxf', curves: DxfCurves = 'arcs'): ExportedFile {
  const blob = format === 'svg' ? new Blob([buildCutSvg(drawable(d), pageOf(d))], { type: 'image/svg+xml' }) : new Blob([buildCutDxf(drawable(d), pageOf(d), { curves })], { type: 'application/dxf' })
  return { blob, name: `${d.name}-cut.${format}` }
}

/** The colors as drawn (#192), so a designer can take the palette into other tools. */
export function swatchesFile(d: Drawing, format: SwatchFormat): ExportedFile {
  const f = swatchFile(format, swatchColors(visiblePaths(d.doc, d.edits.inks), d.edits.background), d.name)
  return { blob: new Blob([f.data as BlobPart], { type: f.type }), name: `${d.name}-swatches.${f.ext}` }
}

/** A PNG rendered by the browser from the SVG, at the export size × scale (px) or at a dpi (physical units). */
export async function pngFile(d: Drawing, scale: number, dpi: number): Promise<ExportedFile> {
  const { width, height } = pngPixels(pageOf(d), scale, dpi)
  if (width * height > MAX_PNG_PIXELS) throw new ExportError(`${width} × ${height} is larger than browsers can draw. Choose a smaller size or resolution.`)
  const svg = withSize(withoutCutLine(await optimizedSvg(d)), { width, height, unit: 'px' })
  const img = new Image()
  img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
    if (!blob) throw new Error('no PNG')
    return { blob, name: `${d.name}.png` }
  } catch {
    throw new ExportError('The browser couldn’t make that PNG. Try a smaller size or resolution.')
  } finally {
    URL.revokeObjectURL(img.src)
  }
}

const zipped = (files: Record<string, Uint8Array>, name: string): ExportedFile => ({ blob: new Blob([zipSync(files, { level: 6 }).buffer as ArrayBuffer], { type: 'application/zip' }), name })

/** One SVG per ink, and the whole drawing, in a .zip. */
export async function layersZip(d: Drawing): Promise<ExportedFile> {
  const files: Record<string, Uint8Array> = {}
  for (const f of layerFiles(d.doc, d.edits.inks, d.name, d.edits.background)) files[f.name] = strToU8(withSize(await optimizeHere(f.svg), d.size))
  files[`${d.name}-all.svg`] = strToU8(await svgText(d))
  return zipped(files, `${d.name}-layers.zip`)
}

/** One SVG per object (#195), each cropped to it and sized at the export's scale, in a .zip. */
export async function objectsZip(d: Drawing): Promise<ExportedFile> {
  const objects = objectFiles(d.doc, d.edits.inks, d.name)
  if (!objects.length) throw new ExportError('Nothing to export: every shape is the background or a hidden color.')
  const files: Record<string, Uint8Array> = {}
  const sx = d.size.width / d.doc.width
  const sy = d.size.height / d.doc.height
  for (const f of objects) files[f.name] = strToU8(withSize(await optimizeHere(f.svg), { width: f.box.w * sx, height: f.box.h * sy, unit: d.size.unit }))
  return zipped(files, `${d.name}-objects.zip`)
}
