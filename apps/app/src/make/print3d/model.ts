/**
 * The 3D print card (make/cards.ts): the drawing as solids to print.
 *
 * - Layered relief: a plate, and each color standing on it at its own height,
 *   ranked by how dark it is, so one filament still shows the picture in
 *   relief and a multicolor printer gives each color its own.
 * - Cookie cutter: a thin wall around the art's outline (and around its
 *   holes), with a wider flange at the bottom to press on. It is mirrored, as
 *   it is printed flange down and used the other way up.
 * - Keychain: the art raised on a plate that reaches 2 mm past its outline,
 *   in one piece, with a ring at the top (keychain.ts).
 *
 * The drawing is filled into a fine grid (raster.ts), each region's edge is
 * found between cell centers (contour.ts), and the outlines are stood up as
 * solids (mesh.ts). Everything is in millimeters.
 */
import { oklab } from 'inlaytrace'
import { visiblePaths, type Doc, type InkEdits, type ShownPath } from '../../lib/doc'
import { lineArea } from '../../lib/dashes'
import { withoutBackground } from '../../lib/sticker'
import { rgbOf } from '../../lib/colors'
import type { Pt } from '../../lib/pathdata'
import { maskField, polygonsOf, signedDistance, type Field } from './contour'
import { keychainField, KEYCHAIN } from './keychain'
import { cleanMask } from './masks'
import { boundsOf, flatten, rasterize, type Flat, type Grid } from './raster'
import type { Part } from './mesh'
import type { PrintOptions } from '../options'

/** A cookie cutter's wall and flange, in mm. */
export const CUTTER = { wall: 1.2, lip: 4, lipHeight: 1.6 }
/** The thinnest step between two heights: a usual layer, so each step prints as at least one. */
export const LAYER = 0.2
/** The sizes each field takes, in mm. */
export const PRINT_LIMITS = { width: [10, 300], base: [0.4, 20], raise: [0.2, 30], height: [3, 60] } as const
/** The smallest piece printed, in mm²: about half a millimeter across, finer than a nozzle draws. */
export const MIN_PIECE = 0.25
/** A cutter's or keychain's outline leaves out pieces and fills holes under this, in mm² (about 2 mm across). */
export const MIN_OUTLINE = 4

/**
 * `width` and `depth` are the model's grid (the art and the room around it), `art` the art's own size;
 * `colors` how many colors the art has and `steps` how many heights they stand at.
 */
export type PrintModel = { parts: Part[]; width: number; depth: number; tall: number; art: { width: number; depth: number }; colors: number; steps: number }

export type SizeField = keyof typeof PRINT_LIMITS

/** The first field these options can't use, or null: the one a note is about. */
export function problemField(o: PrintOptions): SizeField | null {
  const off = (key: SizeField) => !(o[key] >= PRINT_LIMITS[key][0] && o[key] <= PRINT_LIMITS[key][1])
  const keys: SizeField[] = o.kind === 'cutter' ? ['width', 'height'] : ['width', 'base', 'raise']
  return keys.find(off) ?? null
}

/** Why these options can't make a model, or null when they can. */
export function printProblem(o: PrintOptions): string | null {
  const key = problemField(o)
  if (!key) return null
  const [lo, hi] = PRINT_LIMITS[key]
  return { width: `Enter a width from ${lo} to ${hi} mm.`, height: `Enter a height from ${lo} to ${hi} mm.`, base: `Enter a plate from ${lo} to ${hi} mm thick.`, raise: `Enter a relief height from ${lo} to ${hi} mm.` }[key]
}

/** How light a color looks, 0 to 1 (OKLab lightness, as the eye sees it). */
export const lightness = (hex: string): number => oklab(rgbOf(hex))[0]

/** A line with its own ends, corners or dashes as the area it covers: the raster draws only round, unbroken ones. */
function asDrawn(p: ShownPath): ShownPath {
  const d = lineArea(p)
  return d ? { id: p.id, d, fill: p.fill } : p
}

/** The shapes to print, in mm, scaled so the art is `width` wide (mirrored for a cutter); each with its ink's index. */
function shapesOf(doc: Doc, inks: InkEdits, o: PrintOptions, step: number) {
  const shown = visiblePaths(doc, inks)
  const art = (o.kind === 'relief' && !o.noBackground ? shown : withoutBackground(shown, doc.width, doc.height)).map(asDrawn)
  const behind = shown.find((p) => !p.stroke && !art.some((q) => q.id === p.id))?.fill ?? null
  // A first pass in px finds the art's bounds, and so the scale; the second cuts curves to that scale.
  const rough = art.map((p) => ({ rings: flatten(p.d, 1, 4).map((s) => s.pts), stroke: p.stroke, ink: 0 }))
  const b = boundsOf(rough)
  if (!b) return null
  const s = o.width / (b.x1 - b.x0)
  const mirror = o.kind === 'cutter'
  const colors: string[] = []
  const shapes: Flat[] = art.map((p) => {
    let ink = colors.indexOf(p.fill)
    if (ink < 0) ink = colors.push(p.fill) - 1
    const subs = flatten(p.d, s, step).map((sub) => ({ closed: sub.closed, pts: mirror ? sub.pts.map((q) => ({ x: -q.x, y: q.y })) : sub.pts }))
    // A closed line runs back to its start.
    const rings = subs.map((sub) => (p.stroke && sub.closed ? [...sub.pts, sub.pts[0]] : sub.pts))
    return { rings, ...(p.stroke ? { stroke: p.stroke * s } : {}), ink }
  })
  return { shapes, colors, behind }
}

type Box = { x0: number; y0: number; x1: number; y1: number }

/** Each ink's cells' bounds, in one pass over the grid. */
function inkBoxes(g: Grid, n: number): Box[] {
  const box = Array.from({ length: n }, () => ({ x0: g.w, y0: g.h, x1: -1, y1: -1 }))
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) {
      const k = g.ink[j * g.w + i]
      if (k < 0) continue
      const b = box[k]
      if (i < b.x0) b.x0 = i
      if (i > b.x1) b.x1 = i
      if (j < b.y0) b.y0 = j
      if (j > b.y1) b.y1 = j
    }
  return box
}

/** The cells of ink `k` (or of every ink, for -1) as a field over `box` and one cell more, and where that block sits. */
function blockOf(g: Grid, k: number, box: Box) {
  if (box.x1 < 0) return null
  const x0 = Math.max(0, box.x0 - 1)
  const y0 = Math.max(0, box.y0 - 1)
  const w = Math.min(g.w - 1, box.x1 + 1) - x0 + 1
  const h = Math.min(g.h - 1, box.y1 + 1) - y0 + 1
  const on = new Uint8Array(w * h)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const ink = g.ink[(j + y0) * g.w + i + x0]
      on[j * w + i] = (k < 0 ? ink >= 0 : ink === k) ? 1 : 0
    }
  return { field: maskField(on, w, h), x0, y0 }
}

type At = { g: Grid; cell: number; polys: (f: Field, x0?: number, y0?: number) => ReturnType<typeof polygonsOf> }

/**
 * The model for these options, or null when there is nothing to print. `fine` is for the file; the
 * preview works on a coarser grid. Throws with a sentence when the options can't make one.
 */
export function printModel(doc: Doc, inks: InkEdits, o: PrintOptions, fine = true): PrintModel | null {
  const problem = printProblem(o)
  if (problem) throw new Error(problem)
  // The grid's cell: a fraction of a millimeter for the file, coarser for the preview, with curves cut to suit.
  const cellFor = (longest: number) => (fine ? Math.max(0.05, longest / 1600) : Math.max(0.2, longest / 240))
  const got = shapesOf(doc, inks, o, fine ? 0.2 : cellFor(o.width) / 2)
  if (!got) return null
  const { shapes, colors, behind } = got
  const b = boundsOf(shapes)!
  const cell = cellFor(Math.max(b.x1 - b.x0, b.y1 - b.y0))
  const pad = (o.kind === 'cutter' ? CUTTER.wall + CUTTER.lip : o.kind === 'keychain' ? KEYCHAIN.border + KEYCHAIN.ring * 2 + 2 : 0) + cell * 3
  const g = rasterize(shapes, cell, pad)
  if (!g) return null
  const tol = fine ? Math.min(0.03, cell * 0.4) : cell * 0.5
  const polys = (f: Field, x0 = 0, y0 = 0) => polygonsOf(f, (p: Pt) => ({ x: (p.x + x0 + 0.5) * cell, y: (p.y + y0 + 0.5) * cell }), tol, Math.max(MIN_PIECE, cell * cell * 2))
  const model = (parts: Part[], steps: number): PrintModel => {
    const kept = parts.filter((p) => p.polygons.length)
    return { parts: kept, width: g.w * cell, depth: g.h * cell, tall: Math.max(0, ...kept.map((p) => p.z1)), art: { width: b.x1 - b.x0, depth: b.y1 - b.y0 }, colors: colors.length, steps }
  }
  const at: At = { g, cell, polys }
  if (o.kind === 'cutter') return model(cutterParts(at, o), 0)
  if (o.kind === 'keychain') {
    const clean = outlineOf(g, cell)
    // Every piece under the outline's smallest: nothing big enough for a plate at this width.
    if (!clean.includes(1)) return null
    // Art the outline left out (a speck far from the rest) would float with no plate under it.
    for (let i = 0; i < clean.length; i++) if (!clean[i]) g.ink[i] = -1
    const plate: Part = { name: 'Plate', color: behind ?? '#FFFFFF', polygons: polys(keychainField(clean, g.w, g.h, cell)), z0: 0, z1: o.base }
    const art = reliefArt(at, colors, o)
    return model([plate, ...art.parts], art.steps)
  }
  // A relief's plate: under all of the art, in the background's color, or the color that covers most.
  const all = blockOf(g, -1, { x0: 0, y0: 0, x1: g.w - 1, y1: g.h - 1 })!
  const area = colors.map(() => 0)
  for (const ink of g.ink) if (ink >= 0) area[ink]++
  const most = colors[area.indexOf(Math.max(...area))]
  const art = reliefArt(at, colors, o)
  return model([{ name: 'Plate', color: behind ?? most, polygons: polys(all.field, all.x0, all.y0), z0: 0, z1: o.base }, ...art.parts], art.steps)
}

/** The art's outline for a cutter or a keychain: every ink, with specks and pinholes under MIN_OUTLINE taken away. */
function outlineOf(g: Grid, cell: number) {
  const on = new Uint8Array(g.w * g.h)
  for (let i = 0; i < on.length; i++) on[i] = g.ink[i] >= 0 ? 1 : 0
  return cleanMask(on, g.w, g.h, Math.ceil(MIN_OUTLINE / (cell * cell)))
}

/** A cookie cutter: the wall, a band from the outline out, and the flange around its foot. */
function cutterParts({ g, cell, polys }: At, o: PrintOptions): Part[] {
  const sd = signedDistance(outlineOf(g, cell), g.w, g.h)
  const band = (lo: number, hi: number): Field => {
    const v = new Float32Array(sd.length)
    for (let i = 0; i < v.length; i++) v[i] = Math.min(sd[i] * cell - lo, hi - sd[i] * cell)
    return { w: g.w, h: g.h, v }
  }
  return [
    { name: 'Cutting wall', color: '#D0D0D0', polygons: polys(band(0, CUTTER.wall)), z0: 0, z1: o.height },
    { name: 'Flange', color: '#D0D0D0', polygons: polys(band(CUTTER.wall, CUTTER.wall + CUTTER.lip)), z0: 0, z1: CUTTER.lipHeight },
  ]
}

/**
 * Each color standing on the plate: ranked by lightness, the tallest `raise` over it. With more colors
 * than layers in that height, colors next to each other in the ranking share a height.
 */
function reliefArt({ g, polys }: At, colors: string[], o: PrintOptions) {
  const order = colors.map((_, k) => k).sort((p, q) => (lightness(colors[q]) - lightness(colors[p])) * (o.tallest === 'dark' ? 1 : -1))
  const steps = Math.max(1, Math.min(colors.length, Math.floor(o.raise / LAYER + 1e-9)))
  const boxes = inkBoxes(g, colors.length)
  const parts: Part[] = []
  order.forEach((k, rank) => {
    const block = blockOf(g, k, boxes[k])
    if (!block) return
    const z1 = o.base + (o.raise * (Math.floor((rank * steps) / colors.length) + 1)) / steps
    parts.push({ name: `Color ${colors[k].toUpperCase()}`, color: colors[k], polygons: polys(block.field, block.x0, block.y0), z0: o.base, z1 })
  })
  return { parts, steps }
}
