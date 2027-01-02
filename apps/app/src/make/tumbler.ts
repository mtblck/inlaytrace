/**
 * The Tumbler wrap card's file (make/cards.ts): the drawing laid flat for a
 * cup, so that wrapped round it the art stands straight. A straight cup's wrap
 * is a rectangle; a tapered one's is an arc-shaped band (inlaytrace's
 * tumblerWrap). The file has the band's outline as a red hairline, to cut the
 * paper or vinyl along, and the art bent to fit it, centered on the band.
 * Sizes are in the unit picked, mm or inches, and the SVG says so.
 */
import { lineAttrs } from '../lib/lineStyle'
import { tumblerWrap } from 'inlaytrace/experimental'
import { pathMarkup, validOpacity, visiblePaths, type Doc, type InkEdits } from '../lib/doc'
import { mapPoints, parsePath, serializePath } from '../lib/pathdata'
import { withoutBackground } from '../lib/sticker'
import type { WrapOptions, WrapUnit } from './options'

export { WRAP_DEFAULTS, type WrapOptions, type WrapUnit } from './options'



/** The same sizes in the other unit, rounded for a form. */
export function inUnit(o: WrapOptions, unit: WrapUnit): WrapOptions {
  if (unit === o.unit) return o
  const k = unit === 'in' ? 1 / 25.4 : 25.4
  const r = (v: number) => Math.round(v * k * (unit === 'in' ? 100 : 10)) / (unit === 'in' ? 100 : 10)
  return { ...o, unit, top: r(o.top), bottom: r(o.bottom), height: r(o.height), art: r(o.art) }
}

/** Why these sizes can't make a wrap, or null when they can. */
export function wrapProblem(o: WrapOptions): string | null {
  if (!(o.top > 0 && o.bottom > 0 && o.height > 0)) return 'Enter the cup’s top and bottom diameters and its height.'
  if (!(o.art > 0)) return 'Enter how tall the art should be.'
  if (o.art > o.height) return 'The art is taller than the band: make it shorter or the band taller.'
  return null
}

/** The art's width on the cup, and whether it goes more than halfway round the narrow end, where it would be hard to see from the front. */
export function artFit(o: WrapOptions, doc: { width: number; height: number }) {
  const width = (doc.width / doc.height) * o.art
  const round = Math.PI * Math.min(o.top, o.bottom)
  return { width, wraps: width > round, past: width > round / 2 }
}

/** The wrap as SVG text. Throws with a sentence when the sizes can't make one. */
export function wrapSvg(doc: Doc, inks: InkEdits, o: WrapOptions): string {
  const problem = wrapProblem(o)
  if (problem) throw new Error(problem)
  const wrap = tumblerWrap({ top: o.top, bottom: o.bottom, height: o.height })
  const s = o.art / doc.height
  const top = (o.height - o.art) / 2
  // From the drawing's px to the cup: x along the circumference from the front, y down from the band's top.
  const onCup = (p: { x: number; y: number }) => ({ x: (p.x - doc.width / 2) * s, y: top + p.y * s })
  const shown = visiblePaths(doc, inks)
  const paths = o.noBackground ? withoutBackground(shown, doc.width, doc.height) : shown
  const n = (v: number) => String(Math.round(v * 1000) / 1000)
  const art = paths.map((p) => {
    const d = wrap.warp(serializePath(mapPoints(parsePath(p.d), onCup)))
    // Gradients are laid out in the drawing's px and don't bend with it: each shape keeps its flat color.
    if (!p.stroke) return pathMarkup({ d, fill: p.fill, ...(p.opacity !== undefined ? { opacity: p.opacity } : {}) })
    // As pathMarkup writes a line, its width in the cup's unit kept finer than pathMarkup's 0.01: a hairline in inches is 0.003.
    const op = validOpacity(p.opacity) ? ` opacity="${n(p.opacity)}"` : ''
    return `<path d="${d}" fill="none" stroke="${p.fill}" stroke-width="${Number((p.stroke * s).toPrecision(4))}"${lineAttrs(p.line, p.stroke * s)}${op}/>`
  })
  const hair = o.unit === 'mm' ? 0.1 : 0.004
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(wrap.width)}${o.unit}" height="${n(wrap.depth)}${o.unit}" viewBox="0 0 ${n(wrap.width)} ${n(wrap.depth)}">` +
    `<g id="art">${art.join('')}</g>` +
    `<path id="wrap-outline" d="${wrap.outline}" fill="none" stroke="#ff0000" stroke-width="${hair}"/>` +
    `</svg>`
  )
}
