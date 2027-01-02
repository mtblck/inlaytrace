/**
 * The selection's commands as one pure function, so the canvas can draw what a
 * command would do before it's done (hovering it in the panel or the
 * right-click menu), and doing it gives exactly what was shown.
 *
 * Each takes the drawing and the selected ids and returns the drawing after,
 * with the ids to select; or why it can't be done, the drawing unchanged.
 */
import type PaperNS from 'paper/dist/paper-core'
import { booleanOp, type BooleanOp, type BooleanResult } from './boolean'
import { breakApart } from './apart'
import { copyStep, duplicate, flipPaths } from './clipboard'
import { arrange, type Arrange, type Doc } from './doc'
import { outlineStrokes, offsetShapes, type OffsetOptions } from './outline'
import { isMask } from './mask'
import { makeMask, releaseMask } from './maskEdit'
import { parsePath, type NodeRef } from './pathdata'
import { cutAtNodes, joinEnds } from './pathEnds'
import { simplifyDoc } from './simplify'
import { tidyPath, type TidyKind } from './tidy'
import { transformShape, translate, type Affine } from './transform'

export type Command =
  | { kind: 'combine'; op: BooleanOp }
  | { kind: 'apart' }
  | { kind: 'tidy'; shape: TidyKind | 'best' }
  | { kind: 'simplify'; tolerance: number }
  | { kind: 'arrange'; how: Arrange }
  | { kind: 'delete' }
  /** Lines as filled shapes of the area their strokes cover. */
  | { kind: 'outline' }
  | ({ kind: 'offset' } & OffsetOptions)
  /** Cut the selected line at these nodes; join loose ends: with `nodes`, the ones picked, else the selected lines' nearest. */
  | { kind: 'cut'; nodes: NodeRef[] }
  | { kind: 'join'; nodes?: NodeRef[] }
  /** Flip across the middle of the selection's box: left to right (`h`) or top to bottom (`v`). */
  | { kind: 'flip'; axis: 'h' | 'v' }
  /** A copy of the selection, selected: a step down and to the right, or moved by `by` (⌥-drag). */
  | { kind: 'duplicate'; by?: Affine }
  /** Moved, scaled or turned by `by`: Transform Again. */
  | { kind: 'transform'; by: Affine }
  /** Crop the selection to its top shape; take the masks off it. */
  | { kind: 'mask' }
  | { kind: 'unmask' }
  /** The Shape builder's merge: Unite, in `keep`'s color and style, painted where the back one was. */
  | { kind: 'merge'; keep: string }

export type CommandResult = BooleanResult

/** What a command needs besides the drawing: paper.js for the booleans, and how Simplify treats shared edges. */
export type CommandContext = { paper?: typeof PaperNS | null; shareEdges?: boolean; locked?: ReadonlySet<string>; /** Shapes a click can't select: locked, hidden, or in a removed color. */ unpicked?: ReadonlySet<string> }

/** Whether the command needs paper.js (loaded on first use). */
export const needsPaper = (c: Command) => c.kind === 'combine' || c.kind === 'merge' || c.kind === 'outline' || c.kind === 'offset'

/** About a quarter of a second's work for an offset or outline: past it, the result waits for the press. */
const PREVIEW_MAX_WORK = 1000
/**
 * Whether the command is quick enough on these shapes to draw while it's only
 * pointed at. An offset's work grows with the nodes, and with how many of them
 * lie within its distance of each other.
 */
export function quickEnough(c: Command, doc: Doc, ids: string[]): boolean {
  if (c.kind !== 'outline' && c.kind !== 'offset') return true
  const chosen = new Set(ids)
  let work = 0
  for (const p of doc.paths) {
    if (!chosen.has(p.id) || (c.kind === 'outline' && !p.stroke)) continue
    const reach = (p.stroke ?? 0) / 2 + (c.kind === 'offset' ? Math.abs(c.by) : 0)
    for (const { nodes } of parsePath(p.d)) {
      const length = nodes.reduce((sum, n, i) => sum + Math.hypot(n.x - nodes.at(i - 1)!.x, n.y - nodes.at(i - 1)!.y), 0)
      work += nodes.length * (1 + (reach * nodes.length) / Math.max(length, 1))
      // Each dash is a shape of its own to work out.
      if (p.stroke && p.line?.dash) work += (4 * p.line.dash.length * length) / (p.stroke * p.line.dash.reduce((a, b) => a + b, 0))
      if (work > PREVIEW_MAX_WORK) return false
    }
  }
  return true
}

/** A mask isn't one of the shapes you see, so Combine and Offset leave it cropping what comes of them; masks alone are combined as shapes. */
const unmaskedIds = (doc: Doc, ids: string[]) => {
  const masks = new Set(doc.paths.filter(isMask).map((p) => p.id))
  const shapes = ids.filter((id) => !masks.has(id))
  return shapes.length ? shapes : ids
}

export function runCommand(doc: Doc, ids: string[], c: Command, ctx: CommandContext = {}): CommandResult {
  const chosen = new Set(ids)
  if (!doc.paths.some((p) => chosen.has(p.id))) return { error: 'Select a shape first.' }
  switch (c.kind) {
    case 'combine':
      if (!ctx.paper) return { error: 'Still loading: try again in a moment.' }
      return booleanOp(ctx.paper, doc, unmaskedIds(doc, ids), c.op)
    case 'apart': {
      const r = breakApart(doc, ids)
      return r.doc === doc ? { error: 'Each selected shape is already one piece.' } : r
    }
    case 'tidy': {
      let changed = 0
      const paths = doc.paths.map((p) => {
        if (!chosen.has(p.id) || p.stroke) return p
        const d = tidyPath(p.d, c.shape)
        if (!d || d === p.d) return p
        changed++
        return { ...p, d }
      })
      if (!changed) return { error: c.shape === 'best' ? 'There’s no closed outline to tidy here.' : 'That shape doesn’t fit here: try another.' }
      return { doc: { ...doc, paths }, selected: ids }
    }
    case 'simplify': {
      return { doc: simplifyDoc(doc, ids, c.tolerance, ctx.shareEdges !== false, ctx.locked), selected: ids }
    }
    case 'transform':
      return { doc: { ...doc, paths: doc.paths.map((p) => (chosen.has(p.id) ? { ...p, ...transformShape(p, c.by) } : p)) }, selected: ids }
    case 'arrange':
      return { doc: arrange(doc, ids, c.how), selected: ids }
    case 'merge': {
      if (!ctx.paper) return { error: 'Still loading: try again in a moment.' }
      const r = booleanOp(ctx.paper, doc, unmaskedIds(doc, ids), 'unite')
      if ('error' in r) return r
      const keep = doc.paths.find((p) => p.id === c.keep && chosen.has(p.id))
      const merged = r.doc.paths.find((p) => p.id === r.selected[0])
      if (!keep || !merged) return r
      // Painted where the backmost merged shape was, so nothing unmerged that sat above one of them ends up under the merge.
      const back = doc.paths.findIndex((p) => chosen.has(p.id))
      const rest = r.doc.paths.filter((p) => p !== merged)
      const at = rest.findIndex((p) => doc.paths.indexOf(p) > back)
      const out = { ...keep, d: merged.d }
      rest.splice(at < 0 ? rest.length : at, 0, out)
      return { doc: { ...r.doc, paths: rest }, selected: [out.id] }
    }
    case 'outline':
    case 'offset':
      if (!ctx.paper) return { error: 'Still loading: try again in a moment.' }
      return c.kind === 'outline' ? outlineStrokes(ctx.paper, doc, ids) : offsetShapes(ctx.paper, doc, unmaskedIds(doc, ids), c)
    case 'cut':
      return cutAtNodes(doc, ids[0], c.nodes)
    case 'join':
      return joinEnds(doc, ids, c.nodes)
    case 'flip':
      return { doc: flipPaths(doc, ids, c.axis), selected: ids }
    case 'duplicate': {
      const step = copyStep(doc)
      return duplicate(doc, ids, c.by ?? translate(step, step), ctx.unpicked) ?? { error: 'Select a shape first.' }
    }
    case 'mask':
      return makeMask(doc, ids)
    case 'unmask':
      return releaseMask(doc, ids)
    case 'delete':
      return { doc: { ...doc, paths: doc.paths.filter((p) => !chosen.has(p.id)) }, selected: [] }
  }
}
