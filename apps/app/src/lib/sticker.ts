/**
 * The sticker finish: a solid backing behind the drawing (inlaytrace's
 * `sticker`), kept with the edits so it follows every change to the shapes
 * and can be turned off at any time. The backing itself is worked out in the
 * worker (a contour takes a few hundred ms) and drawn behind the shapes, on
 * the canvas and in every export.
 */
import { parsePath, type StickerOptions, type StickerShape } from 'inlaytrace'
import { normalizeHex } from './svg'
import { convert, type ExportSize } from './vectorExport'
import { backgroundsOf } from 'inlaytrace'

export type { StickerShape }

export type StickerSettings = {
  shape: StickerShape
  /** From the art to the cut, as a share of the art's longer side. */
  margin: number
  color: string
  /** Square and rectangle: 0 sharp … 1 fully round. */
  corners: number
  /** Contour: how round the tight inside corners are, as a share of the margin. */
  roundOff: number
  cutLine: boolean
  /** How far the backing reaches past the cut line, in mm at the export size. */
  bleedMm: number
  /** Where the cut goes: the sticker's edge, or round the art itself (a kiss cut inside the backing). */
  cutAlong: CutAlong
  /** Round the art: how far out from it the cut goes, in mm at the export size. */
  cutOffsetMm: number
  /** The cut line's colour. Magenta is what cutters and print shops read as "cut here". */
  cutColor: string
  /** Name the cut line CutContour: the spot colour in PDF and EPS, the layer in DXF and SVG, which RIP software and print shops look for. */
  cutContour: boolean
}

export type CutAlong = 'edge' | 'art'
export const CUT_ALONG: { id: CutAlong; label: string }[] = [
  { id: 'edge', label: 'Sticker edge' },
  { id: 'art', label: 'Around the art' },
]
/** The cut line's colours on offer: magenta (the usual), cyan and black. */
export const CUT_COLORS = ['#ec008c', '#00aeef', '#000000'] as const
export const CUT_OFFSET_MAX = 5

export const STICKER_SHAPES: { id: StickerShape; label: string }[] = [
  { id: 'contour', label: 'Follow' },
  { id: 'circle', label: 'Circle' },
  { id: 'oval', label: 'Oval' },
  { id: 'square', label: 'Square' },
  { id: 'rectangle', label: 'Rectangle' },
]

/** The three widths the guided trace offers, as shares of the art's longer side. */
export const MARGINS = { thin: 0.02, medium: 0.04, thick: 0.07 } as const
export const MARGIN_RANGE = { min: 0.005, max: 0.15 }
/** The most bleed the panel offers, in mm. */
export const BLEED_MAX = 3

export const STICKER_DEFAULTS: StickerSettings = { shape: 'contour', margin: MARGINS.medium, color: '#ffffff', corners: 0.25, roundOff: 0.5, cutLine: false, bleedMm: 1, cutAlong: 'edge', cutOffsetMm: 1, cutColor: CUT_COLORS[0], cutContour: true }

/** The backing as worked out, in the drawing's px. `box` is the sticker's page: the backing's bounds. */
export type StickerShapes = { backing: string; fill: string; cut: string | null; cutColor?: string; cutContour?: boolean; box: { x: number; y: number; width: number; height: number } }

/** The bounds of a path's nodes and handles (a curve stays inside them), widened by half a stroke, as the package measures. */
function boundsOf(p: { d: string; stroke?: number }) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const e = (p.stroke ?? 0) / 2
  for (const s of parsePath(p.d))
    for (const n of s.nodes)
      for (const q of [n, n.in, n.out]) {
        if (!q) continue
        x0 = Math.min(x0, q.x - e)
        y0 = Math.min(y0, q.y - e)
        x1 = Math.max(x1, q.x + e)
        y1 = Math.max(y1, q.y + e)
      }
  return x0 <= x1 ? { x0, y0, x1, y1 } : null
}

/**
 * The shapes less the drawing's background (inlaytrace's backgroundsOf: filled, and
 * showing across at least 95% of its width and height), which a sticker
 * leaves out. `paths` in paint order, bottom first: the shapes painted on a
 * shape decide how much of it shows.
 */
export function withoutBackground<P extends { d: string; stroke?: number; opacity?: number }>(paths: P[], width: number, height: number): P[] {
  const behind = backgroundsOf(paths, width, height)
  return behind.size ? paths.filter((_, i) => !behind.has(i)) : paths
}

/** The art's longer side in px (the shapes the backing goes round: not the background), or 0 with nothing drawn. */
export const artSide = (paths: { d: string; stroke?: number; opacity?: number }[], width: number, height: number) => sideOf(withoutBackground(paths, width, height))

/** The longer side of these shapes' bounds in px, or 0 with none. */
export function sideOf(art: { d: string; stroke?: number }[]): number {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of art) {
    const b = boundsOf(p)
    if (!b) continue
    x0 = Math.min(x0, b.x0)
    y0 = Math.min(y0, b.y0)
    x1 = Math.max(x1, b.x1)
    y1 = Math.max(y1, b.y1)
  }
  return x0 <= x1 ? Math.max(x1 - x0, y1 - y0) : 0
}

/** Drawing px per mm at the export size (a px size counts 96 to the inch, as CSS does). */
export const pxPerMm = (drawingWidth: number, size: ExportSize) => drawingWidth / convert(size.width, size.unit, 'mm')

/** The options for inlaytrace's `sticker`, in the drawing's px. */
export function stickerOptions(s: StickerSettings, side: number, drawingWidth: number, size: ExportSize): StickerOptions {
  const margin = s.margin * side
  return {
    shape: s.shape,
    margin,
    roundOff: s.roundOff * margin,
    corners: s.corners,
    color: normalizeHex(s.color) ?? '#ffffff',
    cutLine: s.cutLine,
    // Bleed is past the sticker's edge: a cut round the art, inside the backing, needs none.
    bleed: s.cutLine && s.cutAlong !== 'art' ? Math.max(0, s.bleedMm) * pxPerMm(drawingWidth, size) : 0,
    ...(s.cutLine && s.cutAlong === 'art' ? { cutAlong: 'art' as const, cutOffset: Math.max(0, s.cutOffsetMm) * pxPerMm(drawingWidth, size) } : {}),
  }
}

/** The margin as it will print, for the panel: "3 mm" at a physical export size, "24 px" otherwise. */
export function marginLabel(s: StickerSettings, side: number, drawingWidth: number, size: ExportSize): string {
  const px = s.margin * side
  if (size.unit === 'px') return `${Math.round((px * size.width) / drawingWidth)} px`
  const mm = px / pxPerMm(drawingWidth, size)
  return mm >= 10 ? `${Math.round(mm)} mm` : `${Math.round(mm * 10) / 10} mm`
}

/** The export size of the whole sticker page, scaled from the drawing's own export size. */
export function pageSize(size: ExportSize, drawing: { width: number; height: number }, box: StickerShapes['box'] | null | undefined): ExportSize {
  if (!box) return size
  return { width: (size.width * box.width) / drawing.width, height: (size.height * box.height) / drawing.height, unit: size.unit }
}

/** Saved sticker settings with anything malformed dropped, or null when there are none. */
export function checkSticker(x: unknown): StickerSettings | null {
  if (typeof x !== 'object' || x === null) return null
  const o = x as Record<string, unknown>
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
  const shape = STICKER_SHAPES.some((s) => s.id === o.shape) ? (o.shape as StickerShape) : STICKER_DEFAULTS.shape
  return {
    shape,
    margin: num(o.margin, MARGIN_RANGE.min, MARGIN_RANGE.max, STICKER_DEFAULTS.margin),
    color: (typeof o.color === 'string' && normalizeHex(o.color)) || STICKER_DEFAULTS.color,
    corners: num(o.corners, 0, 1, STICKER_DEFAULTS.corners),
    roundOff: num(o.roundOff, 0, 1, STICKER_DEFAULTS.roundOff),
    cutLine: typeof o.cutLine === 'boolean' ? o.cutLine : false,
    bleedMm: num(o.bleedMm, 0, BLEED_MAX, STICKER_DEFAULTS.bleedMm),
    cutAlong: o.cutAlong === 'art' ? 'art' : 'edge',
    cutOffsetMm: num(o.cutOffsetMm, 0, CUT_OFFSET_MAX, STICKER_DEFAULTS.cutOffsetMm),
    cutColor: (typeof o.cutColor === 'string' && normalizeHex(o.cutColor)) || STICKER_DEFAULTS.cutColor,
    cutContour: typeof o.cutContour === 'boolean' ? o.cutContour : STICKER_DEFAULTS.cutContour,
  }
}

/** The SVG without its cut line, for a PNG: a cut line is for the cutter, not to be printed. */
export const withoutCutLine = (svg: string) => svg.replace(/<g id="CutContour"[^>]*>\s*<path\b[^>]*\bid="cut-line"[^>]*\/>\s*<\/g>\s*/g, '').replace(/<path\b[^>]*\bid="cut-line"[^>]*\/>\s*/g, '')
