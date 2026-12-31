/**
 * The 3D print card's preview (components/make/PrintSection): the model seen
 * from the front and above, as an SVG. Each part's outline is drawn at its
 * top in its color, over darker copies stepping down to its bottom for the
 * sides; lower parts first, so a taller part stands over what is behind it.
 */
import type { PrintModel } from './model'
import type { Polygon } from './contour'

/** How far up the page a millimeter of height goes. */
const RISE = 0.7

const n = (v: number) => String(Math.round(v * 100) / 100)
const ring = (r: { x: number; y: number }[]) => `M${r.map((p) => `${n(p.x)} ${n(p.y)}`).join('L')}Z`
const pathOf = (polys: Polygon[]) => polys.map((p) => ring(p.outer) + p.holes.map(ring).join('')).join('')

/** A color made darker, for a side in shade. */
export function shade(hex: string, k: number): string {
  const v = parseInt(hex.replace('#', '').slice(0, 6).padEnd(6, '0'), 16)
  const c = (s: number) => Math.round(((v >> s) & 255) * k)
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`
}

export function previewSvg(m: PrintModel): string {
  const lift = m.tall * RISE
  const parts = [...m.parts].sort((a, b) => a.z1 - b.z1 || a.z0 - b.z0)
  const defs = parts.map((p, k) => `<path id="p3d${k}" d="${pathOf(p.polygons)}" fill-rule="evenodd"/>`).join('')
  const body = parts
    .map((p, k) => {
      const tall = p.z1 - p.z0
      // A copy every 0.25 mm of preview height, at most 24, reads as a side.
      const steps = Math.min(24, Math.max(1, Math.ceil((tall * RISE) / 0.25)))
      const side = shade(p.color, 0.62)
      const copies: string[] = []
      for (let s = 0; s < steps; s++) copies.push(`<use href="#p3d${k}" y="${n(-(p.z0 + (tall * s) / steps) * RISE)}" fill="${side}"/>`)
      const edge = shade(p.color, 0.8)
      return copies.join('') + `<use href="#p3d${k}" y="${n(-p.z1 * RISE)}" fill="${p.color}" stroke="${edge}" stroke-width="0.15"/>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 ${n(-lift)} ${n(m.width)} ${n(m.depth + lift)}"><defs>${defs}</defs>${body}</svg>`
}
