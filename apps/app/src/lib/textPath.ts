/**
 * Type on a path: the line words can follow (a line, or a filled shape's edge),
 * where along it a click or a drag is, and how each letter stands on it. As
 * Illustrator's Rainbow effect: a letter is never bent, only turned to the line
 * under it. Setting the type is lib/textRender.ts.
 */
import type { ShownPath } from './doc'
import { ends, nearestOnPath, sample, segmentCount } from './nodeops'
import { extentOf, fillHas, nearSegment, showing } from './pathNodes'
import { serializePath, type Pt, type Subpath } from './pathdata'
import { parse } from './shared'
import { textOf, type TextAlong, type TextInfo } from './textShape'
import { frameAt, normal, railOf, wayAt, type Rail } from './widthLine'

/** A place words can start: on a shape's outline there, `up` the way they'd stand, `room` the outline's length, and `half` the line's width to each side of it. */
export type PathSpot = { id: string; at: Pt; up: Pt; along: Pick<TextAlong, 'd' | 'start' | 'flip'>; room: number; closed: boolean; half: number }

type Sheet = { width: number; height: number }
const onSheet = (p: Pt, s: Sheet) => p.x >= 0 && p.y >= 0 && p.x <= s.width && p.y <= s.height

/** Twice the area a closed outline holds; positive when it runs clockwise on screen. */
const turning = (s: Subpath) => {
  const pts = sample(s)
  return pts.reduce((sum, p, i) => ((q) => sum + p.x * q.y - q.x * p.y)(pts[(i + 1) % pts.length]), 0)
}

/**
 * The outline of `shapes` (in paint order) nearest to `p`, within `reach`, that shows there. Letters aren't lines to follow. None where a click
 * would pick the text there instead. `sheet` is the drawing's size. */
export function pathSpot(shapes: readonly ShownPath[], p: Pt, reach: number, sheet: Sheet): PathSpot | null {
  if (shapes.some((s) => textOf(s) && fillHas(s, p))) return null
  const { seen } = showing(shapes, reach / 8)
  let best: { shape: ShownPath; s: Subpath; seg: number; t: number; at: Pt } | null = null
  let by = reach
  for (const shape of shapes) {
    const half = (shape.stroke ?? 0) / 2
    const subs = parse(shape.d)
    const [lo, hi] = extentOf(subs).nodes
    if (!nearSegment(lo, hi, p, by + half) || textOf(shape)) continue
    for (const s of subs)
      for (let seg = 0; seg < segmentCount(s); seg++) {
        const [a, b] = ends(s, seg)
        if (!nearSegment(a, b, p, by + half)) continue
        const on = nearestOnPath([{ closed: false, nodes: [a, b] }], p)
        // Anywhere on a thick line is on it.
        const dist = on && Math.max(0, on.dist - half)
        if (!on || dist === null || dist > by || !seen(shape, on.at)) continue
        by = dist
        best = { shape, s, seg, t: on.t, at: on.at }
      }
  }
  if (!best) return null
  const { shape, s, at } = best
  const start = wayAt(s, best.seg, best.t)
  if (start === null) return null
  const rail = railOf(s)
  const { t } = frameAt(rail, start)
  // Outside a shape, reading clockwise; along a line, left to right where it was clicked.
  let flip = s.closed ? turning(s) < 0 : t.x < -1e-6
  const n = normal(t)
  // A letter's share of the drawing, whatever the zoom.
  const tall = 0.03 * Math.max(sheet.width, sheet.height)
  const fits = (k: number) => onSheet({ x: at.x + n.x * k * tall, y: at.y + n.y * k * tall }, sheet)
  // Round a background they'd be off the drawing: inside it, then.
  if (!fits(flip ? -1 : 1) && fits(flip ? 1 : -1)) flip = !flip
  return { id: shape.id, at, up: flip ? { x: -n.x, y: -n.y } : n, along: { d: serializePath([s]), start, flip }, room: rail.length, closed: s.closed, half: (shape.stroke ?? 0) / 2 }
}

// ---- Setting the letters --------------------------------------------------------------

/** The line of a text, as the letters need it; null when it has no length. */
export function baselineOf(along: TextAlong): { length: number; closed: boolean; start: number; stand: (middle: number, width: number) => { p: Pt; t: Pt; n: Pt } } | null {
  const s = parse(along.d)[0]
  const rail = s && railOf(s)
  if (!rail?.segs.length) return null
  const way = along.flip ? -1 : 1
  return {
    length: rail.length,
    closed: s.closed,
    start: along.flip ? (1 - along.start) * rail.length : along.start * rail.length,
    /** Where a letter's middle goes, `middle` along in the words' own direction, and the way it faces. */
    stand: (middle, width) => {
      const at = (d: number) => pointOn(rail, along.flip ? rail.length - d : d)
      const here = at(middle)
      // Turned to the line from one of its sides to the other, so a corner or a wobble under it doesn't throw it.
      const [a, b] = [at(middle - width / 2).p, at(middle + width / 2).p]
      const l = Math.hypot(b.x - a.x, b.y - a.y)
      const t = l > width * 0.1 && l > 1e-9 ? { x: (b.x - a.x) / l, y: (b.y - a.y) / l } : { x: here.t.x * way, y: here.t.y * way }
      return { p: here.p, t, n: normal(t) }
    },
  }
}

/** The place `d` along: round and round a closed outline, and straight on past a line's ends. */
function pointOn(rail: Rail, d: number): { p: Pt; t: Pt } {
  const { length, closed } = rail
  const on = closed ? ((d % length) + length) % length : Math.min(length, Math.max(0, d))
  const f = frameAt(rail, on / length)
  return closed || on === d ? f : { p: { x: f.p.x + f.t.x * (d - on), y: f.p.y + f.t.y * (d - on) }, t: f.t }
}

// ---- Sliding them along ----------------------------------------------------------------

type Placed = Pick<TextInfo, 'at' | 'along'>

/** Where a text's words start on its line, in the drawing: the place, the way the words stand there, and the way they run. */
export function startOf(t: Placed): { p: Pt; up: Pt; run: Pt } | null {
  const s = t.along && parse(t.along.d)[0]
  const rail = s && railOf(s)
  if (!t.along || !rail?.segs.length) return null
  const f = frameAt(rail, t.along.start)
  const k = t.along.flip ? -1 : 1
  const [a, b, c, e, x, y] = t.at
  const drawn = (v: Pt) => ({ x: a * v.x + c * v.y, y: b * v.x + e * v.y })
  const go = drawn(f.t)
  const l = (Math.hypot(go.x, go.y) || 1) * k
  const run = { x: go.x / l, y: go.y / l }
  // Square to the line as it's drawn, on the letters' side: a text scaled more one way than the other leans, and a mirrored one stands on the other side.
  const lean = drawn(normal(f.t))
  const up = normal(run)
  const side = (lean.x * up.x + lean.y * up.y) * k < 0 ? -1 : 1
  const at = drawn(f.p)
  return { p: { x: at.x + x, y: at.y + y }, up: { x: side * up.x, y: side * up.y }, run }
}

/** `to` in the space of a text's line, which is where nearest is measured; null for a text squashed flat. */
function inLine(at: TextInfo['at'], to: Pt): Pt | null {
  const [a, b, c, e, x, y] = at
  const det = a * e - b * c
  return det ? { x: (e * (to.x - x) - c * (to.y - y)) / det, y: (a * (to.y - y) - b * (to.x - x)) / det } : null
}

/** The place on `s` nearest to `q`, if any is nearer than `by`. */
function nearer(s: Subpath, q: Pt, by: number): { seg: number; t: number } | null {
  let best: { seg: number; t: number } | null = null
  for (let seg = 0; seg < segmentCount(s); seg++) {
    const [m, n] = ends(s, seg)
    if (!nearSegment(m, n, q, by)) continue
    const on = nearestOnPath([{ closed: false, nodes: [m, n] }], q)
    if (!on || on.dist >= by) continue
    by = on.dist
    best = { seg, t: on.t }
  }
  return best
}

/** Which side of the line: 1 for the left of the way it was drawn, whichever side the words are on. */
export type Side = 1 | -1

/**
 * Where a text's handle goes, and on which side of its line: `hang` off it, below the letters, or nearer where the line bends round
 * it or another stretch is as near, so that the place nearest to the handle is always where the words start. Over
 * the letters only where below them is off the drawing.
 */
export function handleOf(t: Placed, hang: number, sheet: Sheet): { at: Pt; side: Side } | null {
  const s = startOf(t)
  const line = t.along && parse(t.along.d)[0]
  const from = s && inLine(t.at, s.p)
  if (!s || !t.along || !line || !from) return null
  const clear = (to: Pt) => ((q) => !!q && !nearer(line, q, 0.97 * Math.hypot(q.x - from.x, q.y - from.y)))(inLine(t.at, to))
  const spot = (k: number) => ({ at: { x: s.p.x + s.up.x * k * hang, y: s.p.y + s.up.y * k * hang }, side: (k > 0 === t.along!.flip ? -1 : 1) as Side })
  for (const k of [-1, -0.7, -0.45, -0.25, 1, 0.7, 0.45, 0.25]) {
    const h = spot(k)
    if (onSheet(h.at, sheet) && clear(h.at)) return h
  }
  return spot(-0.25)
}

/**
 * A text's line with its handle, held on `side` of it, dragged to `to`. Pulled over to the other side by more than
 * `reach`, it takes the words across.
 */
export function slid(t: Placed, to: Pt, side: Side, reach: number): { along: TextAlong; side: Side } | null {
  const line = t.along && parse(t.along.d)[0]
  const q = inLine(t.at, to)
  const on = line && q && nearer(line, q, Infinity)
  const start = on && wayAt(line, on.seg, on.t)
  if (!t.along || typeof start !== 'number') return null
  const along = { ...t.along, start }
  const s = startOf({ at: t.at, along })
  if (!s) return null
  const over = ((to.x - s.p.x) * s.up.x + (to.y - s.p.y) * s.up.y) * (along.flip ? -1 : 1)
  return over * side < -reach ? { along: { ...along, flip: !along.flip }, side: side === 1 ? -1 : 1 } : { along, side }
}
