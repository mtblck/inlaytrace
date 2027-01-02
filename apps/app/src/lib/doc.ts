/**
 * The editable document: what the canvas shows and what gets exported.
 *
 * Two layers of edits sit on top of the trace:
 *  - Ink edits (recolour, remove) are a map keyed by the traced colour. They
 *    never touch geometry, so they survive re-tracing as long as the colour
 *    still comes out of the tracer, exactly as before the editor existed.
 *  - Geometry edits (mirror, node edits, deleting a shape) need paths of their
 *    own. The first one copies the trace into the edit state, "detaching" it;
 *    from then on a re-trace would throw that work away, so the app asks first.
 *
 * `Edits.doc` is null while attached, meaning "the current trace". Storing null
 * rather than a copy keeps undo honest across re-traces: undoing back to an
 * attached state shows the latest trace, not the one that was current when
 * the snapshot was taken.
 */
import { checkGradient, gradientMarkup, moveGradient, normalizeHex, type Gradient, type Trace } from './svg'
import { alongGroup, alongMarkup, clipId } from './alongMarkup'
import { svgIdOf } from './svgIds'
import { clipChain, clipMarkup, clipsOf, isMask, maskId, pruneMasks, type Clip } from './mask'
import { ancestry, cleanName, GROUP, newGroupId } from './groups'
import { mapPoints, parsePath, serializePath, type Pt } from './pathdata'
import { NO_INKS, type Edits, type InkEdits } from './edits'
import { checkLine, lineAttrs, type LineStyle } from './lineStyle'
import { withoutBackground, type StickerShapes } from './sticker'

/**
 * `fill` is the path's colour; with `stroke` (a width in px) the path is
 * stroked in it, not filled, and `line` is its ends, corners and dashes
 * (lineStyle.ts). With `gradient`, the path is filled with that
 * instead, and `fill` (its average colour) is the ink it belongs to: recolouring
 * that ink fills it flat. Paths with the same `group` are one group: they
 * select together, sit next to each other in paint order, and export as a <g>.
 * `opacity` (0–1, missing means 1) is the whole shape's (#209).
 */
export type DocPath = { id: string; d: string; fill: string; stroke?: number; line?: LineStyle; group?: string; gradient?: Gradient; opacity?: number; name?: string; text?: import('./textShape').TextInfo; /** The line of varying width it is (width.ts). */ varied?: import('./width').Varied; /** The group this shape is the clip mask of (mask.ts). */ mask?: string }
/** A path as drawn: its colour resolved, and what crops it. */
export type ShownPath = Omit<DocPath, 'mask'> & { clip?: Clip; /** A clip mask: selected and edited, never painted. */ mask?: true }
/**
 * What is known of a group beyond its members: its name, the group it is
 * inside (`parent`), and whether it is a layer. A path's `group` is the
 * innermost group it is in; a group with no entry is a plain one at the top.
 * A layer holds shapes and groups but never selects as one: a click on a shape
 * picks the outermost group under its layers (its "unit"), as a drawing
 * program does. Only a group whose ancestors are all layers counts as a layer.
 */
export type GroupInfo = { name?: string; parent?: string; layer?: true }
export type Doc = { width: number; height: number; paths: DocPath[]; groups?: Record<string, GroupInfo> }
/** `shaded`: every shape in it has a gradient, so its colour is an average, not one the tracer can merge. */
export type Ink = { hex: string; count: number; shaded?: boolean }
export * from './groups'
export { NO_EDITS, NO_INKS, type Edits, type InkEdits } from './edits'

const PATH_DATA = /^[\d\s,.eE+\-MmLlHhVvCcSsQqTtAaZz]*$/
const ID = /^[\w-]+$/

// Gradients are checked once each too, and only the checked copy is drawn.
const checkedGradients = new WeakMap<Gradient, Gradient | null>()
function safeGradient(g: Gradient) {
  let ok = checkedGradients.get(g)
  if (ok === undefined) {
    ok = checkGradient(g)
    checkedGradients.set(g, ok)
  }
  return ok
}

// Paths are immutable and shared between undo snapshots, so each one is
// checked once. Re-checking every path on every drag move cost ~75 ms a move
// on a 2,500-path trace.
const checked = new WeakMap<DocPath, boolean>()
function isSafe(p: DocPath) {
  let ok = checked.get(p)
  if (ok === undefined) {
    ok = !!p.d && typeof p.d === 'string' && PATH_DATA.test(p.d) && ID.test(p.id)
    checked.set(p, ok)
  }
  return ok
}

let nextId = 1
export const newId = () => `p${nextId++}`
/** After restoring a saved document, new ids must not reuse its ones. */
export function reserveIds(doc: Doc | null) {
  for (const p of doc?.paths ?? []) {
    const n = Number(p.id.slice(1))
    if (p.id.startsWith('p') && Number.isFinite(n) && n >= nextId) nextId = n + 1
  }
}

export function docFromTrace(trace: Trace): Doc {
  // An opened SVG's groups get ids of our own; its names are kept, cleaned.
  const ids = new Map<string, string>()
  const idOf = (g: string) => ids.get(g) ?? (ids.set(g, newGroupId()), ids.get(g)!)
  const groups: Record<string, GroupInfo> = {}
  for (const [g, info] of Object.entries(trace.groups ?? {})) {
    const name = cleanName(info.name)
    groups[idOf(g)] = { ...(name ? { name } : {}), ...(info.parent && trace.groups![info.parent] ? { parent: idOf(info.parent) } : {}), ...(info.layer ? { layer: true as const } : {}) }
  }
  // A mask whose shapes were left out (off the artboard) goes with them.
  return pruneMasks({
    width: trace.width,
    height: trace.height,
    paths: trace.paths.map((p) => {
      const name = cleanName(p.name)
      return {
        id: newId(),
        // Transforms are baked in so every edit works in one coordinate space.
        d: p.transform ? bakeTransform(p.d, p.transform) : p.d,
        fill: p.fill,
        ...(p.stroke ? { stroke: p.stroke, ...(p.line ? { line: p.line } : {}) } : {}),
        ...(p.gradient ? { gradient: p.transform ? moveGradient(p.gradient, parseTransform(p.transform)) : p.gradient } : {}),
        ...(p.group && trace.groups?.[p.group] ? { group: idOf(p.group), ...(p.mask === p.group ? { mask: idOf(p.group) } : {}) } : {}),
        ...(name ? { name } : {}),
      }
    }),
    ...(Object.keys(groups).length ? { groups } : {}),
  })
}

/** The document an edit should start from: the detached copy, or the trace. */
export const docOf = (edits: Edits, traced: Doc) => edits.doc ?? traced

/** Distinct fills, most-used first. Keyed by the traced colour, not the shown one. */
export function inksOf(doc: { paths: { fill: string; gradient?: Gradient; group?: string; mask?: string }[] }): Ink[] {
  const counts = new Map<string, number>()
  const flat = new Set<string>()
  for (const p of doc.paths) {
    if (isMask(p)) continue
    counts.set(p.fill, (counts.get(p.fill) ?? 0) + 1)
    if (!p.gradient) flat.add(p.fill)
  }
  return [...counts]
    .map(([hex, count]) => ({ hex, count, ...(flat.has(hex) ? {} : { shaded: true }) }))
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex))
}

/** The colour a path is drawn in, or null when its ink has been removed. */
export function shownFill(inks: InkEdits, fill: string): string | null {
  if (inks.removed.includes(fill)) return null
  return normalizeHex(inks.recolor[fill] ?? '') ?? fill
}

/** Paths as drawn: removed inks dropped, recolours applied, anything malformed skipped. */
export function visiblePaths(doc: Doc, inks: InkEdits, only?: string) {
  const out: ShownPath[] = []
  const clipOf = clipsOf(doc)
  for (const p of doc.paths) {
    if ((only && p.fill !== only) || isMask(p)) continue
    const fill = shownFill(inks, p.fill)
    // Edited `d` is ours, but it is still checked: this string becomes markup.
    if (!fill || !isSafe(p)) continue
    // A recoloured ink is drawn flat in its new colour, gradient or not.
    const gradient = p.gradient && !validStroke(p.stroke) && !inks.recolor[p.fill] ? safeGradient(p.gradient) : null
    const line = checkLine(p.line)
    const clip = clipOf?.(p.group)
    out.push({
      id: p.id,
      d: p.d,
      fill,
      ...(validStroke(p.stroke) ? { stroke: p.stroke, ...(line ? { line } : {}) } : {}),
      ...(p.group && GROUP.test(p.group) ? { group: p.group } : {}),
      ...(gradient ? { gradient } : {}),
      ...(validOpacity(p.opacity) ? { opacity: p.opacity } : {}),
      ...(cleanName(p.name) ? { name: cleanName(p.name) } : {}),
      ...(p.varied ? { varied: p.varied } : p.text ? { text: p.text } : {}),
      ...(clip ? { clip } : {}),
    })
  }
  return out
}

/**
 * The SVG to export. Nothing is drawn behind the paths unless a background is
 * set, so a removed colour leaves real transparency rather than a white box.
 */
export function buildSvg(doc: Doc, inks: InkEdits = NO_INKS, only?: string, background: string | null = null, sticker: StickerShapes | null = null): string {
  const w = Number(doc.width) || 0
  const h = Number(doc.height) || 0
  const view = sticker ? { x: sticker.box.x, y: sticker.box.y, w: sticker.box.width, h: sticker.box.height } : { x: 0, y: 0, w, h }
  // A sticker is the art on its backing: the drawing's background shape isn't part of it. Found among
  // all the shapes, as what is painted on a shape decides how much of it shows.
  const paths = visiblePaths(doc, inks, only)
  if (!sticker) return svgOf(paths, view, background, { w, h }, sticker, doc.groups)
  const all = only ? visiblePaths(doc, inks) : paths
  const art = new Set(withoutBackground(all, w, h).map((p) => p.id))
  return svgOf(paths.filter((p) => art.has(p.id)), view, background, { w, h }, sticker, doc.groups)
}

/** Some of the paths as drawn (`ids`), on their own SVG cropped to `view`: one object of the drawing (#195). */
export function buildSvgOf(doc: Doc, inks: InkEdits, ids: ReadonlySet<string>, view: { x: number; y: number; w: number; h: number }): string {
  return svgOf(visiblePaths(doc, inks).filter((p) => ids.has(p.id)), view, null, view, null, doc.groups)
}

/** The cut line's colour: magenta, which cutters and print shops read as "cut here", never ink. */
export const CUT_COLOR = '#ec008c'

/**
 * The shapes on a page `view`, with the background colour (`drawing` sized)
 * behind them, and a sticker's backing behind that and its cut line on top.
 */
function svgOf(paths: ShownPath[], view: { x: number; y: number; w: number; h: number }, background: string | null, drawing: { w: number; h: number }, sticker: StickerShapes | null, groups?: Record<string, GroupInfo>): string {
  const { w, h } = view
  const bg = background ? normalizeHex(background) : null
  const defs = paths.flatMap((p) => (!p.gradient || p.stroke ? [] : p.gradient.type === 'along' ? alongMarkup(p.id, p.d, p.gradient)?.defs ?? [] : [gradientMarkup(p.gradient, gradientId(p.id))])).concat(clipMarkup(paths))
  const body = [
    ...(defs.length ? ['<defs>', ...defs, '</defs>'] : []),
    // First, so they sit behind every shape: the sticker's backing, then the background.
    ...(sticker?.backing ? [`<path id="sticker-backing" d="${sticker.backing}" fill="${normalizeHex(sticker.fill) ?? '#ffffff'}"/>`] : []),
    ...(bg ? [`<rect width="${drawing.w}" height="${drawing.h}" fill="${bg}"/>`] : []),
    ...grouped(paths, groups),
    ...(sticker?.cut ? [cutLineMarkup(sticker)] : []),
  ].join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${view.x} ${view.y} ${w} ${h}">\n${body}\n</svg>\n`
}

/** The cut line, an unfilled hairline in its colour; named CutContour (a layer of that name) for print shops when asked. */
function cutLineMarkup(sticker: StickerShapes): string {
  const line = `<path id="cut-line" d="${sticker.cut}" fill="none" stroke="${normalizeHex(sticker.cutColor ?? '') ?? CUT_COLOR}" stroke-width="1" vector-effect="non-scaling-stroke"/>`
  return sticker.cutContour ? `<g id="CutContour">\n${line}\n</g>` : line
}

/** The id of a path's gradient in the exported SVG. */
const gradientId = (pathId: string) => `gr-${pathId}`

/**
 * Paths as markup, each group's run of paths wrapped in a <g>, groups inside
 * groups. A name is written as the id (spelled as Illustrator spells one, so
 * it reads back as the layer's or the shape's name there and in Inkscape), with
 * the name itself in data-name when the two differ.
 */
function grouped(paths: ShownPath[], groups?: Record<string, GroupInfo>) {
  type Node = { g: string; kids: (Node | ShownPath)[] }
  const tree = ancestry({ groups })
  const root: Node = { g: '', kids: [] }
  let open: Node[] = [root]
  for (const p of paths) {
    const chain = tree.chain(p.group)
    let keep = 1
    while (keep < open.length && open[keep].g === chain[keep - 1]) keep++
    open = open.slice(0, keep)
    for (const g of chain.slice(keep - 1)) {
      const node: Node = { g, kids: [] }
      open[open.length - 1].kids.push(node)
      open.push(node)
    }
    open[open.length - 1].kids.push(p)
  }
  // Ids already spoken for: ours for gradients and the sticker, and every unnamed group's own.
  const used = new Set(['sticker-backing', 'cut-line', 'CutContour', ...paths.flatMap((p) => [gradientId(p.id), clipId(p.id), ...clipChain(p.clip).map((c) => maskId(c.group))])])
  const clipped = new Set(paths.flatMap((p) => clipChain(p.clip).map((c) => c.group)))
  const unnamed = (n: Node | ShownPath) => ('kids' in n ? !cleanName(groups?.[n.g]?.name) : true)
  const reserve = (n: Node) => n.kids.forEach((k) => 'kids' in k && (unnamed(k) && used.add(k.g), reserve(k)))
  reserve(root)
  const named = (name: string | undefined, fallback?: string) => {
    if (!name) return fallback ? ` id="${fallback}"` : ''
    let id = svgIdOf(name)
    for (let n = 2; used.has(id); n++) id = `${svgIdOf(name)}_${n}`
    used.add(id)
    return ` id="${id}"${id === name ? '' : ` data-name="${escapeAttr(name)}"`}`
  }
  const emit = (n: Node | ShownPath, pad: string): string[] => {
    if (!('kids' in n)) return [pad + withAttrs(pathMarkup(n), named(cleanName(n.name)))]
    const name = cleanName(groups?.[n.g]?.name)
    // A group left with one member (the rest deleted) is just that member, unless it has a name to keep.
    if (!name && n.kids.length < 2 && !clipped.has(n.g)) return n.kids.flatMap((k) => emit(k, pad))
    const open = `${pad}<g${named(name, n.g)}${clipped.has(n.g) ? ` clip-path="url(#${maskId(n.g)})"` : ''}>`
    // A named group's only shape gets an id of its own (one no program reads as a name): the export's
    // optimizer folds a group into a lone child that has none, and the name would land on the shape.
    const only = n.kids.length === 1 && !('kids' in n.kids[0]) && !cleanName(n.kids[0].name) ? n.kids[0] : null
    if (only) {
      let k = 1
      while (used.has(`shape${k}`)) k++
      used.add(`shape${k}`)
      return [open, `${pad}  ${withAttrs(pathMarkup(only), ` id="shape${k}"`)}`, `${pad}</g>`]
    }
    return [open, ...n.kids.flatMap((k) => emit(k, `${pad}  `)), `${pad}</g>`]
  }
  return root.kids.flatMap((k) => emit(k, ''))
}

export { nameOfSvgId, svgIdOf } from './svgIds'

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const validStroke = (s: unknown): s is number => typeof s === 'number' && Number.isFinite(s) && s > 0
/** An opacity worth writing: 0 up to (not including) 1. */
export const validOpacity = (o: unknown): o is number => typeof o === 'number' && Number.isFinite(o) && o >= 0 && o < 1

/** Attributes (an id, a name) added to a shape's own element: its <path>, or the <g> a gradient along a line is drawn in. */
const withAttrs = (markup: string, attrs: string) => markup.replace(/^<(path|g)\b/, (m) => m + attrs)

/** One path as markup: filled (with its gradient, its colour the fallback), or a stroke in its colour. */
export function pathMarkup(p: { id?: string; d: string; fill: string; stroke?: number; line?: LineStyle; gradient?: Gradient; opacity?: number }) {
  const op = validOpacity(p.opacity) ? ` opacity="${Math.round(p.opacity * 1000) / 1000}"` : ''
  if (!p.stroke && p.gradient?.type === 'along' && p.id) return alongGroup(p.id, p.d, p.fill, p.gradient, op) ?? `<path d="${p.d}" fill="${p.fill}"${op}/>`
  if (p.stroke) return `<path d="${p.d}" fill="none" stroke="${p.fill}" stroke-width="${Math.round(p.stroke * 100) / 100}"${lineAttrs(p.line, p.stroke)}${op}/>`
  return p.gradient && p.id ? `<path d="${p.d}" fill="url(#${gradientId(p.id)}) ${p.fill}"${op}/>` : `<path d="${p.d}" fill="${p.fill}"${op}/>`
}

/** How many paths are lines (strokes), not filled shapes. */
export const strokeCount = (doc: Doc) => doc.paths.reduce((n, p) => n + (p.stroke ? 1 : 0), 0)
/**
 * A trace drawn mostly in lines (Centerline, Line art), where Fill, Gradient,
 * Eraser and Knife have no filled shapes to work on. A lone hairline in a
 * Logo or Illustration doesn't make one: those tools pass over lines anyway.
 */
export const isLineTrace = (doc: Doc) => strokeCount(doc) * 2 > doc.paths.length

// ---- Ink edits ------------------------------------------------------------

export function recolorInk(inks: InkEdits, hex: string, to: string | null): InkEdits {
  // Replacing with transparent is removing: one representation, one undo step.
  if (to === null) return removeInk(inks, hex)
  const next = normalizeHex(to)
  if (!next) return inks
  const recolor = { ...inks.recolor }
  if (next === hex) delete recolor[hex]
  else recolor[hex] = next
  return { recolor, removed: inks.removed.filter((h) => h !== hex) }
}

/**
 * Hidden or locked ids after flagging `ids` on or off (#209): just those ids,
 * so one shape of a group can be hidden (the Layers list flags a whole group
 * by passing its members). Ids no longer in the doc drop out, so a later shape
 * that happens to reuse one isn't born hidden.
 */
export function flagIds(doc: Doc, cur: string[], ids: string[], on: boolean): string[] {
  const all = new Set(ids)
  const exists = new Set(doc.paths.map((p) => p.id))
  return (on ? [...new Set([...cur, ...all])] : cur.filter((id) => !all.has(id))).filter((id) => exists.has(id))
}

export const removeInk = (inks: InkEdits, hex: string): InkEdits =>
  inks.removed.includes(hex) ? inks : { ...inks, removed: [...inks.removed, hex] }

export const restoreInk = (inks: InkEdits, hex: string): InkEdits => {
  const recolor = { ...inks.recolor }
  delete recolor[hex]
  return { recolor, removed: inks.removed.filter((h) => h !== hex) }
}

// ---- Geometry edits ---------------------------------------------------------

export const replacePath = (doc: Doc, id: string, d: string): Doc => ({ ...doc, paths: doc.paths.map((p) => (p.id === id ? { ...p, d } : p)) })

export const deletePath = (doc: Doc, id: string): Doc => ({ ...doc, paths: doc.paths.filter((p) => p.id !== id) })

// ---- Transforms -------------------------------------------------------------

export type Matrix = [number, number, number, number, number, number]

/**
 * VTracer 1.0 does not emit transforms, but older builds wrote
 * `translate(x,y)` on every path and parseTrace accepts them, so they are
 * resolved here rather than silently mis-edited later.
 */
export function bakeTransform(d: string, transform: string): string {
  const m = parseTransform(transform)
  if (!m) return d
  const [a, b, c, dd, e, f] = m
  const apply = (p: Pt) => ({ x: a * p.x + c * p.y + e, y: b * p.x + dd * p.y + f })
  return serializePath(mapPoints(parsePath(d), apply))
}

export function parseTransform(t: string): Matrix | null {
  let m: Matrix = [1, 0, 0, 1, 0, 0]
  const re = /(\w+)\s*\(([^)]*)\)/g
  let hit = false
  for (const [, fn, args] of t.matchAll(re)) {
    hit = true
    const v = args.split(/[\s,]+/).filter(Boolean).map(Number)
    let n: Matrix
    if (fn === 'translate') n = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]
    else if (fn === 'scale') n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]
    else if (fn === 'matrix' && v.length === 6) n = v as Matrix
    else if (fn === 'skewX') n = [1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0]
    else if (fn === 'skewY') n = [1, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]
    else if (fn === 'rotate') {
      const r = ((v[0] ?? 0) * Math.PI) / 180
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0]
      const cos = Math.cos(r)
      const sin = Math.sin(r)
      n = [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy]
    } else return null
    if (n.some((x) => !Number.isFinite(x))) return null
    m = multiply(m, n)
  }
  return hit ? m : null
}

export const multiply = ([a, b, c, d, e, f]: Matrix, [A, B, C, D, E, F]: Matrix): Matrix => [
  a * A + c * B,
  b * A + d * B,
  a * C + c * D,
  b * C + d * D,
  a * E + c * F + e,
  b * E + d * F + f,
]
