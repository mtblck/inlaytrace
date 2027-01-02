/** The Stencil card's stencil from the drawing on screen, with paper.js loaded (the download's and the preview's): loads with either. */
import { loadPaper } from '../lib/paper'
import { drawableOf } from '../lib/exportSvg'
import { flatDoc } from '../lib/flat'
import type { Doc, InkEdits } from '../lib/doc'
import { pxPerMm, type ExportSize } from '../lib/exportSize'
import type { StencilOptions } from './options'
import { stencilOf, type StencilShape } from './stencil'

export { nothingToCut, stencilSvg } from './stencil'

/** The last stencil worked out: the download right after the preview takes it, not seconds more of work. */
let kept: { key: unknown[]; shape: StencilShape } | null = null

export async function stencilFor(doc: Doc, inks: InkEdits, size: ExportSize, o: StencilOptions, tiled: boolean): Promise<StencilShape> {
  const key = [doc, inks, size.width, size.unit, o.cut, o.bridge, o.margin, tiled]
  if (kept && kept.key.every((v, i) => v === key[i])) return kept.shape
  const paper = await loadPaper()
  const flat = await flatDoc(doc)
  const k = pxPerMm(doc.width, size)
  const shape = stencilOf(paper, drawableOf({ doc: flat, edits: { inks, background: null }, sticker: null }), { cut: o.cut, bridge: o.bridge * k, margin: o.margin * k, tiled })
  kept = { key, shape }
  return shape
}
