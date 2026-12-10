import { describe, expect, it } from 'vitest'
import type { InlayResult } from './inlay'
import { parsePath } from './path'
import { sticker, stickerSvg } from './sticker'
import { trace } from './presets'

/** Every node of the path (curves stay inside their handles, and these are sampled densely enough by their nodes and handles). */
function bounds(d: string) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of parsePath(d))
    for (const n of s.nodes) {
      x0 = Math.min(x0, n.x)
      y0 = Math.min(y0, n.y)
      x1 = Math.max(x1, n.x)
      y1 = Math.max(y1, n.y)
    }
  return { x0, y0, x1, y1 }
}

const rect = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${y0}L${x1} ${y0}L${x1} ${y1}L${x0} ${y1}Z`
/** A 200 × 200 drawing: a cream background and a 100 px navy square in its middle. */
const square: InlayResult = {
  width: 200,
  height: 200,
  paths: [
    { d: rect(0, 0, 200, 200), fill: '#f3ede1' },
    { d: rect(50, 50, 150, 150), fill: '#1f3b4d' },
  ],
}

describe('sticker', () => {
  it('grows a contour by the margin and leaves the background out', () => {
    const s = sticker(square, { margin: 10, roundOff: 0 })
    const b = bounds(s.backing.d)
    expect(b.x0).toBeCloseTo(40, 0)
    expect(b.y0).toBeCloseTo(40, 0)
    expect(b.x1).toBeCloseTo(160, 0)
    expect(b.y1).toBeCloseTo(160, 0)
    expect(s.backing.fill).toBe('#ffffff')
    expect(s.art.map((p) => p.fill)).toEqual(['#1f3b4d'])
    expect(s.box.width).toBeCloseTo(120, 0)
  })

  it('rounds the grown corners: a square grows into a rounded square, not a bigger square', () => {
    const d = sticker(square, { margin: 20, roundOff: 0 }).backing.d
    // The corner of the square plus 20 px each way is outside a 20 px round corner.
    const nodes = parsePath(d).flatMap((s) => s.nodes)
    const nearCorner = nodes.some((n) => Math.hypot(n.x - 30, n.y - 30) < 4)
    expect(nearCorner).toBe(false)
  })

  it('fills holes, so a ring backs as one solid piece', () => {
    // A ring: an outer square and an inner one wound the other way.
    const ring: InlayResult = { width: 200, height: 200, paths: [{ d: `${rect(40, 40, 160, 160)}M70 70L70 130L130 130L130 70Z`, fill: '#000000' }] }
    const s = sticker(ring, { margin: 6 })
    expect(parsePath(s.backing.d)).toHaveLength(1)
  })

  it('backs each object apart, and joins objects closer than twice the margin', () => {
    const two = (gap: number): InlayResult => ({
      width: 300,
      height: 100,
      paths: [
        { d: rect(20, 20, 80, 80), fill: '#000000' },
        { d: rect(80 + gap, 20, 140 + gap, 80), fill: '#000000' },
      ],
    })
    expect(parsePath(sticker(two(60), { margin: 8 }).backing.d)).toHaveLength(2)
    expect(parsePath(sticker(two(10), { margin: 8 }).backing.d)).toHaveLength(1)
  })

  it('counts a line at its width', () => {
    const line: InlayResult = { width: 200, height: 200, paths: [{ d: 'M50 100L150 100', fill: '#000000', stroke: 20 }] }
    const b = bounds(sticker(line, { margin: 5, roundOff: 0 }).backing.d)
    expect(b.y0).toBeCloseTo(85, 0)
    expect(b.y1).toBeCloseTo(115, 0)
    expect(b.x0).toBeCloseTo(35, 0)
  })

  it('gives a cut line inside the bleed', () => {
    const s = sticker(square, { margin: 10, bleed: 4, cutLine: true })
    const cut = bounds(s.cutLine!)
    const back = bounds(s.backing.d)
    expect(cut.x0 - back.x0).toBeCloseTo(4, 0)
    expect(back.x1 - cut.x1).toBeCloseTo(4, 0)
  })

  it('cuts round the art instead, its offset out, inside a larger backing', () => {
    const s = sticker(square, { shape: 'rectangle', margin: 20, cutLine: true, cutAlong: 'art', cutOffset: 5 })
    const cut = bounds(s.cutLine!)
    expect(cut.x0).toBeCloseTo(45, 0)
    expect(cut.x1).toBeCloseTo(155, 0)
    // The backing stays the rectangle, its margin out.
    expect(bounds(s.backing.d).x0).toBeCloseTo(30, 0)
  })

  it('keeps a cut around the art inside the backing', () => {
    const s = sticker(square, { shape: 'rectangle', margin: 8, cutLine: true, cutAlong: 'art', cutOffset: 30 })
    expect(bounds(s.cutLine!).x0).toBeCloseTo(42, 0)
  })

  it('gives each piece of the art its own cut loop', () => {
    const two: InlayResult = {
      width: 300,
      height: 100,
      paths: [
        { d: rect(20, 20, 80, 80), fill: '#000000' },
        { d: rect(160, 20, 220, 80), fill: '#000000' },
      ],
    }
    const s = sticker(two, { shape: 'rectangle', margin: 10, cutLine: true, cutAlong: 'art', cutOffset: 4 })
    expect(parsePath(s.cutLine!)).toHaveLength(2)
    expect(parsePath(s.backing.d)).toHaveLength(1)
  })

  it('makes a circle around the art', () => {
    const s = sticker(square, { shape: 'circle', margin: 10 })
    const b = bounds(s.backing.d)
    // The square's half-diagonal is 50√2 ≈ 70.7.
    expect((b.x1 - b.x0) / 2).toBeCloseTo(50 * Math.SQRT2 + 10, 0)
    expect((b.x0 + b.x1) / 2).toBeCloseTo(100, 0)
  })

  it('makes an oval with the art’s proportions', () => {
    const tall: InlayResult = { width: 200, height: 300, paths: [{ d: rect(70, 50, 130, 250), fill: '#000000' }] }
    const b = bounds(sticker(tall, { shape: 'oval', margin: 0 }).backing.d)
    // Half-sides 30 and 100, scaled by √2 to hold the corners.
    expect((b.x1 - b.x0) / 2).toBeCloseTo(30 * Math.SQRT2, 0)
    expect((b.y1 - b.y0) / 2).toBeCloseTo(100 * Math.SQRT2, 0)
  })

  it('makes squares and rectangles, sharp or rounded', () => {
    const wide: InlayResult = { width: 300, height: 200, paths: [{ d: rect(50, 75, 250, 125), fill: '#000000' }] }
    const sq = sticker(wide, { shape: 'square', margin: 10 })
    expect(sq.box.width).toBeCloseTo(220, 1)
    expect(sq.box.height).toBeCloseTo(220, 1)
    const re = sticker(wide, { shape: 'rectangle', margin: 10 })
    expect(re.box).toEqual({ x: 40, y: 65, width: 220, height: 70 })
    expect(re.backing.d).not.toContain('C')
    const pill = sticker(wide, { shape: 'rectangle', margin: 10, corners: 1 })
    // Fully round: the short sides are half-circles, so no straight vertical run is left.
    expect(pill.backing.d).toContain('C')
    expect(pill.backing.d).toMatch(/^M75 65L225 65C/)
  })

  it('gives an empty backing for nothing drawn', () => {
    const empty: InlayResult = { width: 100, height: 100, paths: [{ d: rect(0, 0, 100, 100), fill: '#ffffff' }] }
    const s = sticker(empty, { cutLine: true })
    expect(s.backing.d).toBe('')
    expect(s.cutLine).toBe('')
  })

  it('writes an SVG with the backing first and the cut line on top', () => {
    const svg = stickerSvg(square, { margin: 10, cutLine: true, color: '#000000' })
    expect(svg).toMatch(/^<svg [^>]*viewBox="(-?[\d.]+ ){3}[\d.]+">\n<path id="sticker-backing" d="[^"]+" fill="#000000"\/>\n<path d="M50 50/)
    expect(svg).toMatch(/<path id="cut-line" [^>]*fill="none"[^>]*\/>\n<\/svg>\n$/)
    expect(svg).not.toContain('#f3ede1')
  })

  it('keeps a shape written across the drawing that only shows in part of it', () => {
    // Sky above, ground below, as a cut-out trace writes them: the ground is painted on the sky, so the
    // sky's path runs whole under it and spans the drawing, though only its top half shows.
    // Which shapes are art doesn't depend on the backing's shape: a rectangle backing skips the contour's
    // mask and trace, which on a slow CI runner took longer than the test timeout for four 200 px scenes.
    const box = { shape: 'rectangle' as const }
    const scene: InlayResult = { width: 200, height: 200, paths: [{ d: rect(0, 0, 200, 200), fill: '#8ecae6' }, { d: rect(0, 100, 200, 200), fill: '#588157' }] }
    expect(sticker(scene, box).art.map((p) => p.fill)).toEqual(['#8ecae6', '#588157'])
    // The ground raised (an edit): less of the sky shows, and it is still not the background.
    expect(sticker({ ...scene, paths: [scene.paths[0]!, { d: rect(0, 60, 200, 200), fill: '#588157' }] }, box).art).toHaveLength(2)
    // Cut back to a band in the middle: now the sky shows across the drawing round it, and is its background.
    expect(sticker({ ...scene, paths: [scene.paths[0]!, { d: rect(0, 100, 200, 190), fill: '#588157' }] }, box).art).toHaveLength(1)
    // A frame that shows round the art all the way is the background, however much is painted on it.
    expect(sticker({ ...scene, paths: [scene.paths[0]!, { d: rect(20, 20, 180, 180), fill: '#588157' }] }, box).art.map((p) => p.fill)).toEqual(['#588157'])
  })

  it('keeps the sky of a traced scene', () => {
    const w = 40
    const h = 40
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set(y < 18 ? [142, 202, 230, 255] : [88, 129, 87, 255], (y * w + x) * 4)
    const r = trace({ data: rgba, width: w, height: h }, { preset: 'logo' })
    expect(r.paths).toHaveLength(2)
    expect(sticker(r).art).toHaveLength(2)
  })
})
