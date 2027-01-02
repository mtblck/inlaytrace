/**
 * Outline stroke and Offset path. Both come down to the area a stroke covers
 * (lib/strokeOutline.ts): a line becomes that area as a filled shape, and a
 * shape grows by joining a stroke along its edge to it, or shrinks by taking
 * one away. paper.js does the joining, so an offset that closes a hole, or
 * splits a shape at a thin neck, comes out as clean outlines.
 */
import type PaperNS from 'paper/dist/paper-core'
import type { BooleanResult } from './boolean'
import { newId, type Doc, type DocPath } from './doc'
import { dashed, MAX_DASHES } from './dashes'
import { scopeFor } from './mirror'
import { parsePath, serializePath, type Pt, type Subpath } from './pathdata'
import { distToSegment, flatten } from './polyline'
import type { Varied } from './width'
import { variedRings } from './widthLine'
import { strokeRings, type Cap, type Join } from './strokeOutline'

type Paper = typeof PaperNS
type Item = InstanceType<Paper['PathItem']>
type Path = InstanceType<Paper['Path']>

/** Areas under a hundredth of a square pixel are leftovers of the joining, not shapes (as in lib/boolean.ts). */
const MIN_AREA = 0.01
/** The widest offset, as a share of the drawing's longer side: past it, a slip of the keys covers everything. */
export const MAX_OFFSET = 0.5

const areaOf = (item: Item) => Math.abs((item as unknown as { area?: number }).area ?? 0)

/** Places inside a triangle, by how much of each corner is in them: its middle, and by each corner. */
const SPOTS = [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]

/** A result as path data, without the slivers. */
function write(item: Item): string {
  const kids = (item as unknown as { children?: Item[] }).children ?? [item]
  const d = kids.filter((k) => k.pathData && areaOf(k) >= MIN_AREA).map((k) => k.pathData)
  return d.length ? serializePath(parsePath(d.join(' '))) : ''
}

const writeAny = (item: Item | null) => (item ? write(item) : '')

/** A stroke's area without the holes that aren't: a real one's middle isn't under the line. */
function withoutPinholes(area: Item, under: (p: Pt) => boolean): Item {
  const kids = [...((area as unknown as { children?: Path[] }).children ?? [])]
  for (const k of kids) {
    // paper's results run clockwise outside and the other way round a hole.
    if (k.clockwise) continue
    if (under(k.interiorPoint)) k.remove()
  }
  return area
}

/** A line whose dashes are too many to work out as shapes. */
class TooManyDashes extends Error {}
/** Runs the work, or says that a line has too many dashes for it. */
const unlessTooMany = (work: () => BooleanResult): BooleanResult => {
  try {
    return work()
  } catch (e) {
    if (e instanceof TooManyDashes) return { error: `That line has more than ${MAX_DASHES.toLocaleString('en-US')} dashes. Make them longer, or the line unbroken, first.` }
    throw e
  }
}

function tools(paper: Paper) {
  const s = scopeFor(paper)
  const item = (d: string) => new s.CompoundPath({ pathData: d, insert: false }) as Item
  /** One area of several, joined in one pass: one at a time, every join would go over all that came before it. */
  const unite = (parts: Item[]): Item => {
    if (parts.length === 1) return parts[0]
    const all = new s.CompoundPath({ pathData: parts.map((p) => p.pathData).join(' '), fillRule: 'nonzero', insert: false })
    return (all as unknown as { unite: (o?: unknown, opts?: object) => Item }).unite(undefined, { insert: false })
  }
  /** A filled shape's area, its holes running the other way round from its outside. */
  const fill = (d: string): Item => (item(d) as unknown as { unite: (o?: unknown, opts?: object) => Item }).unite(undefined, { insert: false })
  /** What closed rings cover by the nonzero rule, as clean outlines. */
  const cover = (rings: Subpath[]): Item => (item(serializePath(rings)) as unknown as { unite: (o?: unknown, opts?: object) => Item }).unite(undefined, { insert: false })
  const stroke = (subs: Subpath[], width: number, join: Join, cap: Cap = 'round'): Item | null => {
    // Ring by ring: each is clean on its own before the next is added, and a closed line's pair makes one band.
    const parts = subs.flatMap((one) => {
      const rings = strokeRings([one], width, { join, cap })
      if (!rings.length) return []
      const area = cover(rings)
      const { width: w, height: h } = area.bounds
      // Steps short enough that the line's own curves stay within a tenth of a pixel or so, however large.
      const line = flatten(one.closed ? { closed: false, nodes: [...one.nodes, one.nodes[0]] } : one, Math.max(24, Math.ceil(2 * Math.sqrt(Math.max(w, h)))))
      return [withoutPinholes(area, (p) => line.some((a, i) => i > 0 && distToSegment(p, line[i - 1], a) < width / 2))]
    })
    return parts.length ? unite(parts) : null
  }
  /** A line's area as it's drawn, with its own ends, corners and dashes. */
  const line = (p: DocPath): Item | null => {
    const style = p.line ?? {}
    const subs = dashed(parsePath(p.d), p.line, p.stroke!)
    if (!subs) throw new TooManyDashes()
    return stroke(subs, p.stroke!, style.join ?? 'round', style.cap)
  }
  /** A line of varying width, as the area it covers. */
  const varied = (v: Varied): Item | null => {
    const parts = variedRings(v).map(({ rings, covers, folds }) => {
      const area = withoutPinholes(cover(rings), covers)
      // What a tight bend's inner side left out, put back.
      const bare = (x: number, y: number) => !area.contains(new s.Point(x, y))
      const lost = folds().filter(({ nodes: [a, b, c] }) => SPOTS.some(([i, j, k]) => bare(a.x * i + b.x * j + c.x * k, a.y * i + b.y * j + c.y * k)))
      return lost.length ? withoutPinholes(unite([area, cover(lost)]), covers) : area
    })
    return parts.length ? unite(parts) : null
  }
  return { fill, unite, stroke, line, varied }
}

/** The path data of a line of varying width, or null where it covers nothing. */
export const outlineVaried = (paper: Paper, v: Varied): string | null => writeAny(tools(paper).varied(v)) || null

/** Each selected line as a filled shape of the area its stroke covers; filled shapes stay as they are. */
export const outlineStrokes = (paper: Paper, doc: Doc, ids: string[]): BooleanResult => unlessTooMany(() => outlined(paper, doc, ids))

function outlined(paper: Paper, doc: Doc, ids: string[]): BooleanResult {
  const picked = new Set(ids)
  const { line } = tools(paper)
  let changed = 0
  const paths = doc.paths.map((p) => {
    if (!picked.has(p.id) || !p.stroke) return p
    const area = line(p)
    const d = area && write(area)
    if (!d) return p
    changed++
    const { stroke: _, line: __, gradient: ___, ...rest } = p
    return { ...rest, d }
  })
  return changed ? { doc: { ...doc, paths }, selected: ids } : { error: 'Select a line first: a filled shape has no stroke to outline.' }
}

export type OffsetOptions = {
  /** How far out, in px of the drawing; negative goes in. */
  by: number
  /** Round the corners an offset opens out, or run them to a point. */
  join: Extract<Join, 'round' | 'miter'>
  /** Leave the shapes as they are and put the offset behind them (in front of them, going in). */
  keep: boolean
  /** One outline around all the shapes together, not one for each. */
  together: boolean
}

/** The selection moved out (or in) by a distance all around. */
export const offsetShapes = (paper: Paper, doc: Doc, ids: string[], o: OffsetOptions): BooleanResult => unlessTooMany(() => offset(paper, doc, ids, o))

function offset(paper: Paper, doc: Doc, ids: string[], o: OffsetOptions): BooleanResult {
  if (!o.by || !Number.isFinite(o.by)) return { error: 'Type a distance: above 0 to grow, below 0 to shrink.' }
  if (Math.abs(o.by) > MAX_OFFSET * Math.max(doc.width, doc.height)) return { error: 'That’s further than half the drawing. Try a smaller distance.' }
  const picked = new Set(ids)
  const sel = doc.paths.filter((p) => picked.has(p.id))
  const { fill, unite, stroke, line } = tools(paper)
  const grown = (d: string): Item | null => {
    const shape = fill(d)
    // The edge of the area it fills, not its own line: that may be open, or cross itself inside the fill.
    const edge = stroke(parsePath(shape.pathData), 2 * Math.abs(o.by), o.by > 0 ? o.join : 'miter')
    if (!edge) return null
    return o.by > 0 ? unite([shape, edge]) : (shape.subtract(edge, { insert: false }) as Item)
  }
  /** One shape's offset: a line's is its stroke, wider or narrower. */
  const area = (p: DocPath): Item | null => {
    if (!p.stroke) return grown(p.d)
    // Round all over, its area moved out is just a wider line. Flat ends and sharp corners move out as a shape's do.
    if (p.line) {
      const own = line(p)
      return own && grown(write(own))
    }
    const width = p.stroke + 2 * o.by
    return width > 0 ? stroke(parsePath(p.d), width, 'round') : null
  }
  const style = ({ stroke, line: _, name: __, mask: ___, gradient, ...p }: DocPath, d: string, id: string): DocPath => ({ ...p, ...(gradient && !stroke ? { gradient } : {}), id, d })

  let made: { from: DocPath; d: string }[]
  if (o.together && sel.length > 1) {
    const solid = (p: DocPath) => (p.stroke ? line(p) : fill(p.d))
    const some = (items: (Item | null)[]) => items.filter((x) => x !== null)
    // Going out with round corners, each grown and then joined is the same outline as joined and then grown, and much
    // less work. Not with sharp ones: a corner inside another shape would run its point out through the edge.
    const each = o.by > 0 && o.join === 'round'
    const parts = some(sel.map(each ? area : solid))
    const all = parts.length ? unite(parts) : null
    const whole = all && !each ? grown(write(all)) : all
    // Going out it sits under them all, in the back one's color; going in, over them all, in the front one's.
    made = [{ from: o.by > 0 ? sel[0] : sel[sel.length - 1], d: writeAny(whole) }]
  } else made = sel.map((from) => ({ from, d: writeAny(area(from)) }))
  const kept = made.filter((m) => m.d)
  if (!kept.length) return { error: o.by > 0 ? 'There’s no area here to grow.' : 'Nothing is left that far in. Try a smaller distance.' }

  const by = new Map(kept.map((m) => [m.from.id, m]))
  const selected: string[] = []
  const paths = doc.paths.flatMap((p) => {
    const m = by.get(p.id)
    if (!m) {
      // Joined into one, they're gone; on its own, a shape too small to shrink that far stays as it is.
      if (o.keep || !picked.has(p.id)) return [p]
      if (o.together && sel.length > 1) return []
      selected.push(p.id)
      return [p]
    }
    const copy = style(p, m.d, o.keep ? newId() : p.id)
    selected.push(copy.id)
    return !o.keep ? [copy] : o.by > 0 ? [copy, p] : [p, copy]
  })
  return { doc: { ...doc, paths }, selected }
}
