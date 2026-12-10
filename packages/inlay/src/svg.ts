/** The trace as an SVG document: its paths, and the gradients they are filled with. */
import { type Gradient } from './gradient'
import { type InlayPath, type InlayResult } from './inlay'

/**
 * A value made safe inside a double-quoted attribute. Colours come from the
 * caller's palette as given, so a stray quote mustn't end the attribute.
 */
export const attr = (v: string | number) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** The trace as an SVG document. */
export function toSvg(r: InlayResult): string {
  const defs: string[] = []
  // Ids are named after the drawing, so two traces inlined in one page don't paint with each other's gradients.
  const tag = r.paths.some((p) => p.gradient) ? fnv(r.paths.map((p) => p.d + (p.gradient ? JSON.stringify(p.gradient) : '')).join('|')) : ''
  const path = (p: InlayPath) => {
    if (p.stroke) return `<path d="${attr(p.d)}" fill="none" stroke="${attr(p.fill)}" stroke-width="${attr(p.stroke)}" stroke-linecap="round" stroke-linejoin="round"/>`
    if (!p.gradient) return `<path d="${attr(p.d)}" fill="${attr(p.fill)}"/>`
    const id = `g${tag}-${defs.length}`
    defs.push(gradientMarkup(p.gradient, id))
    // The flat colour after the url is the fallback for anything that can't draw the gradient.
    return `<path d="${attr(p.d)}" fill="url(#${id}) ${attr(p.fill)}"/>`
  }
  const body = r.paths.map(path).join('\n')
  const head = defs.length ? `<defs>\n${defs.join('\n')}\n</defs>\n` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${attr(r.width)}" height="${attr(r.height)}" viewBox="0 0 ${attr(r.width)} ${attr(r.height)}">\n${head}${body}\n</svg>\n`
}

const num = (v: number) => String(Math.round(v * 100) / 100)

/** A short hash (FNV-1a, base 36). */
function fnv(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** A gradient element, in the drawing's pixels. */
function gradientMarkup(g: Gradient, id: string): string {
  const stops = g.stops.map((s) => `<stop offset="${num(s.offset * 100)}%" stop-color="${attr(s.color)}"/>`).join('')
  // An oval's squash keeps more digits than a coordinate: it multiplies them.
  const transform = g.transform ? ` gradientTransform="matrix(${g.transform.map((v) => String(Math.round(v * 1e5) / 1e5)).join(' ')})"` : ''
  return g.type === 'linear'
    ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(g.x1)}" y1="${num(g.y1)}" x2="${num(g.x2)}" y2="${num(g.y2)}"${transform}>${stops}</linearGradient>`
    : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(g.cx)}" cy="${num(g.cy)}" r="${num(g.r)}"${transform}>${stops}</radialGradient>`
}
