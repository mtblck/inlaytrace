/**
 * Export sizes, and the drawing as PDF and EPS, built here rather than by a
 * library: both are a handful of path operators per shape. Every shape becomes
 * a filled vector path (nonzero fill, as in the SVG), or for centerline a
 * round-capped stroke, so print shops, cutters and plotters get real curves,
 * not a picture. A gradient fill is a smooth shading clipped to its shape
 * (PDF's `sh`, PostScript 3's `shfill`); DXF has no fills, so a gradient shape
 * is on its average colour's layer.
 */
import { zlibSync, strToU8 } from 'fflate'
import { parsePath } from './pathdata'
import type { Gradient } from './svg'

export type Unit = 'px' | 'mm' | 'in' | 'pt'
export const UNITS: Unit[] = ['px', 'mm', 'in', 'pt']
/** Points (1/72 in) per unit, with CSS's 96 px to the inch. */
const PT: Record<Unit, number> = { px: 0.75, mm: 72 / 25.4, in: 72, pt: 1 }
export const toPt = (v: number, u: Unit) => v * PT[u]
export const convert = (v: number, from: Unit, to: Unit) => (v * PT[from]) / PT[to]

export type ExportSize = { width: number; height: number; unit: Unit }

/** Shapes as drawn: colour already resolved (recolours applied, removed inks gone). */
export type Drawable = {
  width: number
  height: number
  background: string | null
  paths: { d: string; fill: string; stroke?: number; gradient?: Gradient }[]
  /** A sticker: its backing (behind the background and every shape), its cut line (on top), and the page, its box, which can reach past the drawing. */
  sticker?: { backing: string; fill: string; cut: string | null; cutColor?: string; cutContour?: boolean; box: { x: number; y: number; width: number; height: number } } | null
}

/** The page a drawing is placed on: the sticker's box, or the drawing itself. */
const pageOf = (d: Drawable) => d.sticker?.box ?? { x: 0, y: 0, width: d.width, height: d.height }

/** The cut line in PDF and EPS: magenta unless set, a hairline. */
const CUT_HEX = '#ec008c'
const CUT_PT = 0.25
/** The cut line's DXF layer (colour 6, magenta, unless set); CutContour when named so. */
const CUT_LAYER = 'CUT'
/** The name print shops' RIP software looks for: a spot colour in PDF and EPS, a layer in DXF and SVG. */
export const CUT_CONTOUR = 'CutContour'
/** A spot colour's CMYK at full tint, from its RGB, with its black in K (so black is K only, not rich black). */
const cmykOf = (c: number[]) => {
  const k = 1 - Math.max(c[0], c[1], c[2])
  return k >= 1 ? [0, 0, 0, 1] : [...c.map((v) => (1 - v - k) / (1 - k)), k]
}
/** The DXF layer of a sticker's backing, apart from the art's colours so a cutter can pick its outline alone. */
const BACKING_LAYER = 'BACKING'

const fmt = (n: number) => {
  const r = Math.round(n * 1000) / 1000
  return Object.is(r, -0) ? '0' : String(r)
}

/**
 * Set the root <svg>'s width and height (with units), keeping its viewBox, so
 * it opens at that physical size and still scales cleanly. SVGO may have
 * dropped or kept the attributes; either way exactly one of each is written.
 */
export function withSize(svg: string, size: ExportSize): string {
  const unit = size.unit === 'px' ? '' : size.unit
  return svg.replace(/<svg\b[^>]*>/, (tag) => {
    const stripped = tag.replace(/\s(width|height)="[^"]*"/g, '')
    return stripped.replace(/^<svg/, `<svg width="${fmt(size.width)}${unit}" height="${fmt(size.height)}${unit}"`)
  })
}

/** The size in pixels for a PNG: px sizes times `scale`; physical sizes at `dpi`. */
export function pngPixels(size: ExportSize, scale: number, dpi: number) {
  const px = (v: number) => (size.unit === 'px' ? v * scale : (toPt(v, size.unit) / 72) * dpi)
  return { width: Math.max(1, Math.round(px(size.width))), height: Math.max(1, Math.round(px(size.height))) }
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/**
 * Path operators shared by PDF and PostScript (they name them differently).
 * Coordinates are mapped from the drawing's viewBox to points, with y flipped:
 * both put the origin at the bottom-left.
 */
function pathOps(d: string, map: (x: number, y: number) => [number, number], ops: { m: string; l: string; c: string; h: string }) {
  const out: string[] = []
  const p = (x: number, y: number) => map(x, y).map(fmt).join(' ')
  for (const s of parsePath(d)) {
    const n = s.nodes
    if (!n.length) continue
    out.push(`${p(n[0].x, n[0].y)} ${ops.m}`)
    const seg = (a: (typeof n)[number], b: (typeof n)[number]) => {
      if (!a.out && !b.in) out.push(`${p(b.x, b.y)} ${ops.l}`)
      else {
        const c1 = a.out ?? a
        const c2 = b.in ?? b
        out.push(`${p(c1.x, c1.y)} ${p(c2.x, c2.y)} ${p(b.x, b.y)} ${ops.c}`)
      }
    }
    for (let i = 1; i < n.length; i++) seg(n[i - 1], n[i])
    if (s.closed) {
      if (n.length > 1 && (n[n.length - 1].out || n[0].in)) seg(n[n.length - 1], n[0])
      out.push(ops.h)
    }
  }
  return out.join('\n')
}

type Ops = {
  m: string
  l: string
  c: string
  h: string
  color: (c: number[]) => string
  fill: string
  strokeStyle: (c: number[], width: number) => string
  /** A stroke in a named spot colour (a Separation) at full tint, its alternate the CMYK of `c`. */
  spotStrokeStyle: (name: string, c: number[], width: number) => string
  stroke: string
  /** Paint a shading dictionary inside the current path, its coordinates mapped by `matrix` (a b c d e f). */
  shade: (geometry: string, matrix: number[], shading: string) => string
}

/**
 * A gradient as a shading dictionary, in the syntax PDF and PostScript share:
 * axial or radial, extended past both ends as SVG pads, its colour a stitching
 * of linear pieces between the stops.
 */
export function shadingOf(g: Gradient): string {
  // Offsets as SVG reads them (each at least the one before), the end colours held out to 0 and 1.
  const stops: Gradient['stops'] = []
  for (const s of g.stops) stops.push({ offset: Math.max(stops.length ? stops[stops.length - 1].offset : 0, Math.min(1, Math.max(0, s.offset))), color: s.color })
  stops.unshift({ offset: 0, color: stops[0].color })
  stops.push({ offset: 1, color: stops[stops.length - 1].color })
  const arr = (v: number[]) => `[${v.map(fmt).join(' ')}]`
  // One linear piece per gap between stops; two stops at one offset are a step, with no piece between them.
  const pieces: { from: number; c0: string; c1: string }[] = []
  for (let i = 1; i < stops.length; i++) if (stops[i].offset > stops[i - 1].offset) pieces.push({ from: stops[i - 1].offset, c0: stops[i - 1].color, c1: stops[i].color })
  const fns = pieces.map((p) => `<< /FunctionType 2 /Domain [0 1] /C0 ${arr(rgb(p.c0))} /C1 ${arr(rgb(p.c1))} /N 1 >>`)
  const fn = `<< /FunctionType 3 /Domain [0 1] /Functions [${fns.join(' ')}] /Bounds ${arr(pieces.slice(1).map((p) => p.from))} /Encode ${arr(pieces.flatMap(() => [0, 1]))} >>`
  const coords = g.type === 'linear' ? [g.x1, g.y1, g.x2, g.y2] : [g.cx, g.cy, 0, g.cx, g.cy, g.r]
  return `<< /ShadingType ${g.type === 'linear' ? 2 : 3} /ColorSpace /DeviceRGB /Coords ${arr(coords)} /Function ${fn} /Extend [true true] >>`
}

/** A shape squashed flat has a singular gradient matrix, which PostScript can't invert: it is drawn flat. */
const invertible = (t?: number[]) => !t || Math.abs(t[0] * t[3] - t[1] * t[2]) > 1e-9

function body(drawing: Drawable, wPt: number, hPt: number, ops: Ops) {
  const page = pageOf(drawing)
  const sx = wPt / page.width
  const sy = hPt / page.height
  const map = (x: number, y: number): [number, number] => [(x - page.x) * sx, hPt - (y - page.y) * sy]
  const parts: string[] = []
  const sticker = drawing.sticker
  if (sticker?.backing) {
    const geometry = pathOps(sticker.backing, map, ops)
    if (geometry) parts.push(`${ops.color(rgb(sticker.fill))}\n${geometry}\n${ops.fill}`)
  }
  if (drawing.background) {
    const corners = [map(0, 0), map(drawing.width, 0), map(drawing.width, drawing.height), map(0, drawing.height)]
    parts.push(`${ops.color(rgb(drawing.background))}\n${corners.map(([x, y], i) => `${fmt(x)} ${fmt(y)} ${i ? ops.l : ops.m}`).join('\n')}\n${ops.h}\n${ops.fill}`)
  }
  for (const path of drawing.paths) {
    const geometry = pathOps(path.d, map, ops)
    if (!geometry) continue
    // A stroke's width scales with the drawing (the mean of the two scales, for a stretched export).
    if (path.stroke) parts.push(`${ops.strokeStyle(rgb(path.fill), (path.stroke * (sx + sy)) / 2)}\n${geometry}\n${ops.stroke}`)
    else if (path.gradient && invertible(path.gradient.transform)) {
      // Gradient space → drawing pixels (its transform) → points (map).
      const [a, b, c, d, e, f] = path.gradient.transform ?? [1, 0, 0, 1, 0, 0]
      parts.push(ops.shade(geometry, [sx * a, -sy * b, sx * c, -sy * d, sx * (e - page.x), hPt - sy * (f - page.y)], shadingOf(path.gradient)))
    } else parts.push(`${ops.color(rgb(path.fill))}\n${geometry}\n${ops.fill}`)
  }
  if (sticker?.cut) {
    const geometry = pathOps(sticker.cut, map, ops)
    const c = rgb(sticker.cutColor ?? CUT_HEX)
    if (geometry) parts.push(`${sticker.cutContour ? ops.spotStrokeStyle(CUT_CONTOUR, c, CUT_PT) : ops.strokeStyle(c, CUT_PT)}\n${geometry}\n${ops.stroke}`)
  }
  return parts.join('\n')
}

/** A one-page PDF, the page exactly the export size, its content Flate-compressed. */
export function buildPdf(drawing: Drawable, size: ExportSize, title = 'Inlay'): Uint8Array {
  const w = toPt(size.width, size.unit)
  const h = toPt(size.height, size.unit)
  const shadings: string[] = []
  const spots: string[] = []
  const content = body(drawing, w, h, {
    m: 'm',
    l: 'l',
    c: 'c',
    h: 'h',
    color: (c) => `${c.map(fmt).join(' ')} rg`,
    fill: 'f',
    // Round caps and joins (1 J, 1 j), as in the SVG.
    strokeStyle: (c, width) => `${c.map(fmt).join(' ')} RG ${fmt(width)} w 1 J 1 j`,
    spotStrokeStyle: (name, c, width) => {
      if (!spots.length) spots.push(`/${name} [/Separation /${name} /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [${cmykOf(c).map(fmt).join(' ')}] /N 1 >>]`)
      return `/${name} CS 1 SCN ${fmt(width)} w 1 J 1 j`
    },
    stroke: 'S',
    // Shadings are named in the page's resources; the clip is nonzero (W), as the fill is.
    shade: (geometry, matrix, shading) => {
      const name = `Sh${shadings.length}`
      shadings.push(`/${name} ${shading}`)
      return `q\n${geometry}\nW n\n${matrix.map(fmt).join(' ')} cm\n/${name} sh\nQ`
    },
  })
  const stream = zlibSync(strToU8(content), { level: 9 })
  const esc = (s: string) => s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?')
  const objects: (string | Uint8Array)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(w)} ${fmt(h)}] /Contents 4 0 R /Resources << ${shadings.length ? `/Shading << ${shadings.join(' ')} >> ` : ''}${spots.length ? `/ColorSpace << ${spots.join(' ')} >> ` : ''}>> >>`],
    [`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`, stream, '\nendstream'],
    [`<< /Title (${esc(title)}) /Producer (Inlay, an image-to-SVG tracer) >>`],
  ]
  const chunks: Uint8Array[] = []
  let offset = 0
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? strToU8(part) : part
    chunks.push(bytes)
    offset += bytes.length
  }
  // The binary comment line tells transfer tools the file isn't plain text.
  push('%PDF-1.4\n')
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
  const offsets: number[] = []
  objects.forEach((parts, i) => {
    offsets.push(offset)
    push(`${i + 1} 0 obj\n`)
    parts.forEach(push)
    push('\nendobj\n')
  })
  const xref = offset
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  const out = new Uint8Array(offset)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** Encapsulated PostScript: plain text, bounding box the export size in points. */
export function buildEps(drawing: Drawable, size: ExportSize, title = 'Inlay'): string {
  const w = toPt(size.width, size.unit)
  const h = toPt(size.height, size.unit)
  const content = body(drawing, w, h, {
    m: 'moveto',
    l: 'lineto',
    c: 'curveto',
    h: 'closepath',
    color: (c) => `${c.map(fmt).join(' ')} setrgbcolor`,
    fill: 'fill',
    strokeStyle: (c, width) => `${c.map(fmt).join(' ')} setrgbcolor ${fmt(width)} setlinewidth 1 setlinecap 1 setlinejoin`,
    // The tint transform takes t to t × each of the CMYK values.
    spotStrokeStyle: (name, c, width) =>
      `[/Separation (${name}) /DeviceCMYK {${cmykOf(c).map((v, i) => `${i < 3 ? 'dup ' : ''}${fmt(v)} mul${i < 3 ? ' exch' : ''}`).join(' ')}}] setcolorspace 1 setcolor ${fmt(width)} setlinewidth 1 setlinecap 1 setlinejoin`,
    stroke: 'stroke',
    shade: (geometry, matrix, shading) => `gsave\n${geometry}\nclip newpath\n[${matrix.map(fmt).join(' ')}] concat\n${shading} shfill\ngrestore`,
  })
  return [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: 0 0 ${Math.ceil(w)} ${Math.ceil(h)}`,
    `%%HiResBoundingBox: 0 0 ${fmt(w)} ${fmt(h)}`,
    `%%Title: ${title.replace(/[\r\n]/g, ' ')}`,
    '%%Creator: Inlay, an image-to-SVG tracer',
    // Gradients need PostScript 3's shfill.
    ...(drawing.paths.some((p) => p.gradient) ? ['%%LanguageLevel: 3'] : []),
    '%%Pages: 1',
    '%%EndComments',
    'gsave',
    content,
    'grestore',
    'showpage',
    '%%EOF',
    '',
  ].join('\n')
}

// ---- DXF ----------------------------------------------------------------------

/** How far a DXF polyline may stray from the curve it stands for, in drawing (trace) pixels. */
export const DXF_TOLERANCE = 0.05

/** AutoCAD's 255 indexed colours aren't needed: the nearest of the basic and grey ones is enough to tell layers apart. */
const ACI: [number, number[]][] = [
  [1, [255, 0, 0]],
  [2, [255, 255, 0]],
  [3, [0, 255, 0]],
  [4, [0, 255, 255]],
  [5, [0, 0, 255]],
  [6, [255, 0, 255]],
  [7, [0, 0, 0]],
  [8, [128, 128, 128]],
  [9, [192, 192, 192]],
  [30, [255, 127, 0]],
  [40, [255, 191, 0]],
]
const nearestAci = (hex: string) => {
  const c = rgb(hex).map((v) => v * 255)
  return ACI.reduce((best, [i, a]) => {
    const d = (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[2] - c[2]) ** 2
    return d < best.d ? { i, d } : best
  }, { i: 7, d: Infinity }).i
}

/** A cubic as points, split until each piece is within `tol` of a straight line. */
export function flattenCubic(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }, tol: number, out: { x: number; y: number }[], depth = 0) {
  // Control points' distance from the chord bounds the curve's.
  const dx = d.x - a.x
  const dy = d.y - a.y
  const len = Math.hypot(dx, dy)
  // With the ends together (a one-node loop), the handles' distance from the end is the bound.
  const off =
    len < 1e-9
      ? Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y))
      : Math.max(Math.abs((b.x - a.x) * dy - (b.y - a.y) * dx), Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx)) / len
  if (off <= tol || depth > 16) {
    out.push(d)
    return
  }
  const m = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
  const ab = m(a, b)
  const bc = m(b, c)
  const cd = m(c, d)
  const abc = m(ab, bc)
  const bcd = m(bc, cd)
  const mid = m(abc, bcd)
  flattenCubic(a, ab, abc, mid, tol, out, depth + 1)
  flattenCubic(mid, bcd, cd, d, tol, out, depth + 1)
}

/** A polyline vertex: `bulge` (DXF group 42) bends the segment to the next vertex into an arc, the tangent of a quarter of its angle, counterclockwise positive. */
export type DxfVertex = { x: number; y: number; bulge?: number }

/**
 * A cubic as circular arcs, split until each piece is within `tol` of the arc through its ends and its middle (or
 * of a straight line). Each piece sets the bulge of the vertex it starts from and adds the one it ends at. Far
 * fewer vertices than straight pieces, and a circle comes out as true arcs a cutter moves along smoothly.
 * In coordinates with y up, as DXF has them.
 */
export function arcsOfCubic(a: DxfVertex, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }, tol: number, out: DxfVertex[], depth = 0) {
  const at = (t: number) => {
    const u = 1 - t
    return { x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y }
  }
  const split = () => {
    const m = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
    const ab = m(a, b)
    const bc = m(b, c)
    const cd = m(c, d)
    const abc = m(ab, bc)
    const bcd = m(bc, cd)
    const mid = m(abc, bcd)
    arcsOfCubic(a, ab, abc, mid, tol, out, depth + 1)
    arcsOfCubic(out[out.length - 1], bcd, cd, d, tol, out, depth + 1)
  }
  const dx = d.x - a.x
  const dy = d.y - a.y
  const chord = Math.hypot(dx, dy)
  if (depth > 16) return void out.push({ x: d.x, y: d.y })
  if (chord < 1e-9) {
    // No chord: a loop back to its start is split, a curve with nothing to it is its end point.
    if (Math.hypot(b.x - a.x, b.y - a.y) <= tol && Math.hypot(c.x - a.x, c.y - a.y) <= tol) return void out.push({ x: d.x, y: d.y })
    return split()
  }
  const off = Math.max(Math.abs((b.x - a.x) * dy - (b.y - a.y) * dx), Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx)) / chord
  // Straight within the tolerance (the handles lie along the chord, not past its ends).
  const along = (p: { x: number; y: number }) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / (chord * chord)
  if (off <= tol && along(b) >= -1e-6 && along(b) <= 1 + 1e-6 && along(c) >= -1e-6 && along(c) <= 1 + 1e-6) return void out.push({ x: d.x, y: d.y })
  // The circle through the ends and the middle of the curve.
  const m = at(0.5)
  const side = (dx * (m.y - a.y) - dy * (m.x - a.x)) / chord
  if (Math.abs(side) < 1e-9) return split()
  // Its center lies on the chord's bisector, `h` from the chord on the side away from the arc (a minor arc).
  const half = chord / 2
  const mx = (a.x + d.x) / 2
  const my = (a.y + d.y) / 2
  const along0 = ((m.x - mx) * dx + (m.y - my) * dy) / chord
  // |m - center|² = r²: along0² + (side + h·sign)² = half² + h², h measured away from the arc's side.
  const s = Math.abs(side)
  const h = (half * half - along0 * along0 - s * s) / (2 * s)
  if (h <= 0) return split() // more than a half turn: split it
  const r = Math.hypot(half, h)
  const sign = side > 0 ? 1 : -1
  const cx = mx - (-dy / chord) * h * sign
  const cy = my - (dx / chord) * h * sign
  for (let k = 1; k < 8; k++) {
    const p = at(k / 8)
    if (Math.abs(Math.hypot(p.x - cx, p.y - cy) - r) > tol) return split()
  }
  // The arc lies to the left of a → d when `side` is positive: that is clockwise, a negative bulge.
  a.bulge = (-sign * (r - h)) / half
  out.push({ x: d.x, y: d.y })
}

/**
 * DXF (R12, the version every CAD and cutting program reads): one layer per
 * colour, named for it, each outline (or centerline stroke) a 2D polyline,
 * scaled to the export size in its unit (y up, as DXF has it). Curves are arcs
 * (a bulge on the polyline's vertices) within DXF_TOLERANCE px of the drawing,
 * or with `curves: 'lines'`, and when the export size stretches the drawing
 * (an arc would no longer be one), straight pieces within the same tolerance.
 * Closed outlines are closed polylines; a cutter cuts holes as their own loops.
 */
export function buildDxf(drawing: Drawable, size: ExportSize, o: { curves?: 'arcs' | 'lines' } = {}): string {
  // A sticker's backing on a BACKING layer, first; its cut line on a CUT (or CutContour) layer, last.
  const sticker = drawing.sticker
  const cutLayer = sticker?.cutContour ? CUT_CONTOUR : CUT_LAYER
  const cutAci = !sticker?.cutColor || sticker.cutColor === CUT_HEX ? 6 : nearestAci(sticker.cutColor)
  const items = [
    ...(sticker?.backing ? [{ d: sticker.backing, layer: BACKING_LAYER, aci: nearestAci(sticker.fill) }] : []),
    ...drawing.paths.map((p) => ({ d: p.d, layer: `INK_${p.fill.slice(1).toUpperCase()}`, aci: nearestAci(p.fill) })),
    ...(sticker?.cut ? [{ d: sticker.cut, layer: cutLayer, aci: cutAci }] : []),
  ]
  return dxfOf(items, pageOf(drawing), size, o)
}

/** Paths on named layers as a DXF R12 file: what buildDxf and the laser cut file both write. */
export function dxfOf(paths: { d: string; layer: string; aci: number }[], page: { x: number; y: number; width: number; height: number }, size: ExportSize, o: { curves?: 'arcs' | 'lines' } = {}): string {
  const sx = size.width / page.width
  const sy = size.height / page.height
  const map = (p: { x: number; y: number }) => [(p.x - page.x) * sx, size.height - (p.y - page.y) * sy]
  const layers = new Map<string, number>()
  for (const p of paths) if (!layers.has(p.layer)) layers.set(p.layer, p.aci)
  const out: (string | number)[] = []
  const g = (code: number, value: string | number) => out.push(code, value)
  // Header: units for programs that read them ($INSUNITS: 1 in, 4 mm; 0 unitless for px and pt).
  g(0, 'SECTION')
  g(2, 'HEADER')
  g(9, '$ACADVER')
  g(1, 'AC1009')
  g(9, '$INSUNITS')
  g(70, size.unit === 'mm' ? 4 : size.unit === 'in' ? 1 : 0)
  g(9, '$EXTMIN')
  g(10, 0)
  g(20, 0)
  g(9, '$EXTMAX')
  g(10, fmt(size.width))
  g(20, fmt(size.height))
  g(0, 'ENDSEC')
  g(0, 'SECTION')
  g(2, 'TABLES')
  g(0, 'TABLE')
  g(2, 'LAYER')
  g(70, layers.size)
  for (const [name, aci] of layers) {
    g(0, 'LAYER')
    g(2, name)
    g(70, 0)
    g(62, aci)
    g(6, 'CONTINUOUS')
  }
  g(0, 'ENDTAB')
  g(0, 'ENDSEC')
  g(0, 'SECTION')
  g(2, 'ENTITIES')
  const tol = DXF_TOLERANCE
  // An arc stays an arc only when both directions scale alike.
  const arcs = o.curves !== 'lines' && Math.abs(sx - sy) <= 1e-6 * Math.max(sx, sy)
  for (const path of paths) {
    for (const s of parsePath(path.d)) {
      const n = s.nodes
      if (n.length < 2 && !(s.closed && n.length)) continue
      const first = map(n[0])
      const pts: DxfVertex[] = [{ x: first[0], y: first[1] }]
      const segs = s.closed ? n.length : n.length - 1
      const at = (p: { x: number; y: number }) => {
        const [x, y] = map(p)
        return { x, y }
      }
      for (let i = 0; i < segs; i++) {
        const a = n[i]
        const b = n[(i + 1) % n.length]
        if (!a.out && !b.in) pts.push(at(b))
        else if (arcs) arcsOfCubic(pts[pts.length - 1], at(a.out ?? a), at(b.in ?? b), at(b), tol * sx, pts)
        else {
          const flat: { x: number; y: number }[] = []
          flattenCubic(a, a.out ?? a, b.in ?? b, b, tol, flat)
          for (const p of flat) pts.push(at(p))
        }
      }
      // A closed loop ends where it starts; the closed flag draws that edge.
      if (s.closed && pts.length > 1) pts.pop()
      g(0, 'POLYLINE')
      g(8, path.layer)
      g(66, 1)
      g(10, 0)
      g(20, 0)
      g(30, 0)
      g(70, s.closed ? 1 : 0)
      for (const p of pts) {
        g(0, 'VERTEX')
        g(8, path.layer)
        g(10, fmt(p.x))
        g(20, fmt(p.y))
        g(30, 0)
        if (p.bulge) g(42, Math.round(p.bulge * 1e6) / 1e6)
      }
      g(0, 'SEQEND')
      g(8, path.layer)
    }
  }
  g(0, 'ENDSEC')
  g(0, 'EOF')
  return out.join('\n') + '\n'
}
