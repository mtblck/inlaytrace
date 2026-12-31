/**
 * The Plotter shading card's file (make/cards.ts): the opened photo, not the
 * trace, drawn in pen strokes as an SVG sized in millimeters, every stroke a
 * line with no fill, the way plotter software (AxiDraw, Inkscape, vpype,
 * Cricut's Draw) reads it. The work is the package's (inlaytrace/experimental:
 * plot); here are the sizes and the file.
 */
import { plot, plotSpacing } from 'inlaytrace/experimental'
import { pixelsAt, clampNum } from './engrave'
import type { ShadeOptions, ShadeStyle } from './options'

export { SHADE_DEFAULTS, type ShadeOptions, type ShadeStyle } from './options'

export const SHADE_STYLES: { id: ShadeStyle; label: string; hint: string }[] = [
  { id: 'hatch', label: 'Crosshatch', hint: 'Rows of straight lines, crossed again and again where the photo is darker, as an engraver shades.' },
  { id: 'spiral', label: 'Spiral', hint: 'One spiral from the middle out that wiggles wider where the photo is darker, lifted where it is white.' },
  { id: 'line', label: 'One line', hint: 'A single unbroken line that wanders closer together in the shadows: the pen never lifts.' },
]

/**
 * How a drawing is laid out for a photo `w` × `h`: its size in mm, the pixels the photo is read at
 * (8 a spacing, at most 2,400 across, at least the photo's own up to that), and the spacing in those pixels.
 */
export function shadeGrid(o: Pick<ShadeOptions, 'width' | 'spacing' | 'pen'>, w: number, h: number) {
  const mmW = clampNum(o.width, 10, 2000)
  const mmH = (mmW * h) / w
  const spacing = clampNum(o.spacing, 0.2, 20)
  const long = Math.max(w, h)
  const want = Math.max(Math.min(long, 1200), Math.ceil((8 * Math.max(mmW, mmH)) / spacing))
  const s = Math.min(want, 2400) / long
  const pw = Math.max(1, Math.round(w * s))
  const ph = Math.max(1, Math.round(h * s))
  const pxPerMm = pw / mmW
  return { mmW, mmH, pw, ph, pxPerMm, spacing: spacing * pxPerMm, pen: clampNum(o.pen, 0.05, 5) * pxPerMm }
}

/** The grid scaled by `f` (under 1) for a preview: the same drawing, since `plot` scales with the pixels. */
export const scaledGrid = (g: ReturnType<typeof shadeGrid>, f: number) => {
  const pw = Math.max(1, Math.round(g.pw * f))
  const k = pw / g.pw
  return { ...g, pw, ph: Math.max(1, Math.round(g.ph * k)), pxPerMm: g.pxPerMm * k, spacing: g.spacing * k, pen: g.pen * k }
}

/** The spacing the file is drawn at, in mm: the one asked for, unless that is finer than a spiral's 120 turns or 250 rows of hatching allow at this size. */
export const drawnSpacing = (o: ShadeOptions, g: ReturnType<typeof shadeGrid>) => plotSpacing(g.pw, g.ph, o.style, g.spacing) / g.pxPerMm

/** The package's options for these, at the grid's pixels. */
export const plotOptions = (o: ShadeOptions, g: ReturnType<typeof shadeGrid>) => ({ style: o.style, brightness: o.brightness, contrast: o.contrast, spacing: g.spacing, pen: g.pen })

/** The strokes, in the grid's pixels. */
export const shadeStrokes = (image: ImageData, o: ShadeOptions, g: ReturnType<typeof shadeGrid>) => plot(image, plotOptions(o, g)).paths[0] ?? null

/** The strokes as an SVG sized in mm, its viewBox the pixels they were drawn at. */
export function shadeSvg(path: { d: string; stroke?: number } | null, g: Pick<ReturnType<typeof shadeGrid>, 'mmW' | 'mmH' | 'pw' | 'ph' | 'pen'>): string {
  const body = path ? `<path d="${path.d}" fill="none" stroke="#000000" stroke-width="${num(g.pen)}" stroke-linecap="round" stroke-linejoin="round"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(g.mmW)}mm" height="${num(g.mmH)}mm" viewBox="0 0 ${g.pw} ${g.ph}">${body}</svg>`
}

/** The drawing as a file, named after the photo. */
export async function shadeFile(bitmap: ImageBitmap, o: ShadeOptions, name: string): Promise<{ blob: Blob; name: string }> {
  const g = shadeGrid(o, bitmap.width, bitmap.height)
  const path = shadeStrokes(pixelsAt(bitmap, g.pw, g.ph), o, g)
  if (!path) throw new Error('Nothing to draw: the photo is all white at these settings. Lower the brightness or raise the contrast.')
  return { blob: new Blob([shadeSvg(path, g)], { type: 'image/svg+xml' }), name: `${name}-plot-${o.style}.svg` }
}

const num = (v: number) => String(Math.round(v * 100) / 100)
