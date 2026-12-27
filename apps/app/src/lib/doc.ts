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
import { mapPoints, parsePath, serializePath, type Pt } from './pathdata'
import type { CleanupOp } from './cleanup'
import { withoutBackground, type StickerSettings, type StickerShapes } from './sticker'

/**
 * `fill` is the path's colour; with `stroke` (a width in px) the path is
 * stroked in it, not filled. With `gradient`, the path is filled with that
 * instead, and `fill` (its average colour) is the ink it belongs to: recolouring
 * that ink fills it flat. Paths with the same `group` are one group: they
 * select together, sit next to each other in paint order, and export as a <g>.
 * `opacity` (0–1, missing means 1) is the whole shape's (#209).
 */
export type DocPath = { id: string; d: string; fill: string; stroke?: number; group?: string; gradient?: Gradient; opacity?: number; name?: string }
/** A path as drawn, its colour resolved. */
export type ShownPath = DocPath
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
export type InkEdits = { recolor: Record<string, string>; removed: string[] }
/**
 * `background` is a colour behind every shape, or null for transparent. Like
 * ink edits it never touches geometry, so it survives re-tracing; it only
 * shows where shapes are removed or a colour is deleted. `cleanup` is Clean
 * up's list of edits to the image (lib/cleanup.ts), replayed onto the original
 * before tracing; missing means none. `hidden` and `locked` (#209) are path
 * ids set aside while editing: a hidden shape isn't drawn on the canvas and a
 * locked one can't be selected, but both export as usual. They're edits, so
 * undo steps through them and the session keeps them.
 */
export type Edits = { inks: InkEdits; doc: Doc | null; background: string | null; cleanup?: CleanupOp[]; hidden?: string[]; locked?: string[]; sticker?: StickerSettings | null }
/** `shaded`: every shape in it has a gradient, so its colour is an average, not one the tracer can merge. */
export type Ink = { hex: string; count: number; shaded?: boolean }

export const NO_INKS: InkEdits = { recolor: {}, removed: [] }
export const NO_EDITS: Edits = { inks: NO_INKS, doc: null, background: null }

/**
 * Anything here that opening another image would throw away: shape edits,
 * ink and background edits, Clean up's changes, hidden or locked shapes and
 * the sticker. Re-tracing keeps all but the shapes, so it asks on `doc` alone.
 */
export const hasEdits = (e: Edits) =>
  e.doc !== null ||
  e.background !== null ||
  e.inks.removed.length > 0 ||
  Object.keys(e.inks.recolor).length > 0 ||
  (e.cleanup?.length ?? 0) > 0 ||
  (e.hidden?.length ?? 0) > 0 ||
  (e.locked?.length ?? 0) > 0 ||
  !!e.sticker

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
  return {
    width: trace.width,
    height: trace.height,
    paths: trace.paths.map((p) => {
      const name = cleanName(p.name)
      return {
        id: newId(),
        // Transforms are baked in so every edit works in one coordinate space.
        d: p.transform ? bakeTransform(p.d, p.transform) : p.d,
        fill: p.fill,
        ...(p.stroke ? { stroke: p.stroke } : {}),
        ...(p.gradient ? { gradient: p.transform ? moveGradient(p.gradient, parseTransform(p.transform)) : p.gradient } : {}),
        ...(p.group && trace.groups?.[p.group] ? { group: idOf(p.group) } : {}),
        ...(name ? { name } : {}),
      }
    }),
    ...(Object.keys(groups).length ? { groups } : {}),
  }
}

/** A name as kept: one line of at most 80 characters, or nothing. It is only ever shown as text and written escaped. */
export function cleanName(name: unknown): string | undefined {
  if (typeof name !== 'string') return undefined
  // eslint-disable-next-line no-control-regex
  const s = name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim()
  return s || undefined
}

/** The document an edit should start from: the detached copy, or the trace. */
export const docOf = (edits: Edits, traced: Doc) => edits.doc ?? traced

/** Distinct fills, most-used first. Keyed by the traced colour, not the shown one. */
export function inksOf(doc: { paths: { fill: string; gradient?: Gradient }[] }): Ink[] {
  const counts = new Map<string, number>()
  const flat = new Set<string>()
  for (const p of doc.paths) {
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
  for (const p of doc.paths) {
    if (only && p.fill !== only) continue
    const fill = shownFill(inks, p.fill)
    // Edited `d` is ours, but it is still checked: this string becomes markup.
    if (!fill || !isSafe(p)) continue
    // A recoloured ink is drawn flat in its new colour, gradient or not.
    const gradient = p.gradient && !validStroke(p.stroke) && !inks.recolor[p.fill] ? safeGradient(p.gradient) : null
    out.push({
      id: p.id,
      d: p.d,
      fill,
      ...(validStroke(p.stroke) ? { stroke: p.stroke } : {}),
      ...(p.group && GROUP.test(p.group) ? { group: p.group } : {}),
      ...(gradient ? { gradient } : {}),
      ...(validOpacity(p.opacity) ? { opacity: p.opacity } : {}),
      ...(cleanName(p.name) ? { name: cleanName(p.name) } : {}),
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
  const defs = paths.flatMap((p) => (p.gradient ? [gradientMarkup(p.gradient, gradientId(p.id))] : []))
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
  const used = new Set(['sticker-backing', 'cut-line', 'CutContour', ...paths.map((p) => gradientId(p.id))])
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
    if (!('kids' in n)) return [pad + pathMarkup(n).replace(/^<path/, `<path${named(cleanName(n.name))}`)]
    const name = cleanName(groups?.[n.g]?.name)
    // A group left with one member (the rest deleted) is just that member, unless it has a name to keep.
    if (!name && n.kids.length < 2) return n.kids.flatMap((k) => emit(k, pad))
    const open = `${pad}<g${named(name, n.g)}>`
    // A named group's only shape gets an id of its own (one no program reads as a name): the export's
    // optimizer folds a group into a lone child that has none, and the name would land on the shape.
    const only = n.kids.length === 1 && !('kids' in n.kids[0]) && !cleanName(n.kids[0].name) ? n.kids[0] : null
    if (only) {
      let k = 1
      while (used.has(`shape${k}`)) k++
      used.add(`shape${k}`)
      return [open, `${pad}  ${pathMarkup(only).replace(/^<path/, `<path id="shape${k}"`)}`, `${pad}</g>`]
    }
    return [open, ...n.kids.flatMap((k) => emit(k, `${pad}  `)), `${pad}</g>`]
  }
  return root.kids.flatMap((k) => emit(k, ''))
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A name as an SVG id, the way Illustrator writes one: anything but letters, digits, - and _ (and a leading digit) as _xHEX_. */
export function svgIdOf(name: string): string {
  const hex = (c: string) => `_x${c.codePointAt(0)!.toString(16).toUpperCase()}_`
  return [...name].map((c, i) => (/[A-Za-z_-]/.test(c) || (i > 0 && /\d/.test(c)) ? c : hex(c))).join('')
}

/** The name an id spells (`Layer_x20_1` is "Layer 1"; Illustrator also writes a plain _ for a space). */
export function nameOfSvgId(id: string): string {
  return id.replace(/_x([0-9A-Fa-f]{1,6})_/g, (m, h: string) => {
    const n = Number.parseInt(h, 16)
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m
  })
}

const GROUP = /^g\d+$/
const validStroke = (s: unknown): s is number => typeof s === 'number' && Number.isFinite(s) && s > 0
/** An opacity worth writing: 0 up to (not including) 1. */
export const validOpacity = (o: unknown): o is number => typeof o === 'number' && Number.isFinite(o) && o >= 0 && o < 1

/** One path as markup: filled (with its gradient, its colour the fallback), or a round-capped stroke in its colour. */
export function pathMarkup(p: { id?: string; d: string; fill: string; stroke?: number; gradient?: Gradient; opacity?: number }) {
  const op = validOpacity(p.opacity) ? ` opacity="${Math.round(p.opacity * 1000) / 1000}"` : ''
  if (p.stroke) return `<path d="${p.d}" fill="none" stroke="${p.fill}" stroke-width="${Math.round(p.stroke * 100) / 100}" stroke-linecap="round" stroke-linejoin="round"${op}/>`
  return p.gradient && p.id ? `<path d="${p.d}" fill="url(#${gradientId(p.id)}) ${p.fill}"${op}/>` : `<path d="${p.d}" fill="${p.fill}"${op}/>`
}

/** Whether a document draws strokes (centerline) rather than filled shapes. */
export const hasStrokes = (doc: Doc) => doc.paths.some((p) => p.stroke)
/** How many paths are lines (strokes), not filled shapes. */
export const strokeCount = (doc: Doc) => doc.paths.reduce((n, p) => n + (p.stroke ? 1 : 0), 0)
/**
 * A trace drawn mostly in lines (Centerline, Line art), where Fill, Gradient,
 * Eraser and Knife have no filled shapes to work on. A lone hairline in a
 * Logo or Illustration doesn't make one: those tools pass over lines anyway.
 */
export const isLineTrace = (doc: Doc) => strokeCount(doc) * 2 > doc.paths.length

/**
 * One SVG per remaining ink, each in the ink's (possibly recoloured) colour,
 * plus the background as layer 00 when there is one.
 */
export function layerFiles(doc: Doc, inks: InkEdits, baseName: string, background: string | null = null) {
  const bg = background ? normalizeHex(background) : null
  const files = inksOf(doc)
    .filter((ink) => !inks.removed.includes(ink.hex))
    .map((ink, i) => {
      const shown = shownFill(inks, ink.hex)!
      return {
        name: `${baseName}-${String(i + 1).padStart(2, '0')}-${shown.slice(1)}.svg`,
        svg: buildSvg(doc, inks, ink.hex),
      }
    })
  if (!bg) return files
  // The background alone: an only-filter no path matches, so just the rect.
  return [{ name: `${baseName}-00-background-${bg.slice(1)}.svg`, svg: buildSvg(doc, inks, '#background', bg) }, ...files]
}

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
 * A shape's own fill: the colour asked for, unless that's a traced colour
 * that's been replaced or removed (the shape would be drawn in the new colour
 * or vanish); then the nearest colour that isn't, one step of blue away.
 */
export function ownFill(hex: string, inks: InkEdits): string {
  const taken = (h: string) => !!inks.recolor[h] || inks.removed.includes(h)
  if (!taken(hex)) return hex
  const n = parseInt(hex.slice(1), 16)
  for (const step of [1, -1, 2, -2, 3, -3]) {
    const b = (n & 255) + step
    if (b < 0 || b > 255) continue
    const h = `#${((n & 0xffff00) | b).toString(16).padStart(6, '0')}`
    if (!taken(h)) return h
  }
  return hex
}

/** A shape's own style (#209): fill (flat, out of its ink), stroke (null fills it again) and opacity (1 drops the field). */
export function stylePath(p: DocPath, patch: { fill?: string; stroke?: number | null; opacity?: number }, inks: InkEdits): DocPath {
  let q: DocPath = { ...p }
  if (patch.fill) {
    const { gradient: _, ...flat } = q
    q = { ...flat, fill: ownFill(normalizeHex(patch.fill) ?? q.fill, inks) }
  }
  if (patch.stroke !== undefined) {
    const { stroke: _, ...rest } = q
    q = patch.stroke && patch.stroke > 0 ? { ...rest, stroke: patch.stroke } : rest
  }
  if (patch.opacity !== undefined) {
    const { opacity: _, ...rest } = q
    q = patch.opacity < 1 ? { ...rest, opacity: Math.max(0, patch.opacity) } : rest
  }
  return q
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

export const replacePath = (doc: Doc, id: string, d: string): Doc => ({
  ...doc,
  paths: doc.paths.map((p) => (p.id === id ? { ...p, d } : p)),
})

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

// ---- Groups and paint order -------------------------------------------------

let nextGroup = 1
export const newGroupId = () => `g${nextGroup++}`
/** After restoring a document, new group ids must not reuse its ones. */
export function reserveGroups(doc: Doc | null) {
  for (const g of [...(doc?.paths ?? []).map((p) => p.group), ...Object.keys(doc?.groups ?? {})]) {
    const n = Number(g?.slice(1))
    if (g && Number.isFinite(n) && n >= nextGroup) nextGroup = n + 1
  }
}

/**
 * How the groups nest. `chain`: a group's ancestors and itself, outermost
 * first. `layer`: the innermost layer it is in (or is). `unit`: the outermost
 * group under those layers, the one a click on a member selects.
 */
export function ancestry(doc: { groups?: Record<string, GroupInfo> }) {
  const chains = new Map<string, string[]>()
  const chain = (g: string | undefined): string[] => {
    if (!g || !GROUP.test(g)) return []
    let c = chains.get(g)
    if (!c) {
      c = [g]
      const seen = new Set(c)
      for (let up = doc.groups?.[g]?.parent; up && GROUP.test(up) && !seen.has(up); up = doc.groups?.[up]?.parent) {
        c.unshift(up)
        seen.add(up)
      }
      chains.set(g, c)
    }
    return c
  }
  const layers = (g: string | undefined) => {
    const c = chain(g)
    let n = 0
    while (n < c.length && doc.groups?.[c[n]]?.layer) n++
    return n
  }
  return {
    chain,
    layer: (g: string | undefined): string | undefined => chain(g)[layers(g) - 1],
    unit: (g: string | undefined): string | undefined => chain(g)[layers(g)],
    isLayer: (g: string) => layers(g) === chain(g).length,
  }
}

/** Every path in a group, or in a group inside it. */
export function groupMembers(doc: Doc, group: string): string[] {
  const tree = ancestry(doc)
  return doc.paths.filter((p) => tree.chain(p.group).includes(group)).map((p) => p.id)
}

/** The ids, plus every other member of the unit (the outermost group under its layers) any of them is in. */
export function withGroups(doc: Doc, ids: string[]): string[] {
  const tree = ancestry(doc)
  const picked = new Set(ids)
  const units = new Set(doc.paths.filter((p) => p.group && picked.has(p.id)).map((p) => tree.unit(p.group)))
  units.delete(undefined)
  if (!units.size) return ids
  const out = [...ids]
  for (const p of doc.paths) if (p.group && units.has(tree.unit(p.group)) && !picked.has(p.id)) out.push(p.id)
  return out
}

/**
 * Group the paths (and the groups they're in) as one group: the groups stay
 * as groups inside it. Members move together to where the topmost of them was
 * painted, in their own order, so grouping only changes the picture where a
 * member was between two others. The new group sits in that topmost member's layer.
 */
export function groupPaths(doc: Doc, ids: string[]): Doc {
  const all = new Set(withGroups(doc, ids))
  if (all.size < 2) return doc
  const tree = ancestry(doc)
  const members = doc.paths.filter((p) => all.has(p.id))
  // Already one group and nothing else: nothing to do.
  const units = new Set(members.map((p) => tree.unit(p.group) ?? p.id))
  if (units.size < 2) return doc
  const group = newGroupId()
  const top = doc.paths.reduce((last, p, i) => (all.has(p.id) ? i : last), -1)
  const layer = tree.layer(doc.paths[top].group)
  const groups: Record<string, GroupInfo> = { ...doc.groups, [group]: layer ? { parent: layer } : {} }
  for (const p of members) {
    const unit = tree.unit(p.group)
    if (unit) groups[unit] = { ...groups[unit], parent: group }
  }
  const moved = members.map((p) => (tree.unit(p.group) ? p : { ...p, group }))
  const before = doc.paths.slice(0, top + 1).filter((p) => !all.has(p.id))
  const after = doc.paths.slice(top + 1)
  return { ...doc, paths: [...before, ...moved, ...after], groups }
}

/** Take a group apart: its shapes and the groups inside it move up into whatever it was in. */
export function dissolveGroup(doc: Doc, group: string): Doc {
  const parent = doc.groups?.[group]?.parent
  const groups: Record<string, GroupInfo> = {}
  for (const [g, info] of Object.entries(doc.groups ?? {})) {
    if (g === group) continue
    if (info.parent !== group) groups[g] = info
    else {
      const { parent: _, ...rest } = info
      groups[g] = parent ? { ...rest, parent } : rest
    }
  }
  return {
    ...doc,
    paths: doc.paths.map((p) => {
      if (p.group !== group) return p
      const { group: _, ...rest } = p
      return parent ? { ...rest, group: parent } : rest
    }),
    groups,
  }
}

/** Ungroup every group the paths are in: one level, so the groups inside come out whole. */
export function ungroupPaths(doc: Doc, ids: string[]): Doc {
  const tree = ancestry(doc)
  const units = new Set(doc.paths.filter((p) => p.group && ids.includes(p.id)).map((p) => tree.unit(p.group)))
  units.delete(undefined)
  let out = doc
  for (const g of units) out = dissolveGroup(out, g!)
  return out
}

/** Name a shape or a group; an empty name takes it away. */
export function renamePath(doc: Doc, id: string, name: string): Doc {
  const clean = cleanName(name)
  return {
    ...doc,
    paths: doc.paths.map((p) => {
      if (p.id !== id) return p
      const { name: _, ...rest } = p
      return clean ? { ...rest, name: clean } : rest
    }),
  }
}
export function renameGroup(doc: Doc, group: string, name: string): Doc {
  if (!GROUP.test(group)) return doc
  const clean = cleanName(name)
  const { name: _, ...rest } = doc.groups?.[group] ?? {}
  return { ...doc, groups: { ...doc.groups, [group]: clean ? { ...rest, name: clean } : rest } }
}

/** Saved groups with anything malformed dropped, and only those some path is still in. */
export function checkGroups(x: unknown, paths: { group?: string }[]): Record<string, GroupInfo> | undefined {
  if (!x || typeof x !== 'object') return undefined
  const raw = x as Record<string, unknown>
  const all: Record<string, GroupInfo> = {}
  for (const [g, v] of Object.entries(raw)) {
    if (!GROUP.test(g) || !v || typeof v !== 'object') continue
    const info = v as Record<string, unknown>
    const name = cleanName(info.name)
    all[g] = { ...(name ? { name } : {}), ...(typeof info.parent === 'string' && GROUP.test(info.parent) && info.parent !== g ? { parent: info.parent } : {}), ...(info.layer === true ? { layer: true as const } : {}) }
  }
  const tree = ancestry({ groups: all })
  const live = new Set(paths.flatMap((p) => tree.chain(p.group)))
  const out = Object.fromEntries(Object.entries(all).filter(([g]) => live.has(g)))
  return Object.keys(out).length ? out : undefined
}

export type Arrange = 'forward' | 'backward' | 'front' | 'back'

/**
 * Change the paint order of the paths (whole groups, since a group's members
 * stay together). Forward and backward move each past one neighbour (a path,
 * or a whole group); front and back move them to the top or bottom, keeping
 * their order among themselves.
 */
export function arrange(doc: Doc, ids: string[], how: Arrange): Doc {
  const picked = new Set(withGroups(doc, ids))
  if (!picked.size) return doc
  // Units: a group's run of paths (the groups inside it too), or a single path.
  const tree = ancestry(doc)
  const units: DocPath[][] = []
  for (const p of doc.paths) {
    const last = units[units.length - 1]
    const unit = tree.unit(p.group)
    if (unit && last && tree.unit(last[0].group) === unit) last.push(p)
    else units.push([p])
  }
  const sel = (u: DocPath[]) => picked.has(u[0].id)
  let out: DocPath[][]
  if (how === 'front' || how === 'back') {
    const mine = units.filter(sel)
    const rest = units.filter((u) => !sel(u))
    out = how === 'front' ? [...rest, ...mine] : [...mine, ...rest]
  } else {
    out = [...units]
    // Walk against the direction of travel so a run of selected units moves as one.
    const order = how === 'forward' ? [...out.keys()].reverse() : [...out.keys()]
    for (const i of order) {
      const j = how === 'forward' ? i + 1 : i - 1
      if (j < 0 || j >= out.length || !sel(out[i]) || sel(out[j])) continue
      ;[out[i], out[j]] = [out[j], out[i]]
    }
  }
  return { ...doc, paths: out.flat() }
}
