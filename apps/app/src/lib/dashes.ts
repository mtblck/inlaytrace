/** Dashes worked out as lines of their own, for what can't be told to draw a line dashed: its area as a shape, a cutter's path, a 3D print. */
import type { Cubic } from 'inlaytrace/experimental'
import type { LineStyle } from './lineStyle'
import { cubicOf, fromCubics, pointAt, segmentCount, splitCubic } from './nodeops'
import { parsePath, serializePath, type Pt, type Subpath } from './pathdata'
import { strokeRings } from './strokeOutline'
import type { Box } from './transform'

/** A dot's length, in px: enough to have a direction, for square ends to follow (as SVG says; Chrome draws them upright). */
const DOT = 0.01
/** More dashes than this can't be told apart, and would take minutes to work out. */
export const MAX_DASHES = 2000

/** A segment's length, and the part of it between two distances along it. */
function ruler(c: Cubic, line: boolean) {
  const N = line ? 1 : 64
  const at = [0]
  for (let k = 1, prev = c[0]; k <= N; k++) {
    const p = line ? c[3] : pointAt(c, k / N)
    at.push(at[k - 1] + Math.hypot(p.x - prev.x, p.y - prev.y))
    prev = p
  }
  const t = (d: number) => {
    let k = 1
    while (k < N && at[k] < d) k++
    return Math.min(1, (k - 1 + (d - at[k - 1]) / Math.max(at[k] - at[k - 1], 1e-12)) / N)
  }
  const on = (d: number): Pt => ({ x: c[0].x + (c[3].x - c[0].x) * t(d), y: c[0].y + (c[3].y - c[0].y) * t(d) })
  const part = (from: number, to: number): Cubic => {
    if (line) return [on(from), on(from), on(to), on(to)]
    const b = t(to)
    return splitCubic(splitCubic(c, b)[0], Math.min(1, t(from) / Math.max(b, 1e-12)))[1]
  }
  return { length: at[N], part }
}

/**
 * A line cut into its dashes, each an open line, as SVG lays them out: from
 * each subpath's start, going on around its corners. A closed line that ends
 * partway through a dash runs on into its first. Null when there would be more
 * than MAX_DASHES.
 */
export function dashed(subs: Subpath[], line: LineStyle | undefined, width: number): Subpath[] | null {
  const pattern = line?.dash?.map((v) => v * width)
  if (!pattern) return subs
  const out: Subpath[] = []
  let count = 0
  for (const s of subs) {
    const runs: Cubic[][] = []
    let i = 0
    let left = pattern[0]
    let run: Cubic[] = []
    const flush = () => {
      if (!run.length) return
      runs.push(run)
      count++
      run = []
    }
    for (let k = 0; k < segmentCount(s); k++) {
      const a = s.nodes[k]
      const b = s.nodes[(k + 1) % s.nodes.length]
      const { length, part } = ruler(cubicOf(a, b), !a.out && !b.in)
      let at = 0
      while (length - at > 1e-6) {
        const end = Math.min(length, at + left)
        if (i % 2 === 0) {
          // A dot: too short to see along the line, its ends are what shows.
          const to = left ? end : Math.min(length, at + DOT)
          if (to > at) run.push(part(at, to))
        }
        left -= end - at
        at = end
        if (left > 1e-9) break
        flush()
        if (count > MAX_DASHES) return null
        i = (i + 1) % pattern.length
        left = pattern[i]
      }
    }
    // One dash longer than the whole way around: as it was, its first corner too.
    if (s.closed && i === 0 && run.length && !runs.length) {
      out.push(s)
      continue
    }
    if (s.closed && run.length && runs.length) runs[0].unshift(...run.splice(0))
    flush()
    for (const r of runs) out.push(fromCubics(r, false))
  }
  return out
}

/** The area a line covers, dashes and all, as closed rings for the nonzero rule; null for too many dashes. */
export function lineRings(subs: Subpath[], width: number, line: LineStyle | undefined): Subpath[] | null {
  const parts = dashed(subs, line, width)
  return parts && strokeRings(parts, width, line)
}

/** The path of the area a line covers, for what draws only round, unbroken lines; null for a line that is one, or has too many dashes. */
export function lineArea(p: { d: string; stroke?: number; line?: LineStyle }): string | null {
  const rings = p.stroke && p.line ? lineRings(parsePath(p.d), p.stroke, p.line) : null
  return rings && serializePath(rings)
}

/** The box a shape covers, its line's width and any sharp corners and square ends included. `boxOf` measures a path. */
export function coveredBox(p: { d: string; stroke?: number; line?: LineStyle }, boxOf: (subs: Subpath[]) => Box | null): Box | null {
  const subs = parsePath(p.d)
  if (p.stroke && (p.line?.join === 'miter' || p.line?.cap === 'square')) {
    const drawn = boxOf(strokeRings(subs, p.stroke, p.line))
    // A flat-ended line of no length covers nothing, but still has its place.
    if (drawn) return drawn
  }
  const b = boxOf(subs)
  const e = (p.stroke ?? 0) / 2
  return b && { x: b.x - e, y: b.y - e, w: b.w + 2 * e, h: b.h + 2 * e }
}

/** The length of a path's outlines. */
export const lengthOf = (subs: Subpath[]) =>
  subs.reduce((sum, s) => {
    for (let k = 0; k < segmentCount(s); k++) {
      const a = s.nodes[k]
      const b = s.nodes[(k + 1) % s.nodes.length]
      sum += ruler(cubicOf(a, b), !a.out && !b.in).length
    }
    return sum
  }, 0)

/** A line's own path for a cutter or CAD, which draw it with no width: in its dashes, or whole where those are only dots. */
export const centerline = (subs: Subpath[], line: LineStyle | undefined, width: number) => (line?.dash?.some((v, i) => i % 2 === 0 && v > 0) ? dashed(subs, line, width) ?? subs : subs)
