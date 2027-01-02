import { describe, expect, it } from 'vitest'
import { buildCutDxf, buildCutSvg, cutLines, CUT_RED, SCORE_BLUE } from './cutFile'
import type { Drawable } from './vectorExport'

const rect = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${y0}L${x1} ${y0}L${x1} ${y1}L${x0} ${y1}Z`
/** Two tiles side by side on a page-wide background: they share the edge x = 50. */
const tiles: Drawable = {
  width: 100,
  height: 60,
  background: null,
  paths: [
    { d: rect(0, 0, 100, 60), fill: '#ffffff' },
    { d: rect(20, 10, 50, 50), fill: '#ff8800' },
    // The same edge, run the other way, as the tracer writes a neighbor.
    { d: 'M50 50L50 10L80 10L80 50Z', fill: '#0088ff' },
  ],
}
const edgeCount = (subs: { nodes: unknown[]; closed: boolean }[]) => subs.reduce((n, s) => n + s.nodes.length - (s.closed ? 0 : 1), 0)

describe('the laser cut file', () => {
  it('writes an edge two shapes share once, and leaves the page frame out', () => {
    const { cut, score } = cutLines(tiles)
    // 4 + 4 edges less the shared one; the background's four lie on the frame.
    expect(edgeCount(cut)).toBe(7)
    expect(score).toEqual([])
    const xs = cut.flatMap((s) => s.nodes.map((n) => n.x))
    expect(Math.min(...xs)).toBe(20)
    expect(Math.max(...xs)).toBe(80)
  })

  it('scores a line for each dash, however short', () => {
    const dashes: Drawable = { width: 24, height: 24, background: null, paths: [{ d: 'M2 4L22 4L22 20', fill: '#000000', stroke: 1, line: { dash: [1.5, 2] } }] }
    expect(cutLines(dashes).score).toHaveLength(11)
    // A point has no line to follow.
    expect(cutLines({ ...dashes, paths: [{ d: 'M10 10L10 10', fill: '#000000', stroke: 1 }] }).score).toEqual([])
  })

  it('keeps the frame when asked', () => {
    expect(edgeCount(cutLines(tiles, { frame: true }).cut)).toBe(11)
  })

  it('counts a curved edge run either way as one', () => {
    const lens: Drawable = {
      width: 100,
      height: 100,
      background: null,
      paths: [
        { d: 'M20 50C20 20 80 20 80 50L20 50Z', fill: '#111111' },
        { d: 'M80 50C80 20 20 20 20 50L20 80L80 80Z', fill: '#eeeeee' },
      ],
    }
    // The arc and the chord of the first; the second adds three sides and shares the arc.
    expect(edgeCount(cutLines(lens).cut)).toBe(5)
  })

  it('joins edges end to end into loops', () => {
    const one: Drawable = { width: 100, height: 60, background: null, paths: [{ d: rect(20, 10, 50, 50), fill: '#ff8800' }] }
    const { cut } = cutLines(one)
    expect(cut).toHaveLength(1)
    expect(cut[0].closed).toBe(true)
    expect(cut[0].nodes).toHaveLength(4)
  })

  it('makes strokes score lines, less the stretches a cut already follows', () => {
    const lined: Drawable = {
      ...tiles,
      paths: [
        ...tiles.paths,
        // Down the shared edge and on past the tiles; and one across open ground.
        { d: 'M50.2 10L50.2 58', fill: '#000000', stroke: 1 },
        { d: 'M5 55L95 55', fill: '#000000', stroke: 1 },
      ],
    }
    const { cut, score } = cutLines(lined)
    expect(edgeCount(cut)).toBe(7)
    expect(score).toHaveLength(2)
    const down = score.find((s) => s.nodes[0].x === s.nodes[1].x)!
    const ys = down.nodes.map((n) => n.y).sort((a, b) => a - b)
    expect(ys[0]).toBeGreaterThan(49)
    expect(ys[0]).toBeLessThan(51.5)
    expect(ys[1]).toBe(58)
    const across = score.find((s) => s !== down)!
    expect(across.nodes.map((n) => n.x).sort((a, b) => a - b)).toEqual([5, 95])
  })

  it('drops a curved stroke that lies on a cut, and keeps one whole that only starts on it', () => {
    const arch = 'M10 30C30 5 50 5 70 30'
    const curved = (stroke: string): Drawable => ({ width: 100, height: 60, background: null, paths: [{ d: `${arch}L70 50L10 50Z`, fill: '#ff8800' }, { d: stroke, fill: '#000000', stroke: 1 }] })
    expect(cutLines(curved(arch)).score).toEqual([])
    // Leaves the arch after its first few pixels: far less than most of it is covered.
    const { score } = cutLines(curved('M10 30C30 5 50 25 70 45'))
    expect(score).toHaveLength(1)
    expect(score[0].nodes.map((n) => [n.x, n.y])).toEqual([[10, 30], [70, 45]])
    expect(score[0].nodes[0].out).toEqual({ x: 30, y: 5 })
  })

  it('cuts a sticker along its edge and scores the art on it', () => {
    const sticker: Drawable = { ...tiles, paths: tiles.paths.slice(1), sticker: { backing: rect(-5, -5, 105, 65), fill: '#ffffff', cut: rect(-4, -4, 104, 64), box: { x: -5, y: -5, width: 110, height: 70 } } }
    const { cut, score } = cutLines(sticker)
    expect(cut).toHaveLength(1)
    expect(cut[0].nodes[0]).toMatchObject({ x: -4, y: -4 })
    expect(edgeCount(score)).toBe(7)
    expect(buildCutSvg(sticker, { width: 110, height: 70, unit: 'mm' })).toContain('viewBox="-5 -5 110 70"')
  })

  it('writes an SVG of hairlines with no fills, at the export size', () => {
    const svg = buildCutSvg({ ...tiles, paths: [...tiles.paths, { d: 'M5 55L95 55', fill: '#000000', stroke: 1 }] }, { width: 200, height: 120, unit: 'mm' })
    expect(svg).toContain('width="200mm" height="120mm" viewBox="0 0 100 60"')
    expect(svg).toContain(`<g id="Cut" fill="none" stroke="${CUT_RED}"`)
    expect(svg).toContain(`<g id="Score" fill="none" stroke="${SCORE_BLUE}"`)
    expect(svg).not.toMatch(/fill="#/)
    // 0.001 in is 0.0254 mm; 2 mm to a drawing unit here.
    expect(Number(/stroke-width="([^"]+)"/.exec(svg)![1])).toBeCloseTo(0.0127, 4)
  })

  it('writes a DXF with CUT and SCORE layers, red and blue', () => {
    const dxf = buildCutDxf({ ...tiles, paths: [...tiles.paths, { d: 'M5 55L95 55', fill: '#000000', stroke: 1 }] }, { width: 200, height: 120, unit: 'mm' })
    expect(dxf).toContain('LAYER\n2\nSCORE\n70\n0\n62\n5\n')
    expect(dxf).toContain('LAYER\n2\nCUT\n70\n0\n62\n1\n')
    expect(dxf).not.toContain('INK_')
    expect(dxf.match(/\nPOLYLINE\n/g)!.length).toBe(cutLines(tiles).cut.length + 1)
  })
})

describe('the laser cut file with a kerf', () => {
  it('cuts each piece whole, grown by half the kerf, so a shared edge is cut once per piece', () => {
    const { cut } = cutLines(tiles, { kerf: 0.4 })
    // The background's rectangle is the page's frame, left out as without a kerf.
    expect(cut).toHaveLength(2)
    expect(cut.every((s) => s.closed)).toBe(true)
    const orange = cut[0].nodes.map((n) => n.x)
    expect(Math.min(...orange)).toBeCloseTo(19.8)
    expect(Math.max(...orange)).toBeCloseTo(50.2)
    const blue = cut[1].nodes.map((n) => n.x)
    expect(Math.min(...blue)).toBeCloseTo(49.8)
    // A band from side to side touches the frame but isn't it.
    const band: Drawable = { ...tiles, paths: [{ d: rect(0, 20, 100, 40), fill: '#ff0000' }, { d: 'M0 0L100 0L0 60Z', fill: '#00ff00' }] }
    expect(cutLines(band, { kerf: 0.4 }).cut).toHaveLength(2)
    const framed = cutLines(tiles, { kerf: 0.4, frame: true }).cut
    expect(framed).toHaveLength(3)
    expect(Math.min(...framed[0].nodes.map((n) => n.x))).toBeCloseTo(-0.2)
  })

  it('grows a sticker’s cut and still scores the art', () => {
    const sticker = { backing: rect(-5, -5, 105, 65), fill: '#ffffff', cut: rect(-5, -5, 105, 65), box: { x: -5, y: -5, width: 110, height: 70 } }
    const { cut, score } = cutLines({ ...tiles, sticker }, { kerf: 1 })
    expect(Math.min(...cut[0].nodes.map((n) => n.x))).toBeCloseTo(-5.5)
    expect(score.length).toBeGreaterThan(0)
  })
})
