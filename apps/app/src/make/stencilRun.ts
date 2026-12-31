/** The Stencil card's stencil from the drawing on screen, with paper.js loaded (the download's and the preview's): loads with either. */
import { loadPaper } from '../lib/paper'
import { drawableOf } from '../lib/exportSvg'
import type { Doc, InkEdits } from '../lib/doc'
import { pxPerMm, type ExportSize } from '../lib/exportSize'
import type { StencilOptions } from './options'
import { stencilOf, type StencilShape } from './stencil'

export { stencilSvg } from './stencil'

export async function stencilFor(doc: Doc, inks: InkEdits, size: ExportSize, o: StencilOptions, tiled: boolean): Promise<StencilShape> {
  const paper = await loadPaper()
  const k = pxPerMm(size, doc.width)
  return stencilOf(paper, drawableOf({ doc, edits: { inks, background: null }, sticker: null }), { cut: o.cut, bridge: o.bridge * k, margin: o.margin * k, tiled })
}
