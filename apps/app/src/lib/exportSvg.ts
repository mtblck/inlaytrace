/**
 * What there is to export, and the SVG, which Copy and Download need at a
 * click. Every other format is in exports.ts, which loads when one is asked for.
 */
import type { Doc, Edits } from './doc'
import { withSize, type ExportSize } from './exportSize'
import { optimizeHere } from './save'
import { pageSize, type StickerShapes } from './sticker'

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

export const optimizedSvg = async (d: Drawing) => d.optimized ?? (await optimizeHere(d.svg))

/** The optimized SVG at the export size: what's copied, and what's in the SVG file. */
export const svgText = async (d: Drawing) => withSize(await optimizedSvg(d), pageOf(d))

export const svgFile = async (d: Drawing): Promise<ExportedFile> => ({ blob: new Blob([await svgText(d)], { type: 'image/svg+xml' }), name: `${d.name}.svg` })
