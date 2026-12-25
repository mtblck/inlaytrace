/**
 * A thin line's faded stretch, given back to the line.
 *
 * A white line a pixel wide between two black facets is white where it lies on a pixel's middle, and a gray where
 * it lies across two pixels or thins to half a pixel. Where a gray is in the palette (the drawing's own gray
 * facets), those pixels were labelled gray: a gray strip in the middle of a white line, or between two of its
 * dashes. The drawing has one line of one color, thinner or off the pixel grid there. So a thin region whose
 * color lies on the way from the color beside it to a lighter or darker one, and which touches a region of that
 * color only at its ends (along its length it would be an edge's blend, not a line), takes that color; the fit
 * (bands.ts) then reads how wide the line really is there from the pixels.
 */
import { hypot3 } from './hypot'
import { hexToRgb, type Rgb } from './palette'
import { RegionMap } from './regions'

/** A stretch is at most this wide (px): twice its area over its outline. */
const FADED_WIDE = 1.7
/** And at least this many pixels. */
const FADED_LEAST = 6
/** Its color lies this far along from the color beside it to the line's, */
const FADED_FROM = 0.2
const FADED_TO = 0.85
/** and no further than this (RGB) off the way between them. */
const FADED_OFF = 28
/** The color beside it is beside at least this share of its outline, */
const FADED_BESIDE = 0.6
/** and the line's color at most this share (its ends), but some. */
const FADED_ENDS = 0.3
/** The line and the color beside it differ by at least this (RGB). */
const FADED_CONTRAST = 100

/** Relabels each faded stretch (see above) to its line's label; returns how many pixels changed. */
export function fadedLines(labels: Int32Array, w: number, h: number, colors: string[], drawn: boolean[], skip?: (label: number) => boolean, pieces = new RegionMap(labels, w, h, () => true)): number {
  const rgb: (Rgb | null)[] = colors.map((c, l) => (c && drawn[l] && !skip?.(l) ? hexToRgb(c) : null))
  const { comp, compLabel, compArea } = pieces.get()
  const count = compArea.length
  // Each region's outline, by the label on its other side.
  const edge = new Float64Array(count)
  const beside: Map<number, number>[] = []
  const touch = (a: number, b: number) => {
    edge[a]++
    if (b < 0) return
    const m = (beside[a] ??= new Map())
    m.set(compLabel[b], (m.get(compLabel[b]) ?? 0) + 1)
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = comp[y * w + x]
      if (compArea[a] > 4000) continue
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx
        const ny = y + dy
        const b = nx < 0 || ny < 0 || nx >= w || ny >= h ? -1 : comp[ny * w + nx]
        if (b !== a) touch(a, b)
      }
    }
  const to = new Int32Array(count).fill(-1)
  let any = false
  for (let a = 0; a < count; a++) {
    const own = rgb[compLabel[a]]
    const near = beside[a]
    if (!own || !near || compArea[a] < FADED_LEAST || compArea[a] > 4000 || (2 * compArea[a]) / edge[a] > FADED_WIDE) continue
    // The color beside most of it.
    let side = -1
    for (const [l, c] of near) if (side < 0 || c > near.get(side)!) side = l
    const S = rgb[side]
    if (!S || near.get(side)! < FADED_BESIDE * edge[a]) continue
    let best = -1
    let bestOff = FADED_OFF
    for (const [l, c] of near) {
      const L = rgb[l]
      if (l === side || !L || c > FADED_ENDS * edge[a]) continue
      const v = [L[0] - S[0], L[1] - S[1], L[2] - S[2]]
      const len = hypot3(v[0], v[1], v[2])
      if (len < FADED_CONTRAST) continue
      const p = [own[0] - S[0], own[1] - S[1], own[2] - S[2]]
      const t = (p[0] * v[0] + p[1] * v[1] + p[2] * v[2]) / (len * len)
      if (t < FADED_FROM || t > FADED_TO) continue
      const off = hypot3(p[0] - t * v[0], p[1] - t * v[1], p[2] - t * v[2])
      if (off < bestOff) (bestOff = off), (best = l)
    }
    if (best >= 0) (to[a] = best), (any = true)
  }
  if (!any) return 0
  let changed = 0
  for (let i = 0; i < labels.length; i++) if (to[comp[i]] >= 0) (labels[i] = to[comp[i]]), changed++
  return changed
}
