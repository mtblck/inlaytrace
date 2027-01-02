/**
 * Clip masks: one shape of a group crops the rest of it. The mask is an
 * ordinary shape of the drawing whose `mask` names the group it crops, and it
 * counts only while it's in that group: taken out (Ungroup, Release mask, a
 * copy on its own) it's a plain shape again, so no other tool has to know. It
 * isn't painted; every shape in the group, or in a group inside it, is drawn
 * only where the mask is. Two masks in one group (one cut in two with the
 * Knife) crop to both together.
 *
 * The canvas, the clipboard and the saved session keep the mask. Files don't:
 * cutting machines skip clip paths, so maskFlat.ts crops the shapes first.
 */
import { ancestry, dissolveGroup, groupPaths, type Doc, type DocPath, type ShownPath } from './doc'
import { parsePath } from './pathdata'
import { PATH_DATA } from './svg'
import { pathBounds, transformShape, union, type Affine, type Box } from './transform'

/** What crops a shape: the masks of the innermost masked group around it, and what crops that group in turn. */
export type Clip = { group: string; masks: { id: string; d: string }[]; up?: Clip }

export const isMask = (p: { mask?: string | true; group?: string }) => !!p.mask && (p.mask === true || p.mask === p.group)
export const hasMask = (doc: Pick<Doc, 'paths'>) => doc.paths.some(isMask)

/** What crops the shapes of a group, by the group; null when nothing in the drawing is masked. One object a group, so they compare as themselves. */
export function clipsOf(doc: Doc): ((group: string | undefined) => Clip | undefined) | null {
  const masks = new Map<string, Clip['masks']>()
  // Checked like every shape's: it becomes markup.
  for (const p of doc.paths) if (isMask(p) && PATH_DATA.test(p.d)) masks.set(p.group!, [...(masks.get(p.group!) ?? []), { id: p.id, d: p.d }])
  if (!masks.size) return null
  const tree = ancestry(doc)
  const made = new Map<string, Clip>()
  return (group) => {
    let clip: Clip | undefined
    for (const g of tree.chain(group)) {
      const own = masks.get(g)
      if (!own) continue
      if (!made.has(g)) made.set(g, { group: g, masks: own, ...(clip ? { up: clip } : {}) })
      clip = made.get(g)
    }
    return clip
  }
}

/** A clip and the ones around it, innermost first. */
export function clipChain(clip: Clip | undefined): Clip[] {
  const out: Clip[] = []
  for (let c = clip; c; c = c.up) out.push(c)
  return out
}

/** A clip whose masks in `ids` have been moved by `m`, as a drag shows it before it's done. */
export function moveClip(clip: Clip, ids: ReadonlySet<string>, m: Affine): Clip {
  return { ...clip, masks: clip.masks.map((k) => (ids.has(k.id) ? { ...k, d: transformShape(k, m).d } : k)), ...(clip.up ? { up: moveClip(clip.up, ids, m) } : {}) }
}

/** Runs of shapes cropped alike, each to be drawn inside one clip. */
export function clipRuns<T extends { clip?: Clip }>(paths: T[]): { clip?: Clip; paths: T[] }[] {
  const runs: { clip?: Clip; paths: T[] }[] = []
  for (const p of paths) {
    const last = runs.at(-1)
    if (last && last.clip === p.clip) last.paths.push(p)
    else runs.push({ clip: p.clip, paths: [p] })
  }
  return runs
}

/** The box round some shapes of the drawing as they show: where a mask is among them, what it crops doesn't count. */
export function boxOfShapes(doc: Pick<Doc, 'groups'>, paths: { d: string; group?: string; mask?: string | true }[]): Box | null {
  const masked = new Set(paths.filter(isMask).map((p) => p.group!))
  if (!masked.size) return union(paths.map((p) => pathBounds(p.d)))
  const tree = ancestry(doc)
  // Inside a mask only the outermost one's own shape counts.
  const counts = (p: (typeof paths)[number]) => {
    const around = tree.chain(p.group).filter((g) => masked.has(g))
    return !around.length || (isMask(p) && around[0] === p.group)
  }
  return union(paths.filter(counts).map((p) => pathBounds(p.d)))
}

/** The drawing without masks that have nothing left to crop: what they cropped was deleted or erased. */
export function pruneMasks(doc: Doc): Doc {
  if (!hasMask(doc)) return doc
  const tree = ancestry(doc)
  const used = new Set(doc.paths.filter((p) => !isMask(p)).flatMap((p) => tree.chain(p.group)))
  const paths = doc.paths.filter((p) => !isMask(p) || used.has(p.group!))
  return paths.length === doc.paths.length ? doc : pruneMasks({ ...doc, paths })
}

/** Whether a shape has an inside to show things through. */
const hasArea = (p: DocPath) => parsePath(p.d).some((s) => s.nodes.length > 2 || s.nodes.some((n) => n.in || n.out))

/** Whether the selection is two things or more, for the top one to crop the rest. */
export function canMask(doc: Doc | null, ids: string[]): boolean {
  if (!doc || ids.length < 2) return false
  const chosen = new Set(ids)
  const tree = ancestry(doc)
  return new Set(doc.paths.filter((p) => chosen.has(p.id)).map((p) => tree.unit(p.group) ?? p.id)).size > 1
}

/** Crop the selection to its top shape (or the whole group that's on top): the selection becomes one group, with that as its mask. */
export function makeMask(doc: Doc, ids: string[]): { doc: Doc; selected: string[] } | { error: string } {
  const chosen = new Set(ids)
  const sel = doc.paths.filter((p) => chosen.has(p.id))
  const tree = ancestry(doc)
  const unitOf = (p: DocPath) => tree.unit(p.group) ?? p.id
  if (new Set(sel.map(unitOf)).size < 2) return { error: 'Select a shape and what it should crop: the shape on top becomes the mask.' }
  const top = unitOf(sel.at(-1)!)
  const over = sel.filter((p) => unitOf(p) === top)
  // A masked group on top crops to the shape it shows.
  const shape = over.some(isMask) ? over.filter(isMask) : over
  if (!shape.some(hasArea)) return { error: 'The top shape is a line with no inside to show anything through: use a closed shape.' }
  const next = groupPaths(doc, ids)
  const members = new Set(ids)
  const inner = ancestry(next)
  const group = inner.unit(next.paths.find((p) => members.has(p.id))?.group)
  if (!group) return { error: 'These shapes can’t be masked together.' }
  const masks = new Set(shape.filter(hasArea).map((p) => p.id))
  // The rest of a masked group used as the mask would otherwise be left painted inside.
  const dropped = new Set(over.some(isMask) ? over.filter((p) => !isMask(p)).map((p) => p.id) : [])
  const paths = next.paths.filter((p) => !dropped.has(p.id)).map((p) => (masks.has(p.id) ? { ...p, group, mask: group } : p))
  return { doc: pruneMasks({ ...next, paths }), selected: ids.filter((id) => !dropped.has(id)) }
}

/** The masked groups some shapes are in, or are the masks of. */
export function maskedGroups(doc: Doc, ids: ReadonlySet<string>): string[] {
  const masked = new Set(doc.paths.filter(isMask).map((p) => p.group!))
  if (!masked.size) return []
  const tree = ancestry(doc)
  return [...new Set(doc.paths.filter((p) => ids.has(p.id)).flatMap((p) => tree.chain(p.group).filter((g) => masked.has(g)).slice(0, 1)))]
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

const unmasked = ({ mask: _, ...p }: DocPath): DocPath => p

/** The id of a masked group's clip path in an SVG. */
export const maskId = (group: string) => `mask-${group}`
/** The clip paths some shapes are cropped by, as an SVG's definitions; each masked group refers to its own. */
export function clipMarkup(paths: { clip?: Clip }[]): string[] {
  const clips = new Map(paths.flatMap((p) => clipChain(p.clip)).map((c) => [c.group, c]))
  return [...clips.values()].map((c) => `<clipPath id="${maskId(c.group)}">${c.masks.map((m) => `<path d="${m.d}"/>`).join('')}</clipPath>`)
}

/** Masks as the canvas and the Layers list have them, among the shapes drawn, in the drawing's own order. */
export function withMasks(doc: Doc, drawn: ShownPath[]): ShownPath[] {
  if (!hasMask(doc)) return drawn
  const byId = new Map(drawn.map((p) => [p.id, p]))
  return doc.paths.flatMap((p): ShownPath[] => {
    const shown = byId.get(p.id)
    if (shown) return [shown]
    if (!isMask(p) || !PATH_DATA.test(p.d)) return []
    const { text: _, gradient: __, stroke: ___, line: ____, opacity: _____, ...plain } = p
    return [{ ...plain, mask: true }]
  })
}
