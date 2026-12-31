/**
 * The 3D print card's download (make/cards.ts): the model (model.ts) as a
 * 3MF, each color its own part, or one STL. Loads at the download.
 */
import type { Doc, InkEdits } from '../../lib/doc'
import type { PrintOptions } from '../options'
import { extrude, stlOf, threeMfOf, triangleCount } from './mesh'
import { printModel } from './model'

/** More than this and slicers crawl: the drawing has too many tiny pieces to print. */
export const MAX_TRIANGLES = 4_000_000

export function printFile(doc: Doc, inks: InkEdits, o: PrintOptions, name: string, most = MAX_TRIANGLES): { blob: Blob; name: string } {
  const model = printModel(doc, inks, o)
  if (!model || !model.parts.length) throw new Error('There’s nothing to print: every color is removed, or the shapes are too small at this width.')
  const meshes = model.parts.map((p) => extrude(p, model.depth))
  if (triangleCount(meshes) > most) throw new Error('This drawing has too much fine detail for a 3D file: raise Ignore specks in Look, or remove some colors.')
  const suffix = o.kind === 'relief' ? 'relief' : o.kind === 'cutter' ? 'cutter' : 'keychain'
  if (o.format === 'stl') return { blob: new Blob([stlOf(meshes) as BlobPart], { type: 'model/stl' }), name: `${name}-${suffix}.stl` }
  return { blob: new Blob([threeMfOf(meshes, name) as BlobPart], { type: 'model/3mf' }), name: `${name}-${suffix}.3mf` }
}
