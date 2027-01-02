/**
 * The drawing with its clip masks worked in: each masked shape cut to what
 * shows of it, and the masks gone. Every file but a saved session is made
 * from this, since cutting machines and many programs skip SVG's clip paths.
 * Loads, with paper.js, when a drawing has a mask.
 */
import type PaperNS from 'paper/dist/paper-core'
import { lineRings } from './dashes'
import type { Doc, DocPath } from './doc'
import { clipChain, clipsOf, isMask, type Clip } from './mask'
import { scopeFor } from './mirror'
import { loadPaper } from './paper'
import { parsePath, serializePath } from './pathdata'
import { pathBounds, type Box } from './transform'

type Paper = typeof PaperNS
type Item = InstanceType<Paper['PathItem']>

/** Below this area (px²) what's left is a sliver of rounding. */
const MIN_AREA = 0.01

/** `lines`: cut a line along its length and keep it a line, for files that draw lines with no width (DXF, laser). Otherwise it becomes the area that shows. */
export function flattenMasks(paper: Paper, doc: Doc, lines = false): Doc {
  const clipOf = clipsOf(doc)
  if (!clipOf) return doc
  const s = scopeFor(paper)
  const areas = new Map<Clip, Item>()
  const areaOf = (c: Clip): Item => {
    let a = areas.get(c)
    if (!a) {
      a = c.masks.map((m) => new s.CompoundPath({ pathData: closed(m.d), insert: false }) as Item).reduce((x, y) => x.unite(y, { insert: false }) as Item)
      areas.set(c, a)
    }
    return a
  }
  /** The whole of what crops a shape, as one area. */
  const whole = new Map<Clip, Item>()
  const regionOf = (c: Clip): Item => {
    let r = whole.get(c)
    if (!r) whole.set(c, (r = clipChain(c).map(areaOf).reduce((x, y) => x.intersect(y, { insert: false }) as Item)))
    return r
  }
  // Most shapes of a detailed drawing are nowhere near a mask's edge, and need no cutting.
  const edges = new Map<Item, Box[]>()
  const placeIn = (region: Item, b: Box): 'in' | 'out' | 'across' => {
    let boxes = edges.get(region)
    if (!boxes) {
      const curves = (region as unknown as { curves: { bounds: { x: number; y: number; width: number; height: number } }[] }).curves
      edges.set(region, (boxes = curves.map((c) => ({ x: c.bounds.x, y: c.bounds.y, w: c.bounds.width, h: c.bounds.height }))))
    }
    const near = 0.01
    if (boxes.some((c) => c.x <= b.x + b.w + near && c.x + c.w >= b.x - near && c.y <= b.y + b.h + near && c.y + c.h >= b.y - near)) return 'across'
    return region.contains(new s.Point(b.x + b.w / 2, b.y + b.h / 2)) ? 'in' : 'out'
  }
  const paths = doc.paths.flatMap((p): DocPath[] => {
    if (isMask(p)) return []
    const clip = clipOf(p.group)
    if (!clip) return [p]
    const region = regionOf(clip)
    const b = pathBounds(p.d)
    const e = (p.stroke ?? 0) * 2 // a sharp corner reaches past half the width
    if (!b || region.isEmpty() || !region.bounds.intersects(new s.Rectangle(b.x - e, b.y - e, b.w + 2 * e || 1e-6, b.h + 2 * e || 1e-6))) return []
    const where = placeIn(region, { x: b.x - e, y: b.y - e, w: b.w + 2 * e, h: b.h + 2 * e })
    if (where === 'in') return [p]
    if (where === 'out') return []
    if (p.stroke && lines) {
      const d = cropLine(s, p.d, region)
      return d ? [{ ...p, d }] : []
    }
    const rings = p.stroke ? lineRings(parsePath(p.d), p.stroke, p.line) : null
    if (p.stroke && !rings) {
      // Too many dashes to outline: cropped along its length instead.
      const d = cropLine(s, p.d, region)
      return d ? [{ ...p, d }] : []
    }
    const item = new s.CompoundPath({ pathData: rings ? serializePath(rings) : closed(p.d), insert: false }) as Item
    const shown = item.intersect(region, { insert: false }) as Item
    const left = areaSize(shown)
    if (left < MIN_AREA) return []
    // All of it shows: as it was, a line still a line.
    if (Math.abs(left - areaSize(item.unite(undefined as never, { insert: false }) as Item)) < MIN_AREA) return [p]
    const { stroke: _, line: __, ...rest } = p
    return [{ ...rest, d: serializePath(parsePath(shown.pathData)) }]
  })
  return { ...doc, paths }
}

const closed = (d: string) => serializePath(parsePath(d).map((sub) => ({ ...sub, closed: true })))
const areaSize = (item: Item) => Math.abs((item as unknown as { area?: number }).area ?? 0)

/** The stretches of a line inside `region`. */
function cropLine(s: InstanceType<Paper['PaperScope']>, d: string, region: Item): string {
  const out: string[] = []
  for (const sub of parsePath(d)) {
    const open = sub.closed && sub.nodes.length > 1 ? { closed: false, nodes: [...sub.nodes, sub.nodes[0]] } : { ...sub, closed: false }
    const line = new s.Path({ pathData: serializePath([open]), insert: false })
    const kept = line.intersect(region, { insert: false, trace: false }) as Item & { length?: number }
    const length = (i: Item): number => (i.children?.length ? i.children.reduce((n, c) => n + length(c as Item), 0) : ((i as { length?: number }).length ?? 0))
    if (line.length - length(kept) < 1e-3) out.push(serializePath([sub]))
    else if (length(kept) > 1e-3) out.push(serializePath(parsePath(kept.pathData)))
  }
  return out.join('')
}

/** Worked out once a drawing: the preview's is the download's. */
const kept = [new WeakMap<Doc, Doc>(), new WeakMap<Doc, Doc>()]
export async function flatten(doc: Doc, lines: boolean): Promise<Doc> {
  const paper = await loadPaper()
  const was = kept[+lines].get(doc)
  if (was) return was
  const flat = flattenMasks(paper, doc, lines)
  kept[+lines].set(doc, flat)
  return flat
}
