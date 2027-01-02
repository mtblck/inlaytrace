/**
 * The drawing as PDF and EPS (dxf.ts has DXF), built here rather than by a
 * library: each is a handful of path operators per shape. Every shape becomes
 * a filled vector path (nonzero fill, as in the SVG), or for a line a
 * stroke with its ends, corners and dashes, so print shops, cutters and plotters get real curves,
 * not a picture. A gradient fill is a smooth shading clipped to its shape
 * (PDF's `sh`, PostScript 3's `shfill`; one along a line, a shading per band,
 * shading.ts).
 */
import { zlibSync, strToU8 } from 'fflate'
import { fmt, toPt, type ExportSize } from './exportSize'
import { parsePath } from './pathdata'
import type { Gradient } from './svg'
import { dashPx, type LineStyle } from './lineStyle'
import { MITER_LIMIT } from './strokeOutline'
import { alongOps, rgb, shadingOf } from './shading'

export { shadingOf } from './shading'

/** Shapes as drawn: colour already resolved (recolours applied, removed inks gone). */
export type Drawable = {
  width: number
  height: number
  background: string | null
  paths: { d: string; fill: string; stroke?: number; line?: LineStyle; gradient?: Gradient }[]
  /** A sticker: its backing (behind the background and every shape), its cut line (on top), and the page, its box, which can reach past the drawing. */
  sticker?: { backing: string; fill: string; cut: string | null; cutColor?: string; cutContour?: boolean; box: { x: number; y: number; width: number; height: number } } | null
}

/** The page a drawing is placed on: the sticker's box, or the drawing itself. */
export const pageOf = (d: Drawable) => d.sticker?.box ?? { x: 0, y: 0, width: d.width, height: d.height }

/** The cut line in PDF and EPS: magenta unless set, a hairline. */
export const CUT_HEX = '#ec008c'
const CUT_PT = 0.25
/** The name print shops' RIP software looks for: a spot colour in PDF and EPS, a layer in DXF and SVG. */
export const CUT_CONTOUR = 'CutContour'
/** A spot colour's CMYK at full tint, from its RGB, with its black in K (so black is K only, not rich black). */
const cmykOf = (c: number[]) => {
  const k = 1 - Math.max(c[0], c[1], c[2])
  return k >= 1 ? [0, 0, 0, 1] : [...c.map((v) => (1 - v - k) / (1 - k)), k]
}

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
  /** After a strokeStyle: other ends (0 flat, 1 round, 2 square), corners (0 pointed, 1 round, 2 cut) and dashes. */
  lineStyle: (cap: number, join: number, dash: string) => string
  save: string
  restore: string
  /** A stroke in a named spot colour (a Separation) at full tint, its alternate the CMYK of `c`. */
  spotStrokeStyle: (name: string, c: number[], width: number) => string
  stroke: string
  /** Paint a shading dictionary inside the current path, its coordinates mapped by `matrix` (a b c d e f). */
  shade: (geometry: string, matrix: number[], shading: string) => string
  /** Paint `inner` clipped to a path (nonzero). */
  clip: (geometry: string, inner: string) => string
}

function lineOps(line: LineStyle | undefined, color: number[], width: number, geometry: string, ops: Ops): string {
  const draw = `${geometry}\n${ops.stroke}`
  const style = ops.strokeStyle(color, width)
  if (!line) return `${style}\n${draw}`
  const own = ops.lineStyle({ butt: 0, round: 1, square: 2 }[line.cap ?? 'round'], { miter: 0, round: 1, bevel: 2 }[line.join ?? 'round'], `[${(dashPx(line, width) ?? []).map(fmt).join(' ')}] 0`)
  return [ops.save, style, own, draw, ops.restore].join('\n')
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
    if (path.stroke) parts.push(lineOps(path.line, rgb(path.fill), (path.stroke * (sx + sy)) / 2, geometry, ops))
    else if (path.gradient?.type === 'along') parts.push(alongOps(path.gradient, path.d, rgb(path.fill), geometry, (d) => pathOps(d, map, ops), [sx, 0, 0, -sy, -sx * page.x, hPt + sy * page.y], ops))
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
    lineStyle: (cap, join, dash) => `${cap} J ${join} j ${MITER_LIMIT} M ${dash} d`,
    save: 'q',
    restore: 'Q',
    stroke: 'S',
    // Shadings are named in the page's resources; the clip is nonzero (W), as the fill is.
    shade: (geometry, matrix, shading) => {
      const name = `Sh${shadings.length}`
      shadings.push(`/${name} ${shading}`)
      return `q\n${geometry}\nW n\n${matrix.map(fmt).join(' ')} cm\n/${name} sh\nQ`
    },
    clip: (geometry, inner) => `q\n${geometry}\nW n\n${inner}\nQ`,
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
    lineStyle: (cap, join, dash) => `${cap} setlinecap ${join} setlinejoin ${MITER_LIMIT} setmiterlimit ${dash} setdash`,
    save: 'gsave',
    restore: 'grestore',
    stroke: 'stroke',
    shade: (geometry, matrix, shading) => `gsave\n${geometry}\nclip newpath\n[${matrix.map(fmt).join(' ')}] concat\n${shading} shfill\ngrestore`,
    clip: (geometry, inner) => `gsave\n${geometry}\nclip newpath\n${inner}\ngrestore`,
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
