/**
 * Stickers: a solid backing behind a trace, so it can be printed and cut out
 * as one piece.
 *
 * The backing's shape is either the drawing's own outline grown by a margin
 * ('contour', a die-cut sticker) or a plain circle, oval, square or rectangle
 * round it. For a contour the shapes are drawn into a mask, their holes are
 * filled (a sticker is one solid piece, so the inside of an O is backing
 * too), the mask is grown by the margin with an exact distance transform, and
 * tight inside corners are rounded off so a blade can follow them; then Inlay
 * traces the mask, so the backing is one smooth path like any other shape.
 *
 * A cut line is the backing's edge without the bleed: the backing reaches
 * `bleed` past it, so a cut that lands a little off the line never shows a
 * sliver of the background. Or, with `cutAlong: 'art'`, it goes round the art
 * itself, `cutOffset` out (a kiss cut inside a larger backing): each piece of
 * the art apart from the others gets a loop of its own.
 */
import { attr, toSvg, traceRaw, type InlayPath, type InlayResult } from './inlay'
import { mapPoints, parsePath, serializePath, type Pt, type Subpath } from './path'
import { hypot2 } from './hypot'

export type StickerShape = 'contour' | 'circle' | 'oval' | 'square' | 'rectangle'

export type StickerOptions = {
  /** The backing's shape: the drawing's outline grown by `margin` ('contour', the default), or a circle, oval, square or rectangle round it. */
  shape?: StickerShape
  /** Px from the drawing to the backing's edge (the cut). Default 4% of the drawing's longer side. */
  margin?: number
  /** Contour: inside corners are rounded to at least this radius, in px, so a blade can follow them. Default half the margin. */
  roundOff?: number
  /** Square and rectangle: corner radius, as a share (0–1) of half the shorter side. 0, the default, is sharp; 1 makes a rectangle a pill. */
  corners?: number
  /** The backing's colour. Default '#ffffff'. */
  color?: string
  /** Also give the cut line: the backing's edge before `bleed`. */
  cutLine?: boolean
  /** Px the backing reaches past the cut line. Default 0. */
  bleed?: number
  /** Where the cut line goes: the backing's edge ('edge', the default) or around the art itself ('art'), `cutOffset` out. */
  cutAlong?: 'edge' | 'art'
  /** With `cutAlong: 'art'`: px from the art to the cut. Default 1% of the drawing's longer side. */
  cutOffset?: number
  /** Leave out a background (a filled shape at least 95% of the drawing's width and height), as it isn't part of the art. Default true. */
  background?: boolean
}

export type StickerResult = {
  /** The backing: a filled shape, drawn behind the art. Its `d` is empty when there's nothing to back. */
  backing: InlayPath
  /** Path data for the cut line, when `cutLine` was asked for. */
  cutLine?: string
  /** The sticker's bounds in the drawing's px (the backing's, with its bleed). They can reach past the drawing's own edges. */
  box: { x: number; y: number; width: number; height: number }
  /** The art the backing was made for: the drawing's shapes, less its background (with `background`, the default). */
  art: InlayPath[]
}

/** A shape at least this share of the drawing's width and height is its background (as the app's objects.ts). */
const BACKGROUND = 0.95
/** The mask's longer side, in cells, at most; and its cells per drawing px, at most. */
const GRID = 1024
const MAX_SCALE = 4
/** The circle and ellipse as cubics: the handle length for a quarter turn. */
const KAPPA = 0.5522847498

const num = (v: number) => String(Math.round(v * 100) / 100)

type Box = { x0: number; y0: number; x1: number; y1: number }

/** The backing for a trace, and optionally its cut line. */
export function sticker(r: InlayResult, o: StickerOptions = {}): StickerResult {
  const shape = o.shape ?? 'contour'
  const color = o.color ?? '#ffffff'
  const art = o.background === false ? r.paths : r.paths.filter((p) => !isBackground(p, r))
  const shapes = art.map((p) => ({ subs: parsePath(p.d), stroke: p.stroke ?? 0 }))
  const box = boundsOf(shapes)
  if (!box) return { backing: { d: '', fill: color }, ...(o.cutLine ? { cutLine: '' } : {}), box: { x: 0, y: 0, width: r.width, height: r.height }, art }

  const side = Math.max(box.x1 - box.x0, box.y1 - box.y0, 1)
  const margin = Math.max(0, o.margin ?? 0.04 * side)
  const bleed = Math.max(0, o.bleed ?? 0)
  const roundOff = Math.max(0, o.roundOff ?? margin / 2)

  const alongArt = o.cutLine && o.cutAlong === 'art'
  // Never past the margin, so the cut stays inside the backing (a kiss cut).
  const cutOffset = Math.min(margin, Math.max(0, o.cutOffset ?? 0.01 * side))

  // The mask: the art plus room round it for the margin, the bleed and the round-off's overshoot (and the cut's, round the art).
  const pad = Math.max(margin + bleed + roundOff, alongArt ? 1.5 * cutOffset : 0) + 2
  const scale = Math.min(MAX_SCALE, GRID / (side + 2 * pad))
  const ox = box.x0 - pad
  const oy = box.y0 - pad
  const w = Math.ceil((box.x1 - box.x0 + 2 * pad) * scale)
  const h = Math.ceil((box.y1 - box.y0 + 2 * pad) * scale)
  const toGrid = (p: Pt): Pt => ({ x: (p.x - ox) * scale, y: (p.y - oy) * scale })
  const art0 = new Uint8Array(w * h)
  for (const s of shapes) {
    const rings = s.subs.map((sub) => flatten(mapPoints([sub], toGrid)[0]!))
    if (s.stroke > 0) strokeRings(art0, w, h, rings, (s.stroke / 2) * scale)
    else fillRings(art0, w, h, rings)
  }
  fillHoles(art0, w, h)

  const fromGrid = (p: Pt): Pt => ({ x: p.x / scale + ox, y: p.y / scale + oy })
  let backingD: string
  let cutD: string | undefined
  let out: Box
  /** The art grown by `by`, its inside corners rounded to `round`, its holes filled. */
  const grownBy = (by: number, round: number) => {
    const m = grow(art0, w, h, (by + round) * scale)
    if (round > 0) shrink(m, w, h, round * scale)
    fillHoles(m, w, h)
    return m
  }
  const trace = (m: Uint8Array) => {
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      const v = m[i] ? 0 : 255
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v
      rgba[i * 4 + 3] = 255
    }
    const t = traceRaw(rgba, w, h, { mode: 'binary', threshold: 128, speckle: 0, tolerance: 0.75, cornerAngle: 60 })
    return serializePath(t.paths.flatMap((p) => mapPoints(parsePath(p.d), fromGrid)))
  }
  if (shape === 'contour') {
    const grown = (by: number) => grownBy(by, roundOff)
    const back = grown(margin + bleed)
    backingD = trace(back)
    if (o.cutLine) cutD = bleed > 0 ? trace(grown(margin)) : backingD
    out = maskBounds(back, w, h, fromGrid)
  } else {
    const hull = hullOf(art0, w, h).map(fromGrid)
    const make = (by: number) => geometric(shape, hull, box, by, o.corners ?? 0, margin)
    const back = make(margin + bleed)
    backingD = back.d
    if (o.cutLine) cutD = bleed > 0 ? make(margin).d : back.d
    out = back.box
  }
  // Round the art: its outline `cutOffset` out, the inside corners rounded off by half that, so a blade can follow them.
  if (alongArt) cutD = trace(grownBy(cutOffset, cutOffset / 2))
  return {
    backing: { d: backingD, fill: color },
    ...(o.cutLine ? { cutLine: cutD ?? '' } : {}),
    box: { x: out.x0, y: out.y0, width: out.x1 - out.x0, height: out.y1 - out.y0 },
    art,
  }
}

/**
 * The sticker as an SVG document: the backing (`id="sticker-backing"`), the
 * art over it, and the cut line on top (`id="cut-line"`, an unfilled
 * hairline). The page is the sticker's box, so it can reach past the
 * drawing's own edges.
 */
export function stickerSvg(r: InlayResult, o: StickerOptions = {}): string {
  const s = sticker(r, o)
  const { x, y, width, height } = s.box
  const svg = toSvg({ ...r, paths: s.art })
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="${num(x)} ${num(y)} ${num(width)} ${num(height)}">\n`
  const backing = s.backing.d ? `<path id="sticker-backing" d="${attr(s.backing.d)}" fill="${attr(s.backing.fill)}"/>\n` : ''
  const cut = s.cutLine ? `\n<path id="cut-line" d="${attr(s.cutLine)}" fill="none" stroke="#ec008c" stroke-width="1" vector-effect="non-scaling-stroke"/>` : ''
  return svg.replace(/^<svg[^>]*>\n/, open + backing).replace(/\n<\/svg>\n$/, `${cut}\n</svg>\n`)
}

/** Whether a shape is the drawing's background: filled, and at least 95% of its width and height. */
function isBackground(p: InlayPath, r: InlayResult) {
  if (p.stroke) return false
  const b = boundsOf([{ subs: parsePath(p.d), stroke: 0 }])
  return !!b && b.x1 - b.x0 >= BACKGROUND * r.width && b.y1 - b.y0 >= BACKGROUND * r.height
}

/** The shapes' bounds, by their nodes and handles (a curve stays inside its handles), and half a stroke round lines. */
function boundsOf(shapes: { subs: Subpath[]; stroke: number }[]): Box | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of shapes) {
    const e = s.stroke / 2
    for (const sub of s.subs)
      for (const n of sub.nodes)
        for (const p of [n, n.in, n.out]) {
          if (!p) continue
          x0 = Math.min(x0, p.x - e)
          y0 = Math.min(y0, p.y - e)
          x1 = Math.max(x1, p.x + e)
          y1 = Math.max(y1, p.y + e)
        }
  }
  return x0 <= x1 ? { x0, y0, x1, y1 } : null
}

/** A subpath as points: each node, and along a curve a point every cell or so. Closed rings repeat their first point at the end. */
function flatten(s: Subpath): Pt[] {
  const out: Pt[] = []
  const n = s.nodes.length
  if (!n) return out
  out.push({ x: s.nodes[0]!.x, y: s.nodes[0]!.y })
  const last = s.closed ? n : n - 1
  for (let i = 0; i < last; i++) {
    const a = s.nodes[i]!
    const b = s.nodes[(i + 1) % n]!
    if (!a.out && !b.in) {
      out.push({ x: b.x, y: b.y })
      continue
    }
    const c1 = a.out ?? a
    const c2 = b.in ?? b
    const len = hypot2(c1.x - a.x, c1.y - a.y) + hypot2(c2.x - c1.x, c2.y - c1.y) + hypot2(b.x - c2.x, b.y - c2.y)
    const k = Math.min(256, Math.max(1, Math.ceil(len)))
    for (let j = 1; j <= k; j++) {
      const t = j / k
      const u = 1 - t
      out.push({
        x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
        y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
      })
    }
  }
  return out
}

/** Fill one shape's rings into the mask by the nonzero rule, at cell centres. */
function fillRings(mask: Uint8Array, w: number, h: number, rings: Pt[][]) {
  const rows: number[][] = Array.from({ length: h }, () => [])
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!
      const b = ring[(i + 1) % ring.length]!
      if (a.y === b.y) continue
      const dir = a.y < b.y ? 1 : -1
      const [p, q] = a.y < b.y ? [a, b] : [b, a]
      const from = Math.max(0, Math.ceil(p.y - 0.5))
      const to = Math.min(h - 1, Math.ceil(q.y - 0.5) - 1)
      for (let y = from; y <= to; y++) {
        const cy = y + 0.5
        rows[y]!.push(p.x + ((cy - p.y) / (q.y - p.y)) * (q.x - p.x), dir)
      }
    }
  }
  for (let y = 0; y < h; y++) {
    const row = rows[y]!
    if (!row.length) continue
    const xs: { x: number; d: number }[] = []
    for (let i = 0; i < row.length; i += 2) xs.push({ x: row[i]!, d: row[i + 1]! })
    xs.sort((a, b) => a.x - b.x)
    let wind = 0
    for (let i = 0; i < xs.length - 1; i++) {
      wind += xs[i]!.d
      if (!wind) continue
      const from = Math.max(0, Math.ceil(xs[i]!.x - 0.5))
      const to = Math.min(w - 1, Math.ceil(xs[i + 1]!.x - 0.5) - 1)
      for (let x = from; x <= to; x++) mask[y * w + x] = 1
    }
  }
}

/** Stamp a line's rings into the mask as round-capped strokes `r` cells wide each side. */
function strokeRings(mask: Uint8Array, w: number, h: number, rings: Pt[][], r: number) {
  const stamp = (cx: number, cy: number) => {
    const rr = Math.max(r, 0.5)
    for (let y = Math.max(0, Math.floor(cy - rr)); y <= Math.min(h - 1, Math.ceil(cy + rr)); y++)
      for (let x = Math.max(0, Math.floor(cx - rr)); x <= Math.min(w - 1, Math.ceil(cx + rr)); x++)
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rr * rr) mask[y * w + x] = 1
  }
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!
      const b = ring[i + 1] ?? a
      const k = Math.max(1, Math.ceil(hypot2(b.x - a.x, b.y - a.y) / Math.max(0.5, r / 2)))
      for (let j = 0; j < k; j++) stamp(a.x + ((b.x - a.x) * j) / k, a.y + ((b.y - a.y) * j) / k)
    }
  }
}

/** Fill the mask's holes: every empty cell that can't reach the edge through empty cells. */
function fillHoles(mask: Uint8Array, w: number, h: number) {
  const out = new Uint8Array(w * h)
  const stack: number[] = []
  const push = (i: number) => {
    if (!mask[i] && !out[i]) {
      out[i] = 1
      stack.push(i)
    }
  }
  for (let x = 0; x < w; x++) {
    push(x)
    push((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    push(y * w)
    push(y * w + w - 1)
  }
  while (stack.length) {
    const i = stack.pop()!
    const x = i % w
    if (x > 0) push(i - 1)
    if (x < w - 1) push(i + 1)
    if (i >= w) push(i - w)
    if (i < w * (h - 1)) push(i + w)
  }
  for (let i = 0; i < w * h; i++) if (!out[i]) mask[i] = 1
}

const INF = 1e20

/** Squared distance from each cell to the nearest cell where `seed` is set (Felzenszwalb and Huttenlocher's exact transform). */
function distance(seed: (i: number) => boolean, w: number, h: number): Float64Array {
  const f = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) f[i] = seed(i) ? 0 : INF
  const n = Math.max(w, h)
  const g = new Float64Array(n)
  const d = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const pass = (len: number) => {
    let k = 0
    v[0] = 0
    z[0] = -INF
    z[1] = INF
    for (let q = 1; q < len; q++) {
      // z[0] is -INF, so this stops at k = 0 at the latest.
      let s = (g[q]! + q * q - (g[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
      while (s <= z[k]!) {
        k--
        s = (g[q]! + q * q - (g[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
      }
      k++
      v[k] = q
      z[k] = s
      z[k + 1] = INF
    }
    k = 0
    for (let q = 0; q < len; q++) {
      while (z[k + 1]! < q) k++
      const p = v[k]!
      d[q] = (q - p) * (q - p) + g[p]!
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) g[y] = f[y * w + x]!
    pass(h)
    for (let y = 0; y < h; y++) f[y * w + x] = d[y]!
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) g[x] = f[y * w + x]!
    pass(w)
    for (let x = 0; x < w; x++) f[y * w + x] = d[x]!
  }
  return f
}

/** A new mask: every cell within `r` cells of the mask. */
function grow(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = distance((i) => mask[i] === 1, w, h)
  const out = new Uint8Array(w * h)
  const rr = r * r
  for (let i = 0; i < w * h; i++) if (d[i]! <= rr) out[i] = 1
  return out
}

/** Shrink the mask in place: keep only cells more than `r` cells from its outside. */
function shrink(mask: Uint8Array, w: number, h: number, r: number) {
  const d = distance((i) => mask[i] === 0, w, h)
  const rr = r * r
  for (let i = 0; i < w * h; i++) if (mask[i] && d[i]! <= rr) mask[i] = 0
}

/** The mask's bounds, in the drawing's px. */
function maskBounds(mask: Uint8Array, w: number, h: number, from: (p: Pt) => Pt): Box {
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  const a = from({ x: x0, y: y0 })
  const b = from({ x: x1 + 1, y: y1 + 1 })
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y }
}

/** The convex hull of the mask's cells (their corners), in cells. */
function hullOf(mask: Uint8Array, w: number, h: number): Pt[] {
  const pts: Pt[] = []
  for (let y = 0; y < h; y++) {
    let a = -1
    let b = -1
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        if (a < 0) a = x
        b = x
      }
    if (a < 0) continue
    pts.push({ x: a, y }, { x: a, y: y + 1 }, { x: b + 1, y }, { x: b + 1, y: y + 1 })
  }
  pts.sort((p, q) => p.x - q.x || p.y - q.y)
  if (pts.length < 3) return pts
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: Pt[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Pt[] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop()
    upper.push(p)
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}

/** The smallest circle round the points (Welzl's, iterative; the points come shuffled by a fixed seed, so the result is repeatable). */
function enclosingCircle(input: Pt[]): { x: number; y: number; r: number } {
  const pts = input.slice()
  let seed = 1
  for (let i = pts.length - 1; i > 0; i--) {
    seed = (seed * 16807) % 2147483647
    const j = seed % (i + 1)
    ;[pts[i], pts[j]] = [pts[j]!, pts[i]!]
  }
  const inside = (c: { x: number; y: number; r: number }, p: Pt) => hypot2(p.x - c.x, p.y - c.y) <= c.r + 1e-7
  const two = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: hypot2(a.x - b.x, a.y - b.y) / 2 })
  const three = (a: Pt, b: Pt, c: Pt) => {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y))
    if (Math.abs(d) < 1e-12) {
      // In a line: the circle on the two furthest apart.
      const cs = [two(a, b), two(a, c), two(b, c)]
      return cs.reduce((m, k) => (k.r > m.r ? k : m))
    }
    const a2 = a.x * a.x + a.y * a.y
    const b2 = b.x * b.x + b.y * b.y
    const c2 = c.x * c.x + c.y * c.y
    const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d
    const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d
    return { x, y, r: hypot2(a.x - x, a.y - y) }
  }
  if (!pts.length) return { x: 0, y: 0, r: 0 }
  let c = { x: pts[0]!.x, y: pts[0]!.y, r: 0 }
  for (let i = 1; i < pts.length; i++) {
    if (inside(c, pts[i]!)) continue
    c = { x: pts[i]!.x, y: pts[i]!.y, r: 0 }
    for (let j = 0; j < i; j++) {
      if (inside(c, pts[j]!)) continue
      c = two(pts[i]!, pts[j]!)
      for (let k = 0; k < j; k++) if (!inside(c, pts[k]!)) c = three(pts[i]!, pts[j]!, pts[k]!)
    }
  }
  return c
}

/** An ellipse (a circle when rx = ry) as four cubics. */
function ellipseD(cx: number, cy: number, rx: number, ry: number): string {
  const kx = KAPPA * rx
  const ky = KAPPA * ry
  return (
    `M${num(cx + rx)} ${num(cy)}` +
    `C${num(cx + rx)} ${num(cy + ky)} ${num(cx + kx)} ${num(cy + ry)} ${num(cx)} ${num(cy + ry)}` +
    `C${num(cx - kx)} ${num(cy + ry)} ${num(cx - rx)} ${num(cy + ky)} ${num(cx - rx)} ${num(cy)}` +
    `C${num(cx - rx)} ${num(cy - ky)} ${num(cx - kx)} ${num(cy - ry)} ${num(cx)} ${num(cy - ry)}` +
    `C${num(cx + kx)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ky)} ${num(cx + rx)} ${num(cy)}Z`
  )
}

/** A rectangle with corners of radius `r` (sharp at 0), clockwise from the top left. */
function rectD(x0: number, y0: number, x1: number, y1: number, r: number): string {
  if (r <= 0) return `M${num(x0)} ${num(y0)}L${num(x1)} ${num(y0)}L${num(x1)} ${num(y1)}L${num(x0)} ${num(y1)}Z`
  const k = KAPPA * r
  return (
    `M${num(x0 + r)} ${num(y0)}L${num(x1 - r)} ${num(y0)}` +
    `C${num(x1 - r + k)} ${num(y0)} ${num(x1)} ${num(y0 + r - k)} ${num(x1)} ${num(y0 + r)}` +
    `L${num(x1)} ${num(y1 - r)}` +
    `C${num(x1)} ${num(y1 - r + k)} ${num(x1 - r + k)} ${num(y1)} ${num(x1 - r)} ${num(y1)}` +
    `L${num(x0 + r)} ${num(y1)}` +
    `C${num(x0 + r - k)} ${num(y1)} ${num(x0)} ${num(y1 - r + k)} ${num(x0)} ${num(y1 - r)}` +
    `L${num(x0)} ${num(y0 + r)}` +
    `C${num(x0)} ${num(y0 + r - k)} ${num(x0 + r - k)} ${num(y0)} ${num(x0 + r)} ${num(y0)}Z`
  )
}

/**
 * A plain backing round the art's hull, `by` px out. Corners are sized on the
 * cut (`margin` out) and grow with the bleed, so the backing's edge stays the
 * same distance past the cut all the way round.
 */
function geometric(shape: Exclude<StickerShape, 'contour'>, hull: Pt[], box: Box, by: number, corners: number, margin: number): { d: string; box: Box } {
  if (shape === 'circle') {
    const c = enclosingCircle(hull)
    const r = c.r + by
    return { d: ellipseD(c.x, c.y, r, r), box: { x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r } }
  }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of hull) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  if (!(x0 <= x1)) ({ x0, y0, x1, y1 } = box)
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  if (shape === 'oval') {
    // The smallest upright ellipse with the art's proportions that holds it.
    const a = Math.max((x1 - x0) / 2, 1e-6)
    const b = Math.max((y1 - y0) / 2, 1e-6)
    let k = 0
    for (const p of hull) k = Math.max(k, hypot2((p.x - cx) / a, (p.y - cy) / b))
    const rx = a * k + by
    const ry = b * k + by
    return { d: ellipseD(cx, cy, rx, ry), box: { x0: cx - rx, y0: cy - ry, x1: cx + rx, y1: cy + ry } }
  }
  if (shape === 'square') {
    const s = Math.max(x1 - x0, y1 - y0) / 2
    x0 = cx - s
    x1 = cx + s
    y0 = cy - s
    y1 = cy + s
  }
  const cut = Math.min(x1 - x0, y1 - y0) / 2 + margin
  const r = Math.min(1, Math.max(0, corners)) * cut
  const R = r > 0 ? r + (by - margin) : 0
  const b = { x0: x0 - by, y0: y0 - by, x1: x1 + by, y1: y1 + by }
  return { d: rectD(b.x0, b.y0, b.x1, b.y1, Math.min(R, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2)), box: b }
}
