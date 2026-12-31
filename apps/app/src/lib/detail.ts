/**
 * More detail in one area: the part of the image painted with Clean up's
 * Detail brush is traced again on its own at twice the size, and its shapes
 * are set into the trace in place of what was there (state/pipeline/useDetail).
 *
 * Tracing the whole image at 2× with only that part sharp costs as much as 2×
 * everywhere (docs/design-notes.md), so the area gets a trace of its own: its
 * box, enlarged, traced with the trace's own colors so the two agree, and cut
 * every shape out ("tiled") so none of its shapes overlap another. Then:
 *
 *  - each traced shape that reaches into the area loses the part inside it,
 *    except one that holds the whole area (a background, the face under the
 *    eyes): that stays whole underneath, as the tracer itself writes such a
 *    shape when shapes are cut out or stacked, so no hairline shows round the
 *    area. With Tiled, nothing overlaps, so it is cut too;
 *  - the area's shapes are cut to the area, and each joins a cut traced shape
 *    of its color that it meets, so a shape crossing the edge stays one shape.
 *    Except with Tiled, they're cut to the area grown by GROW, so they lie a
 *    hair over the traced shapes they meet: two shapes that only touch show a
 *    hairline of what's under them along the edge, as anti-aliasing draws them;
 *  - the rest go on top, and text set as type stays on top of everything.
 *
 * Lines (Outline art's, Centerline's) are split where they cross the edge.
 * The booleans are paper.js's, passed in as in lib/mirror.ts.
 */
import type PaperNS from 'paper/dist/paper-core'
import { paintOut, type TextRun } from '../engine/text/match'
import type { Source } from './image'
import { dabAt } from './cleanupPixels'
import { nearestColor } from './colors'
import type { MaskStroke } from './cleanup'
import { scopeFor } from './mirror'
import { mapPoints, parsePath, serializePath } from './pathdata'
import { moveGradient, type Trace, type TracedPath } from './svg'

type Paper = typeof PaperNS
export type Item = InstanceType<Paper['PathItem']>

/** How many times the trace's own size the area is traced at, at most; and the long edge it may not pass. */
export const DETAIL_SCALE = 2
export const DETAIL_MAX_EDGE = 3200
/** How far, in the trace's pixels, the area's shapes reach over the traced ones round them (not with Tiled). */
export const GROW = 0.75

export type Box = { x: number; y: number; width: number; height: number }

/**
 * The painted area, in the trace's pixels (`width` × `height`), as path data: each Detail stroke's dabs added, each
 * Less detail stroke's taken away, in order. Dabs closer than a quarter of their radius add nothing, so they're skipped.
 * `grow` widens each Detail dab and narrows each Less detail one by that many pixels.
 */
export function areaOf(paper: Paper, strokes: MaskStroke[], width: number, height: number, grow = 0): Item | null {
  const s = scopeFor(paper)
  let area: Item | null = null
  for (const op of strokes) {
    const dabs: Item[] = []
    // Where the dabs go is worked out from the brush as painted, so a grown area has its dabs in the same places:
    // with fewer of them, the dips between dabs would be deeper than it is grown.
    let last: { x: number; y: number; r: number } | null = null
    const dab = (x: number, y: number, r: number) => dabs.push(new s.Path.Circle({ center: [x, y], radius: Math.max(0.01, r + (op.tool === 'plain' ? -grow : grow)), insert: false }))
    for (let i = 0; i < op.points.length; i += 3) {
      const d = dabAt({ width, height }, op, op.points[i], op.points[i + 1], op.points[i + 2])
      if (d.r <= 0 || (last && Math.hypot(d.x - last.x, d.y - last.y) < Math.min(d.r, last.r) / 4 && i + 3 < op.points.length)) continue
      // Dabs further apart than a quarter of their radius get dabs between, so the edge dips by a fraction of a pixel.
      if (last) {
        const n = Math.ceil(Math.hypot(d.x - last.x, d.y - last.y) / (Math.min(d.r, last.r) / 4))
        for (let k = 1; k < n; k++) dab(last.x + ((d.x - last.x) * k) / n, last.y + ((d.y - last.y) * k) / n, last.r + ((d.r - last.r) * k) / n)
      }
      dab(d.x, d.y, d.r)
      last = d
    }
    if (!dabs.length) continue
    let stroke: Item = dabs[0]
    for (const d of dabs.slice(1)) stroke = stroke.unite(d, { insert: false }) as Item
    area = op.tool === 'plain' ? (area ? (area.subtract(stroke, { insert: false }) as Item) : null) : area ? (area.unite(stroke, { insert: false }) as Item) : stroke
  }
  if (!area || isEmpty(area)) return null
  const page = new s.Path.Rectangle({ from: [0, 0], to: [width, height], insert: false })
  area = area.intersect(page, { insert: false }) as Item
  return isEmpty(area) ? null : area
}

/** The box round the area that is traced again, a few pixels bigger (so its edge isn't at the picture's), on the picture, in whole pixels. */
export function boxOf(area: Item, width: number, height: number): Box {
  const b = area.bounds
  const pad = 4
  const x = Math.max(0, Math.floor(b.left - pad))
  const y = Math.max(0, Math.floor(b.top - pad))
  return { x, y, width: Math.min(width, Math.ceil(b.right + pad)) - x, height: Math.min(height, Math.ceil(b.bottom + pad)) - y }
}

/** How many times the trace's size the box is traced at: DETAIL_SCALE, or less for a big box. Under 1.25 there's no point. */
export const scaleFor = (box: Box) => Math.min(DETAIL_SCALE, DETAIL_MAX_EDGE / Math.max(box.width, box.height))

/**
 * The trace's flat colors (`all`), and those of the shapes that reach into the area (`near`): the area is traced
 * picking as many colors as it has near it, as the tracer would, then each is taken to the nearest of `all`
 * (`inPalette`). Tracing it in exactly `all` instead skips the tracer's own clean-up of shades: a face came out
 * patched with a shade of its skin.
 */
export function paletteOf(paper: Paper, trace: Trace, area: Item, textPaths = 0) {
  const s = scopeFor(paper)
  const all = new Set<string>()
  const near = new Set<string>()
  const reach = area.bounds
  for (const p of trace.paths.slice(0, trace.paths.length - textPaths)) {
    if (!/^#[0-9a-f]{6}$/i.test(p.fill)) continue
    const hex = p.fill.toLowerCase()
    all.add(hex)
    if (!near.has(hex) && new s.CompoundPath({ pathData: p.d, insert: false }).bounds.intersects(reach)) near.add(hex)
  }
  return { all: [...all], near: near.size }
}

/** `trace` with each flat color taken to the nearest of `palette` (gradients keep theirs). */
export const inPalette = (trace: Trace, palette: string[]): Trace => (palette.length ? { ...trace, paths: trace.paths.map((p) => ({ ...p, fill: nearestColor(p.fill, palette) })) } : trace)

/**
 * `trace` with `area` traced again: `detail` is the box's trace, at `k` times the trace's size. Its last
 * `textPaths` paths are text set as type, left as they are and kept on top. `tiled`: the trace cuts every shape out,
 * so no shape is kept whole under the area, and none reaches over another. `grown`: the area grown by GROW, which
 * the area's shapes are cut to otherwise.
 */
export function setInDetail(paper: Paper, trace: Trace, detail: Trace, area: Item, box: Box, k: number, { textPaths = 0, tiled = false, grown = area }: { textPaths?: number; tiled?: boolean; grown?: Item } = {}): Trace {
  const clip = tiled ? area : grown
  const s = scopeFor(paper)
  const text = trace.paths.slice(trace.paths.length - textPaths)
  const reach = area.bounds
  const out: TracedPath[] = []
  /** Cut shapes, by index in `out`, that an area shape of their color may join. */
  const cut: number[] = []
  for (const p of trace.paths.slice(0, trace.paths.length - textPaths)) {
    const item = new s.CompoundPath({ pathData: p.d, insert: false })
    if (!item.bounds.intersects(reach)) {
      out.push(p)
      continue
    }
    if (!p.stroke) {
      if (!tiled && item.bounds.contains(reach) && isEmpty(area.subtract(item, { insert: false }) as Item)) {
        out.push(p)
        continue
      }
      const rest = item.subtract(area, { insert: false }) as Item
      if (isEmpty(rest)) continue
      if (rest.pathData === item.pathData) {
        out.push(p)
        continue
      }
      if (!p.gradient) cut.push(out.length)
      out.push({ ...p, d: serializePath(parsePath(rest.pathData)) })
      continue
    }
    const rest = item.subtract(area, { insert: false, trace: false }) as Item
    if (rest.pathData) out.push({ ...p, d: serializePath(parsePath(rest.pathData)) })
  }

  // The area's shapes, from the box's pixels to the trace's.
  const back = (x: number, y: number) => ({ x: box.x + x / k, y: box.y + y / k })
  const on: TracedPath[] = []
  for (const p of detail.paths) {
    const d = serializePath(mapPoints(parsePath(p.d), (pt) => back(pt.x, pt.y)))
    if (!d) continue
    const item = new s.CompoundPath({ pathData: d, insert: false })
    const inside = item.intersect(p.stroke ? area : clip, { insert: false, ...(p.stroke ? { trace: false } : {}) }) as Item
    if (p.stroke ? !inside.pathData : isEmpty(inside)) continue
    const moved: TracedPath = {
      ...p,
      d: serializePath(parsePath(inside.pathData)),
      ...(p.stroke ? { stroke: p.stroke / k } : {}),
      ...(p.gradient ? { gradient: moveGradient(p.gradient, [1 / k, 0, 0, 1 / k, box.x, box.y]) } : {}),
    }
    // A flat shape that meets a cut shape of its color joins it, so a shape crossing the edge stays one.
    const fill = moved.fill.toLowerCase()
    const join = !moved.stroke && !moved.gradient ? cut.find((i) => out[i].fill.toLowerCase() === fill && touches(s, out[i].d, inside)) : undefined
    if (join === undefined) {
      on.push(moved)
      continue
    }
    const whole = new s.CompoundPath({ pathData: out[join].d, insert: false }).unite(inside, { insert: false }) as Item
    out[join] = { ...out[join], d: serializePath(parsePath(whole.pathData)) }
  }
  return { ...trace, paths: [...out, ...on, ...text] }
}

/** Whether the shape `d` and `item` meet: they overlap (a grown area's shapes do), or their outlines touch (pieces cut along the same edge). */
function touches(s: ReturnType<typeof scopeFor>, d: string, item: Item) {
  const other = new s.CompoundPath({ pathData: d, insert: false })
  if (!other.bounds.expand(1).intersects(item.bounds)) return false
  return !isEmpty(other.intersect(item, { insert: false }) as Item) || other.getIntersections(item).length > 0
}

function isEmpty(item: Item) {
  return !item.pathData || Math.abs((item as InstanceType<Paper['Path']>).area ?? 0) < 1e-6 || item.bounds.isEmpty()
}

/** The box's pixels from the image traced, at `k` times the trace's size, with text set as type painted out as the trace's own pixels are. */
/** `pixel`: scaled up by whole pixels, unsmoothed, as Pixel art's image is. */
export function cropOf(source: Source, traced: Trace, box: Box, k: number, text: TextRun[], pixel = false) {
  const f = source.bitmap.width / traced.width
  const width = Math.max(1, Math.round(box.width * k))
  const height = Math.max(1, Math.round(box.height * k))
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingEnabled = !pixel
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source.bitmap, box.x * f, box.y * f, box.width * f, box.height * f, 0, 0, width, height)
  const rgba = ctx.getImageData(0, 0, width, height).data
  if (text.length) {
    // The runs are in the image's pixels: moved to the box's corner, then scaled to the crop's.
    const dx = box.x * f
    const dy = box.y * f
    const runs = text.map((r) => ({
      ...r,
      d: serializePath(mapPoints(parsePath(r.d), (p) => ({ x: p.x - dx, y: p.y - dy }))),
      boxes: r.boxes.map((b) => ({ ...b, x0: b.x0 - dx, x1: b.x1 - dx, y0: b.y0 - dy, y1: b.y1 - dy })),
    }))
    paintOut(rgba, width, height, runs, width / (box.width * f))
  }
  return { rgba, width, height }
}
