/**
 * The 3D print card (make/cards.ts): the drawing as solids to print.
 *
 * - Layered relief: a plate, and each color standing on it at its own height,
 *   ranked by how dark it is, so one filament still shows the picture in
 *   relief and a multicolor printer gives each color its own.
 * - Cookie cutter: a thin wall round the art's outline (and round its holes),
 *   with a wider flange at the bottom to press on.
 * - Keychain: the art raised on a plate that follows its outline 2 mm out,
 *   with a ring at the top.
 *
 * The drawing is filled into a fine grid (raster.ts), each region's edge is
 * found between cell centers (contour.ts), and the outlines are stood up as
 * solids (mesh.ts). Everything is in millimeters.
 */
import { visiblePaths, type Doc, type InkEdits } from '../../lib/doc'
import { withoutBackground } from '../../lib/sticker'
import type { Pt } from '../../lib/pathdata'
import { maskField, polygonsOf, signedDistance, type Field } from './contour'
import { boundsOf, flatten, rasterize, type Flat, type Grid } from './raster'
import type { Part } from './mesh'
import type { PrintOptions } from '../options'

/** A cookie cutter's wall and flange, and a keychain's border and ring, in mm. */
export const CUTTER = { wall: 1.2, lip: 4, lipHeight: 1.6 }
export const KEYCHAIN = { border: 2, ring: 4.5, hole: 2.2 }
/** The thinnest step between two heights: a usual layer, so each step prints as at least one. */
export const LAYER = 0.2
/** The sizes each field takes, in mm. */
export const PRINT_LIMITS = { width: [10, 300], base: [0.4, 20], raise: [0.2, 30], height: [3, 60] } as const

/**
 * `width` and `depth` are the model's grid (the art and the room round it), `art` the art's own size;
 * `colors` how many colors the art has and `steps` how many heights they stand at.
 */
export type PrintModel = { parts: Part[]; width: number; depth: number; tall: number; art: { width: number; depth: number }; colors: number; steps: number }

/** Why these options can't make a model, or null when they can. */
export function printProblem(o: PrintOptions): string | null {
  const off = (key: keyof typeof PRINT_LIMITS) => !(o[key] >= PRINT_LIMITS[key][0] && o[key] <= PRINT_LIMITS[key][1])
  if (off('width')) return `Enter a width from ${PRINT_LIMITS.width[0]} to ${PRINT_LIMITS.width[1]} mm.`
  if (o.kind === 'cutter') return off('height') ? `Enter a height from ${PRINT_LIMITS.height[0]} to ${PRINT_LIMITS.height[1]} mm.` : null
  if (off('base')) return `Enter a plate from ${PRINT_LIMITS.base[0]} to ${PRINT_LIMITS.base[1]} mm thick.`
  if (off('raise')) return `Enter a relief height from ${PRINT_LIMITS.raise[0]} to ${PRINT_LIMITS.raise[1]} mm.`
  return null
}

/** How light a color looks, 0 to 1 (Rec. 709 luma on the sRGB values, plenty for ranking). */
export function lightness(hex: string): number {
  const n = parseInt(hex.replace('#', '').slice(0, 6).padEnd(6, '0'), 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

/** The cells of `on` with islands and holes under `min` cells taken away: a speck would print as a stray pin, a pinhole as nothing. */
export function cleanMask(on: Uint8Array, w: number, h: number, min: number): Uint8Array {
  const out = on.slice()
  const seen = new Uint8Array(w * h)
  const stack: number[] = []
  const cells: number[] = []
  for (const want of [1, 0]) {
    seen.fill(0)
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || out[s] !== want) continue
      cells.length = 0
      stack.push(s)
      seen[s] = 1
      let edge = false
      while (stack.length) {
        const c = stack.pop()!
        cells.push(c)
        const x = c % w
        const y = (c - x) / w
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true
        for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1])
          if (n >= 0 && !seen[n] && out[n] === want) {
            seen[n] = 1
            stack.push(n)
          }
      }
      // Islands go; holes fill, but not the space round the art.
      if (cells.length < min && !(want === 0 && edge)) for (const c of cells) out[c] = want ? 0 : 1
    }
  }
  return out
}

/** The shapes to print, in mm, scaled so the art is `width` wide; each with its ink's index. */
function shapesOf(doc: Doc, inks: InkEdits, o: PrintOptions) {
  const shown = visiblePaths(doc, inks)
  const art = o.kind === 'relief' && !o.noBackground ? shown : withoutBackground(shown, doc.width, doc.height)
  const behind = shown.find((p) => !art.includes(p) && !p.stroke)?.fill ?? null
  // A first pass in px finds the art's bounds, and so the scale; the second cuts curves to that scale.
  const rough = art.map((p) => ({ rings: flatten(p.d, 1, 4).map((s) => s.pts), stroke: p.stroke, ink: 0 }))
  const b = boundsOf(rough)
  if (!b) return null
  const s = o.width / (b.x1 - b.x0)
  const colors: string[] = []
  const shapes: Flat[] = art.map((p) => {
    let ink = colors.indexOf(p.fill)
    if (ink < 0) ink = colors.push(p.fill) - 1
    const subs = flatten(p.d, s)
    // A closed line runs back to its start.
    const rings = subs.map((sub) => (p.stroke && sub.closed ? [...sub.pts, sub.pts[0]] : sub.pts))
    return { rings, ...(p.stroke ? { stroke: p.stroke * s } : {}), ink }
  })
  return { shapes, colors, behind }
}

/** The cells where `pick` holds, as a field over their bounds and one cell more, and where that block sits. */
function blockOf(g: Grid, pick: (ink: number) => boolean) {
  let x0 = g.w
  let y0 = g.h
  let x1 = -1
  let y1 = -1
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++)
      if (pick(g.ink[j * g.w + i])) {
        if (i < x0) x0 = i
        if (i > x1) x1 = i
        if (j < y0) y0 = j
        if (j > y1) y1 = j
      }
  if (x1 < 0) return null
  x0 = Math.max(0, x0 - 1)
  y0 = Math.max(0, y0 - 1)
  x1 = Math.min(g.w - 1, x1 + 1)
  y1 = Math.min(g.h - 1, y1 + 1)
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const on = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) on[j * w + i] = pick(g.ink[(j + y0) * g.w + i + x0]) ? 1 : 0
  return { field: maskField(on, w, h), x0, y0 }
}

/**
 * The model for these options, or null when there is nothing to print. `fine` is for the file; the
 * preview works on a coarser grid. Throws with a sentence when the options can't make one.
 */
export function printModel(doc: Doc, inks: InkEdits, o: PrintOptions, fine = true): PrintModel | null {
  const problem = printProblem(o)
  if (problem) throw new Error(problem)
  const got = shapesOf(doc, inks, o)
  if (!got) return null
  const { shapes, colors, behind } = got
  const b = boundsOf(shapes)!
  const longest = Math.max(b.x1 - b.x0, b.y1 - b.y0)
  const cell = fine ? Math.max(0.05, longest / 1600) : Math.max(0.2, longest / 240)
  const pad = (o.kind === 'cutter' ? CUTTER.wall + CUTTER.lip : o.kind === 'keychain' ? KEYCHAIN.border + KEYCHAIN.ring * 2 : 0) + cell * 3
  const g = rasterize(shapes, cell, pad)
  if (!g) return null
  const tol = fine ? Math.min(0.03, cell * 0.4) : cell * 0.5
  // A piece under half a millimeter across is finer than a nozzle draws.
  const minArea = fine ? Math.max(0.25, cell * cell * 2) : cell * cell * 2
  const polys = (f: Field, x0 = 0, y0 = 0) => polygonsOf(f, (p: Pt) => ({ x: (p.x + x0 + 0.5) * cell, y: (p.y + y0 + 0.5) * cell }), tol, minArea)
  const model = (parts: Part[]): PrintModel => {
    const kept = parts.filter((p) => p.polygons.length)
    return { parts: kept, width: g.w * cell, depth: g.h * cell, tall: Math.max(0, ...kept.map((p) => p.z1)), art: { width: b.x1 - b.x0, depth: b.y1 - b.y0 }, colors: colors.length, steps: o.kind === 'cutter' ? 0 : steps }
  }

  // The art's outline, cleaned, and the signed distance to it in mm, for the cutter and the keychain.
  const outline = () => {
    const on = new Uint8Array(g.w * g.h)
    for (let i = 0; i < on.length; i++) on[i] = g.ink[i] >= 0 ? 1 : 0
    const clean = cleanMask(on, g.w, g.h, Math.ceil(4 / (cell * cell)))
    const sd = signedDistance(clean, g.w, g.h)
    for (let i = 0; i < sd.length; i++) sd[i] *= cell
    return { clean, sd }
  }
  const band = (sd: Float32Array, lo: number, hi: number): Field => {
    const v = new Float32Array(sd.length)
    for (let i = 0; i < v.length; i++) v[i] = Math.min(sd[i] - lo, hi - sd[i])
    return { w: g.w, h: g.h, v }
  }

  if (o.kind === 'cutter') {
    const { sd } = outline()
    return model([
      { name: 'Cutting wall', color: '#D0D0D0', polygons: polys(band(sd, 0, CUTTER.wall)), z0: 0, z1: o.height },
      { name: 'Flange', color: '#D0D0D0', polygons: polys(band(sd, CUTTER.wall, CUTTER.wall + CUTTER.lip)), z0: 0, z1: CUTTER.lipHeight },
    ])
  }

  // Each color's height: ranked by lightness, the tallest `raise` over the plate. With more colors than
  // layers in that height, colors next to each other in the ranking share a height.
  const order = colors.map((_, k) => k).sort((p, q) => (lightness(colors[q]) - lightness(colors[p])) * (o.tallest === 'dark' ? 1 : -1))
  const steps = Math.max(1, Math.min(colors.length, Math.floor(o.raise / LAYER + 1e-9)))
  const art: Part[] = []
  order.forEach((k, rank) => {
    const block = blockOf(g, (ink) => ink === k)
    if (!block) return
    const z1 = o.base + (o.raise * (Math.floor((rank * steps) / colors.length) + 1)) / steps
    art.push({ name: `Color ${colors[k].toUpperCase()}`, color: colors[k], polygons: polys(block.field, block.x0, block.y0), z0: o.base, z1 })
  })

  if (o.kind === 'keychain') {
    const { clean, sd } = outline()
    // The ring sits on the plate's top edge above the art's middle: its hole clears the plate, so the art keeps every part.
    let ax0 = g.w
    let ax1 = -1
    for (let i = 0; i < clean.length; i++)
      if (clean[i]) {
        const x = i % g.w
        if (x < ax0) ax0 = x
        if (x > ax1) ax1 = x
      }
    const cx = ((ax0 + ax1) / 2 + 0.5) * cell
    const span = Math.ceil(KEYCHAIN.ring / cell)
    const mid = Math.round(cx / cell - 0.5)
    let top = Infinity
    for (let j = 0; j < g.h && top === Infinity; j++)
      for (let i = Math.max(0, mid - span); i <= Math.min(g.w - 1, mid + span); i++)
        if (sd[j * g.w + i] < KEYCHAIN.border) {
          top = (j + 0.5) * cell
          break
        }
    const cy = top - KEYCHAIN.ring + 2
    const v = new Float32Array(sd.length)
    for (let j = 0; j < g.h; j++)
      for (let i = 0; i < g.w; i++) {
        const d = Math.hypot((i + 0.5) * cell - cx, (j + 0.5) * cell - cy)
        v[j * g.w + i] = Math.min(Math.max(KEYCHAIN.border - sd[j * g.w + i], KEYCHAIN.ring - d), d - KEYCHAIN.hole)
      }
    const plate: Part = { name: 'Plate', color: behind ?? '#FFFFFF', polygons: polys({ w: g.w, h: g.h, v }), z0: 0, z1: o.base }
    return model([plate, ...art])
  }

  // A relief's plate: under all of the art, in the background's color, or the color that covers most.
  const all = blockOf(g, (ink) => ink >= 0)!
  const area = colors.map(() => 0)
  for (const ink of g.ink) if (ink >= 0) area[ink]++
  const most = colors[area.indexOf(Math.max(...area))]
  return model([{ name: 'Plate', color: behind ?? most, polygons: polys(all.field, all.x0, all.y0), z0: 0, z1: o.base }, ...art])
}
