/**
 * What there is to export, and the SVG, which Copy and Download need at a
 * click. Every other format is in exports.ts, which loads when one is asked for.
 */
import { visiblePaths, type Doc, type Edits } from './doc'
import { withSize, type ExportSize } from './exportSize'
import { flatDrawing } from './flat'
import { ExportError, optimizeSvg } from './save'
import { pageSize, withoutBackground, type StickerShapes } from './sticker'
import { normalizeHex } from './svg'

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

export { ExportError }

/** The page every whole export is: the drawing at the export size, or with a sticker, its box at the same scale. */
export const pageOf = (d: Drawing): ExportSize => pageSize(d.size, d.doc, d.sticker?.box)

/** What the formats that aren't SVG draw, and the Laser cut card's preview: the shapes as shown, with the background. */
export function drawableOf({ doc, edits, sticker }: Pick<Drawing, 'doc' | 'edits' | 'sticker'>) {
  const paths = visiblePaths(doc, edits.inks)
  // As the SVG: a sticker's backing takes the drawing's background shape's place.
  return { width: doc.width, height: doc.height, background: edits.background ? normalizeHex(edits.background) : null, paths: sticker ? withoutBackground(paths, doc.width, doc.height) : paths, sticker }
}

export async function optimizedSvg(drawing: Drawing): Promise<string> {
  const d = await flatDrawing(drawing)
  return d.optimized ?? (await optimizeSvg(d.svg))
}

/** The optimized SVG at the export size: what's copied, and what's in the SVG file. */
export const svgText = async (d: Drawing) => withSize(await optimizedSvg(d), pageOf(d))

export const svgFile = async (d: Drawing): Promise<ExportedFile> => ({ blob: new Blob([await svgText(d)], { type: 'image/svg+xml' }), name: `${d.name}.svg` })
