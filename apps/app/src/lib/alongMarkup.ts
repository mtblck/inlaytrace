/**
 * A gradient along a line in an exported SVG (alongGradient.ts has the parts):
 * the shape as a clip, its average color, then the bands, each a plain linear
 * gradient, so every program that reads SVG draws it as
 * Inlay does.
 */
import { alongParts, roughBox, type AlongGradient } from './alongGradient'
import { checkGradient, gradientMarkup, type Gradient } from './svg'

/** The id of a shape's clip. */
export const clipId = (pathId: string) => `cl-${pathId}`

/**
 * A gradient along a line, as SVG has no such thing (alongGradient.ts): the
 * shape's clip and each band's linear gradient for <defs>, and the parts drawn
 * inside the clip. The line and stops ride along as data attributes, so Inlay
 * opens the file as the one shape again. Null for a shape with no extent.
 */
export function alongMarkup(id: string, d: string, g: AlongGradient) {
  const box = roughBox(d)
  if (!box) return null
  // Until the band code has come (alongParts), the shape is its average color, its line kept in the data.
  const bands = alongParts(g, box)?.bands ?? []
  // A dot, which a name never becomes as an id (svgIdOf), so no named shape can take a band's id.
  const band = (k: number) => `gr-${id}.${k}`
  const defs = [
    `<clipPath id="${clipId(id)}"><path d="${d}"/></clipPath>`,
    ...bands.map((b, k) => gradientMarkup({ type: 'linear', x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, stops: [{ offset: 0, color: b.from }, { offset: 1, color: b.to }] }, band(k))),
  ]
  const parts = bands.map((b, k) => `<path d="${b.d}" fill="url(#${band(k)}) ${b.from}"/>`)
  return { defs, parts, clip: `${clipId(id)}`, data: ` data-inlay-along="${pointsAttr(g)}" data-inlay-stops="${stopsAttr(g)}"` }
}

/** The shape drawn with its gradient along a line: a group clipped to it, `attrs` (opacity) on the group. Null for a shape with no extent. */
export function alongGroup(id: string, d: string, fill: string, g: AlongGradient, attrs = ''): string | null {
  const along = alongMarkup(id, d, g)
  return along && [`<g clip-path="url(#${along.clip})"${along.data}${attrs}>`, `<path d="${d}" fill="${fill}"/>`, ...along.parts, '</g>'].join('\n')
}

/** A group alongGroup wrote, read back: its shape (the first path) and the gradient. Null for any other element. */
export function ownAlong(el: Element): { shape: Element; gradient: Gradient } | null {
  const read = readAlong(el.getAttribute('data-inlay-along'), el.getAttribute('data-inlay-stops'))
  const shape = el.firstElementChild
  const gradient = read && shape?.localName === 'path' ? checkGradient({ type: 'along', ...read }) : null
  return shape && gradient ? { shape, gradient } : null
}

const round = (v: number) => Math.round(v * 100) / 100
/** The line's points as one attribute value ("x,y x,y …"), and back: how an exported SVG keeps the line for Inlay to open again. */
const pointsAttr = (g: AlongGradient) => g.points.map(([x, y]) => `${round(x)},${round(y)}`).join(' ')
const stopsAttr = (g: AlongGradient) => g.stops.map((s) => `${Math.round(s.offset * 1000) / 1000} ${s.color}`).join(',')
function readAlong(points: string | null, stops: string | null): { points: [number, number][]; stops: { offset: number; color: string }[] } | null {
  if (!points || !stops || points.length > 20000 || stops.length > 2000) return null
  const pts = points.trim().split(/\s+/).map((p) => p.split(',').map(Number))
  const st = stops.split(',').map((s) => {
    const [o, c] = s.trim().split(/\s+/)
    return { offset: Number(o), color: c ?? '' }
  })
  return { points: pts as [number, number][], stops: st }
}
