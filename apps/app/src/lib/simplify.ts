/**
 * Simplify the shapes `ids` at `tolerance` px: with shared edges on (#212), edge
 * by edge, so a neighbour's side of a re-fitted edge changes with it and no gap
 * opens; off, each shape on its own. The panel's Simplify and its preview both
 * come here, so what's shown is what's done.
 */
import type { Doc } from './doc'
import { simplifySubpaths } from './nodeops'
import { parsePath, serializePath } from './pathdata'
import { simplifyShared } from './shared'

export function simplifyDoc(doc: Doc, ids: string[], tolerance: number, shareEdges: boolean, frozen: ReadonlySet<string> = new Set()): Doc {
  if (shareEdges) return simplifyShared(doc, ids, tolerance, frozen)
  const chosen = new Set(ids)
  return { ...doc, paths: doc.paths.map((p) => (chosen.has(p.id) ? { ...p, d: serializePath(simplifySubpaths(parsePath(p.d), tolerance)) } : p)) }
}
