/**
 * Copies of shapes: Duplicate, Copy and Paste, ⌥-drag, and Flip beside them.
 *
 * A copy gets new ids. A group the selection holds whole is copied as a new
 * group (and the groups inside it with it); a copied shape whose group isn't
 * wholly selected (one shape picked out of a group with Direct select) joins
 * that same group, as in other editors. Layers are never copied: the copies
 * sit in the layer their originals are in.
 *
 * Copies are painted just above what they were copied from, one block per
 * copied group, so the copy of a group stays one run of paint order and a copy
 * that joins a group stays inside that group's run.
 */
import { ancestry, newGroupId, newId, shownFill, type Doc, type DocPath, type GroupInfo, type InkEdits } from './doc'
import { boxOfShapes, isMask } from './mask'
import { ownFill } from './shapeStyle'
import { IDENTITY, pathBounds, transformShape, union, type Affine, type Box } from './transform'

/** Shapes copied, as they were, with what's known of their groups. */
export type Clip = { paths: DocPath[]; groups: Record<string, GroupInfo>; whole: string[]; box: Box | null }

/**
 * The selected shapes as a clip, in paint order. `unpicked`: shapes a click
 * can't select (locked, hidden, in a removed color), so a group counts as
 * copied whole without them.
 */
export function clipOf(doc: Doc, ids: string[], unpicked?: ReadonlySet<string>): Clip | null {
  const picked = new Set(ids)
  let paths = doc.paths.filter((p) => picked.has(p.id))
  if (!paths.length) return null
  const tree = ancestry(doc)
  const chains = new Set(paths.flatMap((p) => tree.chain(p.group)))
  // Groups with a shape left behind aren't whole. Layers never are.
  const partial = new Set(doc.paths.filter((p) => !picked.has(p.id) && !unpicked?.has(p.id)).flatMap((p) => tree.chain(p.group)))
  const whole = [...chains].filter((g) => !partial.has(g) && !tree.isLayer(g))
  // A group copied whole brings its mask, locked or not. Copies that stay in their originals' group are cropped there
  // already: another of its mask would be drawn over them.
  if (paths.some((p) => !isMask(p))) paths = doc.paths.filter((p) => (isMask(p) ? whole.includes(p.group!) : picked.has(p.id)))
  const groups = Object.fromEntries([...chains].map((g) => [g, doc.groups?.[g] ?? {}]))
  return { paths, groups, whole, box: boxOfShapes(doc, paths) }
}

/**
 * A clip in the colors it was copied in (`from`, the color edits then), for a
 * drawing with its own (`to`): another image, or this one recolored since. A
 * shape whose color reads the same in both stays in that color of the list;
 * any other gets a color of its own, so it never lands removed or recolored.
 */
export function inColors(clip: Clip, from: InkEdits, to: InkEdits): Clip {
  const paths = clip.paths.map((p) => {
    const shown = shownFill(from, p.fill) ?? p.fill
    if (shownFill(to, p.fill) === shown) return p
    const { gradient, ...flat } = p
    // A recolored color is drawn flat, so its gradient wasn't on show.
    return { ...flat, ...(gradient && !from.recolor[p.fill] ? { gradient } : {}), fill: ownFill(shown, to) }
  })
  return { ...clip, paths }
}

/**
 * The clip painted into `doc`, moved by `m`; the new shapes' ids are `selected`.
 * Each block goes just above its originals, or on top of the group or layer it
 * lands in once they're gone, and never inside another group's run.
 */
export function pasteClip(doc: Doc, clip: Clip, m: Affine = IDENTITY): { doc: Doc; selected: string[] } {
  const ids = new Set(doc.paths.map((p) => p.id))
  const tree = ancestry(doc)
  const taken = new Set([...Object.keys(doc.groups ?? {}), ...doc.paths.flatMap((p) => tree.chain(p.group))])
  const live = new Set(doc.paths.flatMap((p) => tree.chain(p.group)))
  const whole = new Set(clip.whole)
  const renamed = new Map<string, string>()
  const groups: Record<string, GroupInfo> = { ...doc.groups }
  /** Where a copied shape in `g` goes: a new group for one copied whole, else `g` itself if it's still there, else the nearest ancestor that is. */
  const place = (g: string | undefined): string | undefined => {
    if (!g) return undefined
    const info = clip.groups[g] ?? {}
    if (!whole.has(g)) return live.has(g) ? g : place(info.parent)
    let to = renamed.get(g)
    if (!to) {
      // Never one the drawing already uses (ids restored from a file may run ahead of the counter).
      do to = newGroupId()
      while (taken.has(to))
      renamed.set(g, to)
      const parent = place(info.parent)
      const { parent: _, layer: __, ...rest } = info
      groups[to] = parent ? { ...rest, parent } : rest
    }
    return to
  }
  // A block: a group copied whole, or one shape; the group it lands in (`into`), and what it was copied from.
  const from = ancestry({ groups: clip.groups })
  const blocks = new Map<string, { copies: DocPath[]; originals: Set<string>; into: string | undefined }>()
  const selected: string[] = []
  for (const p of clip.paths) {
    let id = newId()
    while (ids.has(id)) id = newId()
    const { group: _, mask, ...rest } = p
    const group = place(p.group)
    selected.push(id)
    const outer = from.chain(p.group).find((g) => whole.has(g))
    const key = outer ?? p.id
    const block = blocks.get(key) ?? { copies: [], originals: new Set<string>(), into: outer ? groups[place(outer)!].parent : group }
    block.copies.push({ ...rest, ...transformShape(p, m), id, ...(group ? { group } : {}), ...(mask && mask === p.group && renamed.has(mask) ? { mask: group } : {}) })
    block.originals.add(p.id)
    blocks.set(key, block)
  }
  const out = [...doc.paths]
  for (const { copies, originals, into } of blocks.values()) {
    // Looked up again for each block: the ones before it moved what follows.
    let at = out.findLastIndex((p) => originals.has(p.id) && (!into || tree.chain(p.group).includes(into)))
    if (at < 0) at = into ? out.findLastIndex((p) => tree.chain(p.group).includes(into)) : out.length - 1
    // On past the rest of any group the copies aren't part of, so its run isn't split.
    const around = at < 0 ? [] : tree.chain(out[at].group)
    const inner = around[into ? around.indexOf(into) + 1 : 0]
    while (inner && at + 1 < out.length && tree.chain(out[at + 1].group).includes(inner)) at++
    out.splice(at + 1, 0, ...copies)
  }
  return { doc: { ...doc, paths: out, ...(Object.keys(groups).length ? { groups } : {}) }, selected }
}

/** How far a duplicate or a paste lands from its original: about 1.5% of the drawing, so it shows at any size. */
export const copyStep = (doc: { width: number; height: number }) => Math.max(2, Math.round(Math.max(doc.width, doc.height) / 64))

/** The selection duplicated, moved by `m` (⌘D moves it one step; ⌥-drag by the drag). */
export function duplicate(doc: Doc, ids: string[], m: Affine, unpicked?: ReadonlySet<string>): { doc: Doc; selected: string[] } | null {
  const clip = clipOf(doc, ids, unpicked)
  return clip ? pasteClip(doc, clip, m) : null
}

/** The selection flipped across the middle of its box, left to right (`h`) or top to bottom (`v`). */
export function flipPaths(doc: Doc, ids: string[], axis: 'h' | 'v'): Doc {
  const picked = new Set(ids)
  const box = boxOfShapes(doc, doc.paths.filter((p) => picked.has(p.id)))
  if (!box) return doc
  const m: Affine = axis === 'h' ? { a: -1, b: 0, c: 0, d: 1, e: 2 * box.x + box.w, f: 0 } : { a: 1, b: 0, c: 0, d: -1, e: 0, f: 2 * box.y + box.h }
  return { ...doc, paths: doc.paths.map((p) => (picked.has(p.id) ? { ...p, ...transformShape(p, m) } : p)) }
}

/**
 * Shapes from another program's SVG (pasted as text), as a clip: centered on
 * the drawing, and scaled down to fit it if they're bigger. Their colors are
 * their own, never one of the drawing's removed or recolored ones.
 */
export function clipOfImported(doc: Doc, imported: Doc, inks: InkEdits): Clip | null {
  if (!imported.paths.length) return null
  const box = union(imported.paths.map((p) => pathBounds(p.d)))
  if (!box) return null
  const s = Math.min(1, (0.9 * doc.width) / (box.w || 1), (0.9 * doc.height) / (box.h || 1))
  const m: Affine = { a: s, b: 0, c: 0, d: s, e: doc.width / 2 - s * (box.x + box.w / 2), f: doc.height / 2 - s * (box.y + box.h / 2) }
  const paths = imported.paths.map((p) => ({ ...p, ...transformShape(p, m), fill: ownFill(p.fill, inks) }))
  const groups = imported.groups ?? {}
  // Everything pasted is copied whole, so its groups come in as new ones; its layers become plain groups.
  const whole = Object.keys(groups)
  const plain = Object.fromEntries(Object.entries(groups).map(([g, { layer: _, ...info }]) => [g, info]))
  return { paths, groups: plain, whole, box: union(paths.map((p) => pathBounds(p.d))) }
}
