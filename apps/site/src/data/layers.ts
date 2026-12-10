/**
 * The layered examples on the landing and use-case pages: SVGs downloaded
 * from the app (src/art/layers/<set>/<color>.svg, one file per color as the
 * layers zip has them, and src/art/seasons-greetings.svg), read at build time.
 * Each set is cropped to the box round all its layers, so the layers line up
 * and the art fills its card. Pages show them as image files
 * (pages/art/[set]/[layer].svg.ts), not inline, so they don't weigh down the
 * HTML that has to arrive before the first paint.
 */
import { parsePath } from 'inlaytrace/experimental'

export type Layer = { name: string; fill: string; paths: { d: string; fill: string }[] }
export type LayerSet = { key: string; viewBox: string; layers: Layer[]; ink?: string }

const files = import.meta.glob(['../art/layers/**/*.svg', '../art/seasons-greetings.svg'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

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

/** A set's layers, by name and file, in the order given (most-used first, as the zip numbers them). */
function set(key: string, files: Record<string, string>, ink?: string): LayerSet {
  const layers = Object.entries(files).map(([name, file]) => {
    const paths = read(`../art/${file}.svg`)
    return { name, fill: paths[0]?.fill ?? '#000', paths }
  })
  return { key, viewBox: viewBoxOf(layers), layers, ...(ink ? { ink } : {}) }
}
const zip = (dir: string, names: string[]) => set(dir, Object.fromEntries(names.map((n) => [n, `layers/${dir}/${n}`])))

/** The Idaho Potatoes logo, cut as four vinyl colors (Cricut and Silhouette). */
export const potatoes = zip('potatoes', ['navy', 'white', 'yellow', 'brown'])
/** A robot printed as four screens (screen printing). */
export const robot = zip('robot', ['navy', 'cyan', 'magenta', 'white'])
/** A one-color card design, burned brown as an engraving on wood (laser). */
export const seasons = set('seasons', { engrave: 'seasons-greetings' }, '#4a2a12')

export const SETS: Record<string, LayerSet> = { potatoes, robot, seasons }

/** A set's box as width and height, for an image's intrinsic size. */
export function sizeOf(set: LayerSet): { width: number; height: number } {
  const [, , w, h] = set.viewBox.split(' ').map(Number)
  return { width: Math.round(w), height: Math.round(h) }
}

/** One layer (or `all` of them, stacked) as a standalone SVG file. */
export function layerSvg(set: LayerSet, layer: string): string {
  const layers = layer === 'all' ? set.layers : set.layers.filter((l) => l.name === layer)
  const paths = layers.flatMap((l) => l.paths.map((p) => `<path fill="${set.ink ?? p.fill}" d="${p.d}"/>`))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${set.viewBox}">${paths.join('')}</svg>`
}

/** Whether a color is light enough to need a dark card behind it. */
export function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 190
}
