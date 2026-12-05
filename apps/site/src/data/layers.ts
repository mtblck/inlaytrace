/**
 * The layered examples on the landing and use-case pages: SVGs downloaded
 * from the app (src/art/layers/<set>/<color>.svg, one file per color as the
 * layers zip has them, and src/art/seasons-greetings.svg), read at build time.
 * Each set is cropped to the box round all its layers, so the layers line up
 * and the art fills its card.
 */
import { parsePath } from 'inlaytrace'

export type Layer = { name: string; fill: string; paths: { d: string; fill: string }[] }
export type LayerSet = { viewBox: string; layers: Layer[] }

const files = import.meta.glob('../art/**/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const PATH = /<path\b[^>]*>/g
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? ''

function read(file: string): Layer['paths'] {
  const svg = files[file]
  if (!svg) throw new Error(`No such art: ${file}`)
  return [...svg.matchAll(PATH)].map(([tag]) => ({ d: attr(tag, 'd'), fill: attr(tag, 'fill') || '#000' }))
}

/** The box round every node and handle, padded by 4% of its longer side. */
function viewBoxOf(layers: Layer[]): string {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const l of layers)
    for (const p of l.paths)
      for (const s of parsePath(p.d))
        for (const n of s.nodes)
          for (const q of [n, n.in, n.out]) {
            if (!q) continue
            x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y)
          }
  const pad = 0.04 * Math.max(x1 - x0, y1 - y0)
  const r = (v: number) => Math.round(v * 10) / 10
  return `${r(x0 - pad)} ${r(y0 - pad)} ${r(x1 - x0 + pad * 2)} ${r(y1 - y0 + pad * 2)}`
}

/** A set's layers, in the order given (most-used first, as the zip numbers them). */
function set(dir: string, names: string[]): LayerSet {
  const layers = names.map((name) => {
    const paths = read(`../art/layers/${dir}/${name}.svg`)
    return { name, fill: paths[0]?.fill ?? '#000', paths }
  })
  return { viewBox: viewBoxOf(layers), layers }
}

/** The Idaho Potatoes logo, cut as four vinyl colors (Cricut and Silhouette). */
export const potatoes = set('potatoes', ['navy', 'white', 'yellow', 'brown'])
/** A robot printed as four screens (screen printing). */
export const robot = set('robot', ['navy', 'cyan', 'magenta', 'white'])
/** A one-color card design, engraved on wood (laser). */
const seasonsPaths = read('../art/seasons-greetings.svg')
export const seasons: LayerSet = (() => {
  const layers = [{ name: 'engrave', fill: seasonsPaths[0]?.fill ?? '#000', paths: seasonsPaths }]
  return { viewBox: viewBoxOf(layers), layers }
})()

/** Whether a color is light enough to need a dark card behind it. */
export function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 190
}
