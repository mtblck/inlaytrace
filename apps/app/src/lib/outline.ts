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
import { scopeFor } from './mirror'
import { parsePath, serializePath, type Pt, type Subpath } from './pathdata'
import { flatten } from './polyline'
import { strokeRings, type Join } from './strokeOutline'

type Paper = typeof PaperNS
type Item = InstanceType<Paper['PathItem']>
type Path = InstanceType<Paper['Path']>

/** Areas under a hundredth of a square pixel are leftovers of the joining, not shapes (as in lib/boolean.ts). */
const MIN_AREA = 0.01
/** The widest offset, as a share of the drawing's longer side: past it, a slip of the keys covers everything. */
export const MAX_OFFSET = 0.5

const areaOf = (item: Item) => Math.abs((item as unknown as { area?: number }).area ?? 0)

/** A result as path data, without the slivers. */
function write(item: Item): string {
  const kids = (item as unknown as { children?: Item[] }).children ?? [item]
  const d = kids.filter((k) => k.pathData && areaOf(k) >= MIN_AREA).map((k) => k.pathData)
  return d.length ? serializePath(parsePath(d.join(' '))) : ''
}

/** A stroke's area without the holes that aren't: a real one's middle is further than half the width from the line. */
function withoutPinholes(area: Item, line: Pt[], half: number): Item {
  const kids = [...((area as unknown as { children?: Path[] }).children ?? [])]
  for (const k of kids) {
    // paper's results run clockwise outside and the other way round a hole.
    if (k.clockwise) continue
    const p = k.interiorPoint
    if (line.some((a, i) => i > 0 && distToSegment(p, line[i - 1], a) < half)) k.remove()
  }
  return area
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const v = { x: b.x - a.x, y: b.y - a.y }
  const l = v.x * v.x + v.y * v.y
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * v.x + (p.y - a.y) * v.y) / l)) : 0
  return Math.hypot(p.x - a.x - t * v.x, p.y - a.y - t * v.y)
}

function tools(paper: Paper) {
  const s = scopeFor(paper)
  const item = (d: string) => new s.CompoundPath({ pathData: d, insert: false }) as Item
  const unite = (a: Item, b: Item) => a.unite(b, { insert: false }) as Item
  const stroke = (subs: Subpath[], width: number, join: Join): Item | null => {
    // Ring by ring: each is clean on its own before the next is added, and a closed line's pair makes one band.
    const parts = subs.flatMap((one) => {
      const rings = strokeRings([one], width, { join })
      if (!rings.length) return []
      const area = (item(serializePath(rings)) as unknown as { unite: (o?: unknown, opts?: object) => Item }).unite(undefined, { insert: false })
      return [withoutPinholes(area, flatten(one.closed ? { closed: false, nodes: [...one.nodes, one.nodes[0]] } : one, 24), width / 2)]
    })
    return parts.length ? parts.reduce(unite) : null
  }
  return { item, unite, stroke }
}

/** Each selected line as a filled shape of the area its stroke covers; filled shapes stay as they are. */
export function outlineStrokes(paper: Paper, doc: Doc, ids: string[]): BooleanResult {
  const picked = new Set(ids)
  const { stroke } = tools(paper)
  let changed = 0
  const paths = doc.paths.map((p) => {
    if (!picked.has(p.id) || !p.stroke) return p
    const area = stroke(parsePath(p.d), p.stroke, 'round')
    const d = area && write(area)
    if (!d) return p
    changed++
    const { stroke: _, gradient: __, ...rest } = p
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
  /** One outline round all the shapes together, not one for each. */
  together: boolean
}

/** The selection moved out (or in) by a distance all round. */
export function offsetShapes(paper: Paper, doc: Doc, ids: string[], o: OffsetOptions): BooleanResult {
  if (!o.by || !Number.isFinite(o.by)) return { error: 'Type a distance: above 0 to grow, below 0 to shrink.' }
  if (Math.abs(o.by) > MAX_OFFSET * Math.max(doc.width, doc.height)) return { error: 'That’s further than half the drawing. Try a smaller distance.' }
  const picked = new Set(ids)
  const sel = doc.paths.filter((p) => picked.has(p.id))
  const { item, unite, stroke } = tools(paper)
  const grown = (d: string): Item | null => {
    const shape = item(d)
    const edge = stroke(parsePath(d).filter((s) => s.closed), 2 * Math.abs(o.by), o.by > 0 ? o.join : 'miter')
    if (!edge) return null
    return o.by > 0 ? unite(shape, edge) : (shape.subtract(edge, { insert: false }) as Item)
  }
  /** One shape's offset: a line's is its stroke, wider or narrower. */
  const offset = (p: DocPath): string => {
    if (p.stroke) {
      const width = p.stroke + 2 * o.by
      const area = width > 0 ? stroke(parsePath(p.d), width, 'round') : null
      return area ? write(area) : ''
    }
    const area = grown(p.d)
    return area ? write(area) : ''
  }
  const style = ({ stroke: _, name: __, ...p }: DocPath, d: string, id: string): DocPath => ({ ...p, id, d })

  let made: { from: DocPath; d: string }[]
  if (o.together && sel.length > 1) {
    const all = sel
      .map((p) => (p.stroke ? stroke(parsePath(p.d), p.stroke, 'round') : item(p.d)))
      .filter((x) => x !== null)
      .reduce<Item | null>((a, b) => (a ? unite(a, b) : b), null)
    const area = all && grown(write(all))
    // Going out it sits under them all, in the back one's color; going in, over them all, in the front one's.
    made = [{ from: o.by > 0 ? sel[0] : sel[sel.length - 1], d: area ? write(area) : '' }]
  } else made = sel.map((from) => ({ from, d: offset(from) }))
  const kept = made.filter((m) => m.d)
  if (!kept.length) return { error: 'Nothing is left that far in. Try a smaller distance.' }

  const by = new Map(kept.map((m) => [m.from.id, m]))
  const selected: string[] = []
  const paths = doc.paths.flatMap((p) => {
    const m = by.get(p.id)
    if (!m) return !o.keep && picked.has(p.id) ? [] : [p]
    const copy = style(p, m.d, o.keep ? newId() : p.id)
    selected.push(copy.id)
    return !o.keep ? [copy] : o.by > 0 ? [copy, p] : [p, copy]
  })
  return { doc: { ...doc, paths }, selected }
}
