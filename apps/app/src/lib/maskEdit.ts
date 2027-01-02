/** Making a clip mask of the selection and taking it off again (mask.ts has what one is), loaded with the other commands. */
import type { Doc, DocPath } from './doc'
import { ancestry, dissolveGroup, groupPaths } from './groups'
import { isMask, maskedGroups, unmasked } from './mask'
import { parsePath } from './pathdata'

/** Whether a shape has an inside to show things through. */
const hasArea = (p: DocPath) => parsePath(p.d).some((s) => s.nodes.length > 2 || s.nodes.some((n) => n.in || n.out))

/** Crop the selection to its top shape (or the whole group that's on top): the selection becomes one group, with that as its mask. */
export function makeMask(doc: Doc, ids: string[]): { doc: Doc; selected: string[] } | { error: string } {
  const chosen = new Set(ids)
  const sel = doc.paths.filter((p) => chosen.has(p.id))
  const tree = ancestry(doc)
  const unitOf = (p: DocPath) => tree.unit(p.group) ?? p.id
  if (new Set(sel.map(unitOf)).size < 2) return { error: 'Select a shape and what it should crop: the shape on top becomes the mask.' }
  const top = unitOf(sel.at(-1)!)
  const over = sel.filter((p) => unitOf(p) === top)
  if (over.some(isMask)) return { error: 'The shape on top has a clip mask of its own. Release it first, or put a plain shape on top.' }
  if (!over.every(hasArea)) return { error: 'The top shape is a line, or has one in it, with no inside to show anything through: use closed shapes.' }
  const next = groupPaths(doc, ids)
  const members = new Set(ids)
  const inner = ancestry(next)
  const group = inner.unit(next.paths.find((p) => members.has(p.id))?.group)
  if (!group) return { error: 'These shapes can’t be masked together.' }
  const masks = new Set(over.map((p) => p.id))
  return { doc: { ...next, paths: next.paths.map((p) => (masks.has(p.id) ? { ...p, group, mask: group } : p)) }, selected: ids }
}

/** Take the masks off the selection: what they cropped shows whole, and each mask is a shape again. */
export function releaseMask(doc: Doc, ids: string[]): { doc: Doc; selected: string[] } | { error: string } {
  const groups = maskedGroups(doc, new Set(ids))
  if (!groups.length) return { error: 'Nothing selected has a mask.' }
  const tree = ancestry(doc)
  const selected = doc.paths.filter((p) => tree.chain(p.group).some((g) => groups.includes(g))).map((p) => p.id)
  let out: Doc = { ...doc, paths: doc.paths.map((p) => (isMask(p) && groups.includes(p.group!) ? unmasked(p) : p)) }
  // A group someone named, or a layer, stays one.
  for (const g of groups) if (!doc.groups?.[g]?.name && !doc.groups?.[g]?.layer) out = dissolveGroup(out, g)
  return { doc: out, selected }
}
