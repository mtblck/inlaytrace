/**
 * Opening an existing SVG to edit, rather than a raster to trace.
 *
 * The file is read as data, never as markup to show: its shapes (path, rect,
 * circle, ellipse, line, polyline, polygon, in any nesting of groups and
 * transforms) become paths in absolute M/L/C/Z written by our own serialiser,
 * with colours normalised to #rrggbb, so it goes through the same checks as a
 * trace. What the editor can't represent is reported, not dropped silently:
 * text, images, filters, clip paths and masks, <use>, opacity, style sheets.
 * Linear and radial gradient fills are kept: read into numbers and colours
 * (stops borrowed with href, objectBoundingBox or userSpaceOnUse units,
 * gradientTransform and every enclosing transform folded into one matrix),
 * never copied as markup. What a gradient can't keep (a focal point off
 * centre, reflect or repeat, see-through stops) is noted; a gradient stroke
 * or a pattern is drawn in one colour, and said so. Even-odd fills are rewritten as nonzero by turning each
 * subpath the right way round for how deep it's nested. A path drawing
 * several separate areas (or a stroke of several lines) is split into a
 * shape for each, so each selects on its own (lib/apart.ts).
 *
 * Groups and names are kept (as cleaned text, never markup): a <g> is a group,
 * groups inside groups, and a named <g> directly in the file (how Illustrator
 * and Affinity write a layer) or one Inkscape marks as a layer is a layer. A
 * name is Inkscape's label, data-name, or the id as Illustrator spells a name
 * (`Layer_x20_1`); ids a program numbered by itself (path12, g3) aren't names.
 * A nameless group with one thing in it, or wrapped round the whole drawing,
 * is left out, so a click still picks one shape.
 */
import { mapPoints, parsePath, serializePath, type Pt, type Subpath } from './pathdata'
import { cleanName, multiply, nameOfSvgId, parseTransform, type Matrix } from './doc'
import { areasOf } from './apart'
import { checkGradient, meanOf, moveGradient, normalizeHex, type Gradient, type Trace, type TracedPath } from './svg'

/**
 * `outside`: how many shapes lie wholly outside the artboard (the viewBox),
 * so the file never showed them; `outsideChoice` what was done with them.
 * `grown`: when the artboard grew to take them in, the file's own artboard
 * within the new one (where the original's picture is drawn). `size`: the file's own
 * physical width (its root width had a unit), for the export to keep.
 */
export type SvgImport = {
  trace: Trace
  notes: string[]
  outside: number
  outsideChoice?: OutsideChoice
  grown?: { x: number; y: number; width: number; height: number }
  size?: { width: number; unit: 'mm' | 'in' | 'pt' }
}
/** Shapes outside the artboard: left out, or kept with the artboard grown round everything. */
export type OutsideChoice = 'delete' | 'keep'

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
/** CSS pixels per unit. */
const UNITS: Record<string, number> = { mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 4 / 3, pc: 16 }
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])
const CONTAINERS = new Set(['svg', 'g', 'a', 'switch'])
/** Elements that never draw anything themselves. */
const SILENT = new Set(['defs', 'title', 'desc', 'metadata', 'linearGradient', 'radialGradient', 'stop', 'pattern', 'clipPath', 'mask', 'filter', 'symbol', 'marker', 'style', 'script'])
/** What's reported when found, by element name. */
const UNSUPPORTED: Record<string, string> = { text: 'text', image: 'image', use: '<use> reference', foreignObject: 'embedded HTML' }

type Paint = { fill: string; stroke: string; strokeWidth: string; fillRule: string; display: string; visibility: string }

export function importSvg(text: string, outsideChoice?: OutsideChoice): SvgImport {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (root.nodeName !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('That file isn’t an SVG this can read.')

  // The drawing's coordinate space: the viewBox, or the width and height.
  const vb = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).filter(Boolean).map(Number)
  const length = (v: string | null) => {
    const m = /^([\d.]+)\s*(px|mm|cm|in|pt|pc)?$/.exec((v ?? '').trim())
    if (!m) return NaN
    return Number(m[1]) * (UNITS[m[2] ?? ''] ?? 1)
  }
  let [x0, y0, width, height] = vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, length(root.getAttribute('width')), length(root.getAttribute('height'))]
  if (!(width > 0 && height > 0)) [x0, y0, width, height] = [0, 0, 300, 150] // the size browsers give an SVG with none
  const origin: Matrix = [1, 0, 0, 1, -x0, -y0]

  const counts = new Map<string, number>()
  const note = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1)
  const ids = new Map<string, Element>()
  for (const el of Array.from(doc.querySelectorAll('[id]'))) ids.set(el.getAttribute('id')!, el)
  if (doc.getElementsByTagName('style').length) note('style sheet (inline styles are read, <style> rules aren’t)')

  const paths: TracedPath[] = []
  const groups: NonNullable<Trace['groups']> = {}
  let groupCount = 0
  const inherit: Paint = { fill: '#000000', stroke: 'none', strokeWidth: '1', fillRule: 'nonzero', display: 'inline', visibility: 'visible' }

  const walk = (el: Element, m: Matrix, parent: Paint, group?: string) => {
    const name = el.localName
    if (SILENT.has(name)) return
    const paint = paintOf(el, parent)
    if (paint.display === 'none') return
    const t = el.getAttribute('transform')
    const here = t ? (parseTransform(t) ?? IDENTITY) : IDENTITY
    // A nested <svg> is placed at its x and y; its own viewBox isn't applied (noted).
    let mat = multiply(m, here)
    if (name === 'svg' && el !== root) {
      mat = multiply(m, [1, 0, 0, 1, num(el, 'x'), num(el, 'y')])
      if (el.hasAttribute('viewBox')) note('nested <svg> viewBox (not applied)')
    }
    if (el.getAttribute('clip-path') || el.getAttribute('mask')) note('clip path or mask (drawn unclipped)')
    if (el.getAttribute('filter')) note('filter (left out)')
    const st = styleOf(el)
    for (const prop of ['opacity', 'fill-opacity', 'stroke-opacity'])
      if (Number(st[prop] ?? el.getAttribute(prop) ?? 1) < 1) {
        note('transparency (drawn opaque)')
        break
      }
    if (CONTAINERS.has(name)) {
      let inside = group
      if (name === 'g') {
        inside = `i${++groupCount}`
        const label = nameOf(el)
        // A layer: marked as one (Inkscape), or named and directly in the file; and only inside layers.
        const layer = (el.getAttribute('inkscape:groupmode') === 'layer' || (!!label && el.parentElement === root)) && (!group || !!groups[group].layer)
        groups[inside] = { ...(label ? { name: label } : {}), ...(group ? { parent: group } : {}), ...(layer ? { layer: true as const } : {}) }
      }
      for (const child of Array.from(el.children)) walk(child, mat, paint, inside)
      return
    }
    if (UNSUPPORTED[name]) return note(UNSUPPORTED[name])
    if (!SHAPES.has(name)) return
    if (paint.visibility === 'hidden') return
    const d = shapePath(el)
    if (!d) return
    let subs = toSubpaths(d)
    if (!subs.length) return
    // A gradient fill, placed by the shape's own box (before its transforms) or the drawing.
    const shade = name === 'line' ? null : gradientOf(paint.fill, ids, { box: () => boxOf(subs), mat, width, height }, note)
    subs = mapPoints(subs, (p) => applyMatrix(mat, p))
    const fill = shade ? shade.fill : colourOf(paint.fill, ids, note)
    const gradient = shade?.gradient
    const stroke = colourOf(paint.stroke, ids, note, true)
    const label = nameOf(el)
    const kept = { ...(group ? { group } : {}), ...(label ? { name: label } : {}) }
    // A line has no inside to fill.
    if (fill && name !== 'line') {
      const closed = subs.map((s) => ({ ...s, closed: true }))
      const nonzero = paint.fillRule === 'evenodd' ? toNonzero(closed) : closed
      // Each separate area its own shape: a compound path (or an older Inlay
      // export, merged by its optimizer) would otherwise select as one.
      for (const area of areasOf(nonzero)) paths.push({ d: serializePath(area), fill, ...(gradient ? { gradient } : {}), ...kept })
    }
    const sw = Number.parseFloat(paint.strokeWidth)
    if (stroke && sw > 0) {
      const scale = Math.sqrt(Math.abs(mat[0] * mat[3] - mat[1] * mat[2]))
      const width = Math.round(sw * scale * 100) / 100
      for (const sub of subs) paths.push({ d: serializePath([sub]), fill: stroke, stroke: width, ...kept })
    }
  }
  walk(root, origin, inherit)

  // Shapes wholly off the artboard (a designer's spare parts, kept clipped out of sight).
  const boxes = paths.map(boxOfPath)
  const off = (b: Box | null) => !!b && (b.x >= width || b.y >= height || b.x + b.w <= 0 || b.y + b.h <= 0)
  const outside = boxes.filter(off).length
  const artboardWidth = width
  const artboardHeight = height
  let kept = paths
  let grown: SvgImport['grown']
  if (outside && outsideChoice === 'delete') kept = paths.filter((_, i) => !off(boxes[i]))
  if (outside && outsideChoice === 'keep') {
    // The artboard grows to the box round it and every shape.
    let [ux0, uy0, ux1, uy1] = [0, 0, width, height]
    for (const b of boxes) {
      if (!b) continue
      ux0 = Math.min(ux0, b.x)
      uy0 = Math.min(uy0, b.y)
      ux1 = Math.max(ux1, b.x + b.w)
      uy1 = Math.max(uy1, b.y + b.h)
    }
    const round = (v: number) => Math.round(v * 1000) / 1000
    const dx = round(-ux0)
    const dy = round(-uy0)
    if (dx || dy) kept = paths.map((p) => moveBy(p, dx, dy))
    grown = { x: dx, y: dy, width, height }
    width = Math.ceil((ux1 - ux0) * 1000) / 1000
    height = Math.ceil((uy1 - uy0) * 1000) / 1000
  }

  // A physical width (3.5in, 100mm) the export keeps; px or none leaves the export in px.
  const w = /^([\d.]+)\s*(mm|cm|in|pt|pc)$/.exec((root.getAttribute('width') ?? '').trim())
  let size: SvgImport['size']
  // Only when the height agrees: the export's height follows the drawing's proportions.
  const tall = length(root.getAttribute('height'))
  const agrees = !Number.isFinite(tall) || !root.getAttribute('height') || Math.abs(length(root.getAttribute('width')) / tall - artboardWidth / artboardHeight) < 0.01 * (artboardWidth / artboardHeight)
  if (w && Number(w[1]) > 0 && agrees) {
    // Grown, the same scale: the wider artboard is that much wider on paper too.
    const n = (Number(w[1]) * width) / artboardWidth
    const [value, unit] = w[2] === 'cm' ? [n * 10, 'mm' as const] : w[2] === 'pc' ? [n * 12, 'pt' as const] : [n, w[2] as 'mm' | 'in' | 'pt']
    size = { width: value, unit }
  }

  const notes = [...counts].map(([what, n]) => (n > 1 ? `${n} × ${what}` : what))
  const tidy = tidyGroups(kept, groups)
  return {
    trace: { width: Math.round(width * 1000) / 1000, height: Math.round(height * 1000) / 1000, paths: tidy.paths, ...(Object.keys(tidy.groups).length ? { groups: tidy.groups } : {}) },
    notes,
    outside,
    ...(outside && outsideChoice ? { outsideChoice } : {}),
    ...(grown ? { grown } : {}),
    ...(size ? { size } : {}),
  }
}

/** Ids a program numbers by itself: not a name anyone gave. */
const GENERIC_ID = /^(g|path|rect|circle|ellipse|line|polyline|polygon|svg|use|shape|layer|group|object|clip|mask|SVGID_?|XMLID_?)[-_]?\d*$/i

/** What a shape or group is called in the file, if anything. */
function nameOf(el: Element): string | undefined {
  const id = el.getAttribute('id')
  return cleanName(el.getAttribute('inkscape:label') ?? el.getAttribute('data-name') ?? (id && !GENERIC_ID.test(id) ? nameOfSvgId(id) : undefined))
}

/**
 * The groups worth keeping: none that are empty, no nameless group holding a
 * single thing, and no nameless group wrapped round every shape (a file's one
 * outer <g>), which would make any click select the whole drawing.
 */
function tidyGroups(paths: TracedPath[], all: NonNullable<Trace['groups']>): { paths: TracedPath[]; groups: NonNullable<Trace['groups']> } {
  let groups = { ...all }
  let out = paths
  for (let round = 0; round < 50; round++) {
    // What each group holds directly (shapes, and groups with shapes in them), and in all.
    const direct = new Map<string, number>()
    const total = new Map<string, number>()
    for (const p of out) {
      if (p.group && groups[p.group]) direct.set(p.group, (direct.get(p.group) ?? 0) + 1)
      for (let k = p.group, i = 0; k && groups[k] && i < 100; k = groups[k].parent, i++) total.set(k, (total.get(k) ?? 0) + 1)
    }
    for (const [g, v] of Object.entries(groups)) if (v.parent && groups[v.parent] && total.get(g)) direct.set(v.parent, (direct.get(v.parent) ?? 0) + 1)
    const drop = new Set<string>()
    for (const [g, v] of Object.entries(groups)) {
      const n = total.get(g) ?? 0
      if (!n || (!v.name && !v.layer && ((direct.get(g) ?? 0) < 2 || n === out.length))) drop.add(g)
    }
    if (!drop.size) break
    // Whatever was in a dropped group moves up to the nearest group that stays.
    const stays = (g: string | undefined) => {
      let k = g
      for (let i = 0; k && (drop.has(k) || !groups[k]) && i < 100; i++) k = groups[k]?.parent
      return k && groups[k] && !drop.has(k) ? k : undefined
    }
    out = out.map((p) => {
      if (!p.group || (groups[p.group] && !drop.has(p.group))) return p
      const { group: _, ...rest } = p
      const up = stays(p.group)
      return up ? { ...rest, group: up } : rest
    })
    const next: typeof groups = {}
    for (const [g, v] of Object.entries(groups)) {
      if (drop.has(g)) continue
      const { parent: _, ...rest } = v
      const up = stays(v.parent)
      next[g] = up ? { ...rest, parent: up } : rest
    }
    groups = next
  }
  return { paths: out, groups }
}

/** The box a path covers: a stroke's half width included. */
function boxOfPath(p: TracedPath): Box | null {
  const b = boxOf(parsePath(p.d))
  if (!b || !p.stroke) return b
  const r = p.stroke / 2
  return { x: b.x - r, y: b.y - r, w: b.w + 2 * r, h: b.h + 2 * r }
}

/** A path, and its gradient, moved by (dx, dy). */
function moveBy(p: TracedPath, dx: number, dy: number): TracedPath {
  const d = serializePath(mapPoints(parsePath(p.d), (q) => ({ x: q.x + dx, y: q.y + dy })))
  const gradient = p.gradient ? checkGradient(bakeMatrix(moveGradient(p.gradient, [1, 0, 0, 1, dx, dy]))) : null
  return { ...p, d, ...(gradient ? { gradient } : {}) }
}

// ---- Style -----------------------------------------------------------------------

function styleOf(el: Element): Record<string, string> {
  const out: Record<string, string> = {}
  for (const decl of (el.getAttribute('style') ?? '').split(';')) {
    const i = decl.indexOf(':')
    if (i > 0) out[decl.slice(0, i).trim()] = decl.slice(i + 1).trim()
  }
  return out
}

function paintOf(el: Element, parent: Paint): Paint {
  const style = styleOf(el)
  const get = (name: string, prev: string) => {
    const v = style[name] ?? el.getAttribute(name)
    return v == null || v === 'inherit' ? prev : v.trim()
  }
  return {
    fill: get('fill', parent.fill),
    stroke: get('stroke', parent.stroke),
    strokeWidth: get('stroke-width', parent.strokeWidth),
    fillRule: get('fill-rule', parent.fillRule),
    display: style.display ?? el.getAttribute('display') ?? 'inline',
    visibility: get('visibility', parent.visibility),
  }
}

const REF = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)/

/** A paint as #rrggbb, a pattern or gradient stroke as its first colour (noted), or null for none. */
function colourOf(paint: string, ids: Map<string, Element>, note: (what: string) => void, stroke = false): string | null {
  if (!paint || paint === 'none' || paint === 'transparent') return null
  const ref = REF.exec(paint)
  if (ref) {
    const target = ids.get(ref[1])
    // A reference to nothing paints its fallback color, or nothing.
    if (!target) {
      const fallback = paint.slice(ref[0].length).trim()
      return fallback && fallback !== 'none' ? normalizeHexSafe(fallback) : null
    }
    const stop = firstStop(target, ids)
    note(target.localName === 'pattern' ? 'pattern (drawn in one color)' : stroke ? 'gradient stroke (drawn in its first color)' : 'gradient (drawn in its first color)')
    return stop ?? '#000000'
  }
  const hex = normalizeHexSafe(paint)
  if (!hex) note(`color it couldn’t read (${paint.slice(0, 24)}), left out`)
  return hex
}

function firstStop(el: Element, ids: Map<string, Element>, depth = 0): string | null {
  const stop = el.getElementsByTagName('stop')[0]
  if (stop) return normalizeHexSafe(styleOf(stop)['stop-color'] ?? stop.getAttribute('stop-color') ?? 'black')
  // A gradient can borrow another's stops with href.
  const href = (el.getAttribute('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '').replace(/^#/, '')
  const next = ids.get(href)
  return next && depth < 8 ? firstStop(next, ids, depth + 1) : null
}

// ---- Gradients ---------------------------------------------------------------------

const GRADIENTS = new Set(['linearGradient', 'radialGradient'])
const XLINK = 'http://www.w3.org/1999/xlink'
const MAX_STOPS = 16

type Placement = { box: () => Box | null; mat: Matrix; width: number; height: number }

/**
 * A gradient fill as Inlay's Gradient, in the drawing's coordinates, with the
 * flat colour it's filed under (its stops' average). Null when the paint isn't
 * a linear or radial gradient. A gradient with no stops paints nothing (fill
 * null), one with a single stop or no length paints flat, as SVG draws them.
 */
function gradientOf(paint: string, ids: Map<string, Element>, at: Placement, note: (what: string) => void): { fill: string | null; gradient?: Gradient } | null {
  const ref = REF.exec(paint)
  const first = ref ? ids.get(ref[1]) : undefined
  if (!first || !GRADIENTS.has(first.localName)) return null
  // The element and the ones it borrows from with href, nearest first.
  const chain: Element[] = []
  for (let el: Element | undefined = first; el && GRADIENTS.has(el.localName) && !chain.includes(el) && chain.length < 8; ) {
    chain.push(el)
    const href: string = (el.getAttribute('href') ?? el.getAttributeNS(XLINK, 'href') ?? '').trim().replace(/^#/, '')
    el = href ? ids.get(href) : undefined
  }
  const attr = (name: string) => {
    for (const el of chain) {
      const v = el.getAttribute(name)
      if (v != null && v.trim() !== '') return v.trim()
    }
    return null
  }
  // Stops come from the first element in the chain that has any.
  const owner = chain.find((el) => Array.from(el.children).some((c) => c.localName === 'stop'))
  let stops: Gradient['stops'] = []
  let clear = false
  for (const s of owner ? Array.from(owner.children).filter((c) => c.localName === 'stop') : []) {
    const st = styleOf(s)
    const o = (s.getAttribute('offset') ?? '0').trim()
    const offset = o.endsWith('%') ? Number.parseFloat(o) / 100 : Number.parseFloat(o)
    const raw = (st['stop-color'] ?? s.getAttribute('stop-color') ?? 'black').trim()
    const color = normalizeHexSafe(raw) ?? '#000000'
    const op = (st['stop-opacity'] ?? s.getAttribute('stop-opacity') ?? '').trim()
    const opacity = op.endsWith('%') ? Number.parseFloat(op) / 100 : Number.parseFloat(op)
    if (opacity < 1) clear = true
    // As SVG reads them: within 0–1, and never before the stop ahead.
    const at0 = Math.min(1, Math.max(0, Number.isFinite(offset) ? offset : 0))
    stops.push({ offset: Math.max(stops.length ? stops[stops.length - 1].offset : 0, at0), color })
  }
  if (clear) note('transparency (drawn opaque)')
  if (!stops.length) return { fill: null }
  if (stops.length === 1) return { fill: stops[0].color }
  if (stops.length > MAX_STOPS) {
    note(`gradient with more than ${MAX_STOPS} stops (some left out)`)
    const keep = stops
    stops = Array.from({ length: MAX_STOPS }, (_, i) => keep[Math.round((i * (keep.length - 1)) / (MAX_STOPS - 1))])
  }
  const flat = stops[stops.length - 1].color

  const bbox = attr('gradientUnits') !== 'userSpaceOnUse'
  // A length: a percentage is a share of the box (bounding-box units) or of the drawing.
  const diag = Math.sqrt((at.width * at.width + at.height * at.height) / 2)
  // A length with a unit is in CSS pixels; one in bounding-box units has none.
  const len = (name: string, fallback: string, axis: 'x' | 'y' | 'r') => {
    const v = attr(name) ?? fallback
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(%|px|mm|cm|in|pt|pc)?$/i.exec(v)
    if (!m) return NaN
    const n = Number(m[1])
    const unit = (m[2] ?? '').toLowerCase()
    if (unit === '%') return bbox ? n / 100 : (n / 100) * (axis === 'x' ? at.width : axis === 'y' ? at.height : diag)
    return unit && unit !== 'px' ? (bbox ? NaN : n * UNITS[unit]) : n
  }
  const lost = () => {
    note('gradient it couldn’t read (drawn in one color)')
    return { fill: flat }
  }
  let g: Gradient | null
  if (first.localName === 'linearGradient') {
    g = { type: 'linear', x1: len('x1', '0%', 'x'), y1: len('y1', '0%', 'y'), x2: len('x2', '100%', 'x'), y2: len('y2', '0%', 'y'), stops }
  } else {
    const cx = len('cx', '50%', 'x')
    const cy = len('cy', '50%', 'y')
    g = { type: 'radial', cx, cy, r: len('r', '50%', 'r'), stops }
    const fx = attr('fx') == null ? cx : len('fx', '50%', 'x')
    const fy = attr('fy') == null ? cy : len('fy', '50%', 'y')
    const fr = attr('fr') == null ? 0 : len('fr', '0%', 'r')
    if (Math.abs(fx - cx) > 1e-6 || Math.abs(fy - cy) > 1e-6 || fr > 0) note('radial gradient focal point (drawn centered)')
  }
  const spread = attr('spreadMethod')
  if (spread && spread !== 'pad') note('repeating gradient (drawn padded)')
  // Its own transform, then the shape's box, then every transform the shape sits under.
  const own = attr('gradientTransform')
  if (own) {
    // One SVG can't read counts as none, as browsers draw it.
    const m = parseTransform(own)
    if (m) g = moveGradient(g, m)
  }
  if (bbox) {
    const box = at.box()
    // A shape with no width or height can't be shaded by its own box.
    if (!box || !(box.w > 0 && box.h > 0)) return lost()
    g = moveGradient(g, [box.w, 0, 0, box.h, box.x, box.y])
  }
  g = checkGradient(bakeMatrix(moveGradient(g, at.mat)))
  return g ? { fill: meanOf(g), gradient: g } : lost()
}

/**
 * A gradient whose matrix only moves and scales it (a circle's evenly) with the
 * matrix worked into its own numbers, so it's written in the drawing's pixels:
 * a bounding-box gradient's 0–1 numbers would lose too much to rounding.
 */
function bakeMatrix(g: Gradient): Gradient {
  const t = g.transform
  if (!t) return g
  const [a, b, c, d, e, f] = t
  const tiny = (v: number) => Math.abs(v) < 1e-12
  if (!tiny(b) || !tiny(c)) return g
  const { transform: _, ...plain } = g
  if (plain.type === 'linear') return { ...plain, x1: a * plain.x1 + e, y1: d * plain.y1 + f, x2: a * plain.x2 + e, y2: d * plain.y2 + f }
  if (Math.abs(Math.abs(a) - Math.abs(d)) > 1e-9 * Math.max(Math.abs(a), Math.abs(d))) return g
  return { ...plain, cx: a * plain.cx + e, cy: d * plain.cy + f, r: Math.abs(a) * plain.r }
}

type Box = { x: number; y: number; w: number; h: number }

/** The exact box around subpaths' outlines (curves at their extremes, not their handles). */
function boxOf(subs: Subpath[]): Box | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  for (const s of subs) {
    const n = s.nodes
    for (let i = 0; i < n.length; i++) {
      add(n[i].x, n[i].y)
      if (i === n.length - 1 && !s.closed) break
      const a = n[i]
      const b = n[(i + 1) % n.length]
      const c1 = a.out ?? a
      const c2 = b.in ?? b
      for (const t of [...extrema(a.x, c1.x, c2.x, b.x), ...extrema(a.y, c1.y, c2.y, b.y)]) {
        const u = 1 - t
        add(u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y)
      }
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

/** Where a cubic's derivative is zero, within 0–1. */
function extrema(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3
  const b = 2 * (p0 - 2 * p1 + p2)
  const c = p1 - p0
  const roots: number[] = []
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) roots.push(-c / b)
  } else {
    const disc = b * b - 4 * a * c
    if (disc >= 0) roots.push((-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a))
  }
  return roots.filter((t) => t > 0 && t < 1)
}

// ---- Geometry ----------------------------------------------------------------------

const num = (el: Element, name: string) => {
  const v = Number.parseFloat(el.getAttribute(name) ?? '0')
  return Number.isFinite(v) ? v : 0
}
const K = 0.5522847498307936

/** A basic shape as path data, as the SVG spec defines it. */
function shapePath(el: Element): string | null {
  switch (el.localName) {
    case 'path':
      return el.getAttribute('d')
    case 'rect': {
      const x = num(el, 'x')
      const y = num(el, 'y')
      const w = num(el, 'width')
      const h = num(el, 'height')
      if (w <= 0 || h <= 0) return null
      let rx = el.hasAttribute('rx') ? num(el, 'rx') : num(el, 'ry')
      let ry = el.hasAttribute('ry') ? num(el, 'ry') : rx
      rx = Math.min(Math.max(0, rx), w / 2)
      ry = Math.min(Math.max(0, ry), h / 2)
      if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`
      const kx = rx * K
      const ky = ry * K
      return (
        `M${x + rx} ${y}H${x + w - rx}C${x + w - rx + kx} ${y} ${x + w} ${y + ry - ky} ${x + w} ${y + ry}` +
        `V${y + h - ry}C${x + w} ${y + h - ry + ky} ${x + w - rx + kx} ${y + h} ${x + w - rx} ${y + h}` +
        `H${x + rx}C${x + rx - kx} ${y + h} ${x} ${y + h - ry + ky} ${x} ${y + h - ry}` +
        `V${y + ry}C${x} ${y + ry - ky} ${x + rx - kx} ${y} ${x + rx} ${y}Z`
      )
    }
    case 'circle':
    case 'ellipse': {
      const cx = num(el, 'cx')
      const cy = num(el, 'cy')
      const rx = el.localName === 'circle' ? num(el, 'r') : num(el, 'rx')
      const ry = el.localName === 'circle' ? rx : num(el, 'ry')
      if (rx <= 0 || ry <= 0) return null
      const kx = rx * K
      const ky = ry * K
      return (
        `M${cx + rx} ${cy}C${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry}` +
        `C${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy}` +
        `C${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry}` +
        `C${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy}Z`
      )
    }
    case 'line':
      return `M${num(el, 'x1')} ${num(el, 'y1')}L${num(el, 'x2')} ${num(el, 'y2')}`
    case 'polyline':
    case 'polygon': {
      const v = (el.getAttribute('points') ?? '').split(/[\s,]+/).filter(Boolean).map(Number)
      if (v.length < 4 || v.some((n) => !Number.isFinite(n))) return null
      let d = `M${v[0]} ${v[1]}`
      for (let i = 2; i + 1 < v.length; i += 2) d += `L${v[i]} ${v[i + 1]}`
      return el.localName === 'polygon' ? d + 'Z' : d
    }
  }
  return null
}

const applyMatrix = ([a, b, c, d, e, f]: Matrix, p: Pt): Pt => ({ x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f })

/** Path data to subpaths, arcs turned into cubics first (the path reader draws an arc as a line). */
function toSubpaths(d: string): Subpath[] {
  return parsePath(arcsToCubics(d))
}

const TOKEN = /[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g
const PARAMS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }

/**
 * Rewrite any arc commands as cubic curves, everything else untouched (as
 * absolute commands). Arc flags may be written run together ("a1 1 0 01.5.5"),
 * which the tokeniser splits correctly for every other number.
 */
export function arcsToCubics(d: string): string {
  if (!/[Aa]/.test(d)) return d
  const tokens = d.match(TOKEN) ?? []
  const out: string[] = []
  let cmd = ''
  let i = 0
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  /** After an arc, S and T have no control point to reflect (the arc is written as C here, which would). */
  let afterArc = false
  const take = () => Number(tokens[i++])
  // Arc flags are single characters that may touch the next number: "011" is
  // 0, 1, 1, and "01.5" is 0, 1, .5. A flag is only ever 0 or 1, so its first
  // character is the flag, whatever follows.
  const flag = () => {
    const t = tokens[i]
    if (t.length > 1 && (t[0] === '0' || t[0] === '1')) {
      tokens[i] = t.slice(1)
      return Number(t[0])
    }
    i++
    return Number(t)
  }
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++]
    else if (!cmd) break
    const up = cmd.toUpperCase()
    const rel = cmd !== up
    if (up === 'Z') {
      afterArc = false
      out.push('Z')
      cx = sx
      cy = sy
      if (i < tokens.length && !/[A-Za-z]/.test(tokens[i])) i++ // stray number after Z
      continue
    }
    const n = PARAMS[up]
    // An arc's flags may share a token ("0110" is 0, 1, 10), so it can need fewer.
    if (i + (up === 'A' ? 5 : n) > tokens.length) break
    if (up === 'A') {
      const rx = take()
      const ry = take()
      const rot = take()
      const large = flag()
      const sweep = flag()
      let x = take()
      let y = take()
      if (![rx, ry, rot, large, sweep, x, y].every(Number.isFinite)) break
      if (rel) {
        x += cx
        y += cy
      }
      for (const c of arcToCubics(cx, cy, rx, ry, rot, large, sweep, x, y)) out.push(`C${c.join(' ')}`)
      cx = x
      cy = y
      afterArc = true
      continue
    }
    const v = tokens.slice(i, i + n).map(Number)
    i += n
    const wasArc = afterArc
    afterArc = false
    // Track the current point; pass the command on in absolute form.
    const abs = (k: number, ox: number, oy: number) => (rel ? v[k] + (k % 2 === 0 ? ox : oy) : v[k])
    if (up === 'H') {
      cx = rel ? cx + v[0] : v[0]
      out.push(`L${cx} ${cy}`)
    } else if (up === 'V') {
      cy = rel ? cy + v[0] : v[0]
      out.push(`L${cx} ${cy}`)
    } else {
      const pts = v.map((_, k) => abs(k, cx, cy))
      if (wasArc && up === 'S') out.push(`C${cx} ${cy} ${pts.join(' ')}`)
      else if (wasArc && up === 'T') out.push(`Q${cx} ${cy} ${pts.join(' ')}`)
      else out.push(`${up}${pts.join(' ')}`)
      cx = pts[n - 2]
      cy = pts[n - 1]
      if (up === 'M') {
        sx = cx
        sy = cy
        cmd = rel ? 'l' : 'L' // later pairs after a moveto are linetos
      }
    }
  }
  return out.join('')
}

/** An SVG arc (endpoint form) as cubic Béziers, each at most 90°, per the SVG spec's appendix. */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, rotDeg: number, large: number, sweep: number, x2: number, y2: number): number[][] {
  if (x1 === x2 && y1 === y2) return []
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]]
  const phi = (rotDeg * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const sign = large === sweep ? -1 : 1
  const num2 = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const coef = sign * Math.sqrt(Math.max(0, num2 / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)))
  const cxp = (coef * rx * y1p) / ry
  const cyp = (-coef * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const t1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let dt = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!sweep && dt > 0) dt -= 2 * Math.PI
  if (sweep && dt < 0) dt += 2 * Math.PI
  const parts = Math.ceil(Math.abs(dt) / (Math.PI / 2))
  const step = dt / parts
  const k = (4 / 3) * Math.tan(step / 4)
  const point = (t: number) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos]
  const deriv = (t: number) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos]
  const out: number[][] = []
  for (let p = 0; p < parts; p++) {
    const a = t1 + p * step
    const b = a + step
    const [ax, ay] = point(a)
    const [bx, by] = point(b)
    const [dax, day] = deriv(a)
    const [dbx, dby] = deriv(b)
    out.push([ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, p === parts - 1 ? x2 : bx, p === parts - 1 ? y2 : by])
  }
  return out
}

// ---- Even-odd to nonzero ------------------------------------------------------------

/**
 * Even-odd fill as nonzero: each subpath runs one way if it's nested an even
 * number of subpaths deep (an outline) and the other if odd (a hole). Exact
 * for subpaths that don't cross each other or themselves, which is what
 * even-odd icons nearly always are.
 */
function toNonzero(subs: Subpath[]): Subpath[] {
  const polys = subs.map(flatten)
  return subs.map((s, i) => {
    const probe = polys[i][0]
    if (!probe) return s
    let depth = 0
    polys.forEach((poly, j) => {
      if (j !== i && inside(poly, probe)) depth++
    })
    const area = signedArea(polys[i])
    const wantPositive = depth % 2 === 0
    return area > 0 === wantPositive ? s : reverseSub(s)
  })
}

function flatten(s: Subpath): Pt[] {
  const pts: Pt[] = []
  const n = s.nodes
  for (let i = 0; i < n.length; i++) {
    const a = n[i]
    const b = n[(i + 1) % n.length]
    const c1 = a.out ?? a
    const c2 = b.in ?? b
    for (let k = 0; k < 8; k++) {
      const t = k / 8
      const u = 1 - t
      pts.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y })
    }
  }
  return pts
}
const signedArea = (p: Pt[]) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * a.y, 0)
function inside(poly: Pt[], p: Pt) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}
const reverseSub = (s: Subpath): Subpath => ({ closed: s.closed, nodes: [...s.nodes].reverse().map((n) => ({ x: n.x, y: n.y, in: n.out, out: n.in })) })

// ---- Colours -----------------------------------------------------------------------

/** The CSS colour names an SVG is likely to use; anything else is resolved by a canvas if there is one. */
const NAMES: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500',
  purple: '#800080', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', navy: '#000080', teal: '#008080',
  olive: '#808000', lime: '#00ff00', aqua: '#00ffff', cyan: '#00ffff', fuchsia: '#ff00ff', magenta: '#ff00ff', brown: '#a52a2a',
  pink: '#ffc0cb', gold: '#ffd700', currentcolor: '#000000',
}

/** Any CSS colour as #rrggbb, or null. */
function normalizeHexSafe(value: string): string | null {
  const v = value.trim().toLowerCase()
  const hex = normalizeHex(v)
  if (hex) return hex
  if (NAMES[v]) return NAMES[v]
  const rgb = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/.exec(v)
  if (rgb) {
    const ch = (c: string) => Math.max(0, Math.min(255, Math.round(c.endsWith('%') ? (parseFloat(c) * 255) / 100 : parseFloat(c))))
    return '#' + [rgb[1], rgb[2], rgb[3]].map((c) => ch(c).toString(16).padStart(2, '0')).join('')
  }
  // Other names and functions (hsl(), rebeccapurple): a canvas knows them all.
  try {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#010203'
      ctx.fillStyle = v
      if (ctx.fillStyle !== '#010203' || v === '#010203') return normalizeHex(String(ctx.fillStyle))
    }
  } catch {
    // No canvas here (tests): unknown colours are left out below.
  }
  return null
}
