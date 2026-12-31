/**
 * Gradients as PDF and PostScript shadings (vectorExport.ts draws with them):
 * a linear or radial gradient is one shading; one along a line is the parts
 * alongGradient.ts cuts it into, a shading per band, clipped to the shape.
 */
import { alongParts, roughBox, type AlongGradient } from './alongGradient'
import { fmt } from './exportSize'
import type { PlainGradient } from './svg'

/** A hex color as 0–1 RGB, as PDF and PostScript take it. */
export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/**
 * A gradient as a shading dictionary, in the syntax PDF and PostScript share:
 * axial or radial, extended past both ends as SVG pads, its colour a stitching
 * of linear pieces between the stops.
 */
export function shadingOf(g: PlainGradient): string {
  // Offsets as SVG reads them (each at least the one before), the end colours held out to 0 and 1.
  const stops: PlainGradient['stops'] = []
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

/** The operators that paint a shape (its `geometry`, its path data `d`) with a gradient along a line, as the SVG draws it: clipped to the shape, its average color, then each band's shading. `toPt` maps the drawing's pixels to points. */
export function alongOps(
  g: AlongGradient,
  d: string,
  fill: number[],
  geometry: string,
  geom: (d: string) => string,
  toPt: number[],
  ops: { color: (c: number[]) => string; fill: string; shade: (geometry: string, matrix: number[], shading: string) => string; clip: (geometry: string, inner: string) => string },
): string {
  const flat = `${ops.color(fill)}\n${geometry}\n${ops.fill}`
  const box = roughBox(d)
  if (!box) return flat
  const bands = alongParts(g, box)?.bands
  if (!bands) return flat
  const inner = [
    flat,
    ...bands.map((b) => ops.shade(geom(b.d), toPt, shadingOf({ type: 'linear', x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, stops: [{ offset: 0, color: b.from }, { offset: 1, color: b.to }] }))),
  ]
  return ops.clip(geometry, inner.join('\n'))
}
