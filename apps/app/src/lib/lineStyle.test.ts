import { describe, expect, it } from 'vitest'
import { centerline, coveredBox, dashed, lineArea, lineRings, MAX_DASHES } from './dashes'
import { buildSvg, visiblePaths, type Doc } from './doc'
import { buildDxf } from './dxf'
import { checkDash, checkLine, lineAttrs, patchLine } from './lineStyle'
import { parsePath, serializePath } from './pathdata'
import { checkEdits } from './sessionCheck'
import { stylePath } from './shapeStyle'
import { strFromU8, unzlibSync } from 'fflate'
import { subsBounds } from './transform'
import { buildEps, buildPdf } from './vectorExport'

const none = { recolor: {}, removed: [] }
const cut = (d: string, dash: number[], width = 1) => serializePath(dashed(parsePath(d), { dash }, width)!)

describe('a line’s style', () => {
  it('keeps what it knows and drops the rest', () => {
    expect(checkLine({ cap: 'butt', join: 'bevel', dash: [3, 1] })).toEqual({ cap: 'butt', join: 'bevel', dash: [3, 1] })
    expect(checkLine({ cap: 'round', join: '"/><script>', dash: 'x' })).toBeUndefined()
    expect(checkLine(null)).toBeUndefined()
  })
  it('reads a dash list as SVG does', () => {
    expect(checkDash([5])).toEqual([5, 5])
    expect(checkDash([0, 2])).toEqual([0, 2])
    // An odd list is doubled, and comes back the same when checked again.
    const nine = checkDash([1, 2, 3, 4, 5, 6, 7, 8, 9])!
    expect(nine).toHaveLength(18)
    expect(checkDash(nine)).toEqual(nine)
    // Typed in px on a wide or a thin line: kept close enough to come back as typed.
    expect(checkDash([15 / 30, 0.1 / 300])!.map((v, i) => v * [30, 300][i])).toEqual([15, expect.closeTo(0.1, 3)])
    expect(checkDash([1, 50_000])).toEqual([1, 10_000])
    // No gaps, nothing at all, a negative: unbroken.
    for (const bad of [[4, 0], [0, 0], [3, -1], [NaN, 1], [], new Array(17).fill(1)]) expect(checkDash(bad)).toBeNull()
  })
  it('changes one thing at a time, and keeps dots in sight when their ends go flat', () => {
    expect(patchLine({ cap: 'butt' }, { dash: [3, 3] })).toEqual({ cap: 'butt', dash: [3, 3] })
    expect(patchLine({ cap: 'butt', dash: [3, 3] }, { dash: null, cap: 'round' })).toBeUndefined()
    expect(patchLine({ dash: [0, 2] }, { cap: 'butt' })).toEqual({ cap: 'butt', dash: [1, 1] })
    expect(patchLine({ cap: 'butt' }, { dash: [0, 2] })).toEqual({ dash: [0, 2] })
    expect(patchLine({ cap: 'square' }, { dash: [0, 2] })).toEqual({ cap: 'square', dash: [0, 2] })
    // Flat dots from a file stay as they came while something else changes.
    expect(patchLine({ cap: 'butt', dash: [0, 2] }, { join: 'bevel' })).toEqual({ cap: 'butt', join: 'bevel', dash: [0, 2] })
    expect(patchLine({ dash: [0, 2] }, { cap: 'square' })).toEqual({ cap: 'square', dash: [0, 2] })
  })
  it('writes attributes, the dashes in px', () => {
    expect(lineAttrs(undefined, 4)).toBe(' stroke-linecap="round" stroke-linejoin="round"')
    expect(lineAttrs({ cap: 'butt', join: 'miter', dash: [3, 0.5] }, 4)).toBe(' stroke-linecap="butt" stroke-linejoin="miter" stroke-dasharray="12 2"')
  })
  it('goes with a shape’s stroke: changed on a line only, and gone with it', () => {
    const p = { id: 'a', d: 'M0 0L9 0', fill: '#000000' }
    expect(stylePath(p, { line: { cap: 'butt' } }, none)).toEqual(p)
    const styled = stylePath({ ...p, stroke: 2 }, { line: { cap: 'butt' } }, none)
    expect(styled.line).toEqual({ cap: 'butt' })
    expect(stylePath(styled, { stroke: 5 }, none).line).toEqual({ cap: 'butt' })
    expect(stylePath(styled, { stroke: null }, none)).toEqual(p)
  })
  it('comes back with a saved session, checked', () => {
    const paths = [{ id: 'a', d: 'M0 0L9 0', fill: '#000000', stroke: 2, line: { cap: 'square', join: 'nope', dash: [2, 1] } }]
    expect(checkEdits({ inks: none, doc: { width: 10, height: 10, paths } }).doc!.paths[0].line).toEqual({ cap: 'square', dash: [2, 1] })
  })
})

describe('dashes as lines of their own', () => {
  it('cuts a line into them, the last one short', () => {
    expect(cut('M0 0L10 0', [3, 1])).toBe('M0 0L3 0M4 0L7 0M8 0L10 0')
  })
  it('goes on around a corner, and measures in widths', () => {
    expect(cut('M0 0L10 0L10 10', [3, 1], 4)).toBe('M0 0L10 0L10 2M10 6L10 10')
  })
  it('goes around a closed line, its last side too', () => {
    expect(cut('M0 0L4 0L4 4L0 4Z', [6, 3])).toBe('M0 0L4 0L4 2M3 4L0 4L0 1')
  })
  it('runs a closed line’s last dash on into its first', () => {
    expect(cut('M0 0L4 0L4 4L0 4Z', [3, 2])).toBe('M0 1L0 0L3 0M4 1L4 4M2 4L0 4L0 3')
    // One dash all the way around leaves it closed, with its first corner.
    expect(cut('M0 0L4 0L4 4L0 4Z', [99, 99])).toBe('M0 0L4 0L4 4L0 4Z')
  })
  it('spaces them evenly along a curve', () => {
    const parts = dashed(parsePath('M0 0C0 55.2 44.8 100 100 100'), { dash: [10, 10] }, 1)!
    // A quarter circle of radius 100: 157 long, so 8 dashes.
    expect(parts).toHaveLength(8)
    for (const s of parts.slice(0, 7)) expect(Math.hypot(s.nodes[1].x - s.nodes[0].x, s.nodes[1].y - s.nodes[0].y)).toBeCloseTo(10, 0)
  })
  it('gives up on more than can be told apart', () => {
    expect(dashed(parsePath('M0 0L9000 0'), { dash: [1, 1] }, 1)).toBeNull()
    expect(dashed(parsePath(`M0 0L${2 * MAX_DASHES - 2} 0`), { dash: [1, 1] }, 1)).not.toBeNull()
  })
  it('draws dots as round ends, or square ones along the line', () => {
    const dots = lineRings(parsePath('M0 0L9 0'), 2, { dash: [0, 2] })!
    expect(dots).toHaveLength(3)
    const square = lineRings(parsePath('M0 0L30 30'), 2, { cap: 'square', dash: [0, 30] })!
    // A 2 px square turned 45°, its corners above, below and beside the start.
    expect(square[0].nodes.some((n) => Math.abs(n.x) < 0.02 && Math.abs(n.y + Math.SQRT2) < 0.02)).toBe(true)
  })
  it('leaves a dotted line whole for a cutter, which draws no dots', () => {
    const subs = parsePath('M0 0L9 0')
    expect(centerline(subs, { dash: [0, 2] }, 1)).toBe(subs)
    expect(centerline(subs, { dash: [2, 2] }, 1)).toHaveLength(3)
  })
})

describe('the room a line takes', () => {
  const tip = { d: 'M50 150L100 50L150 150', stroke: 20 }
  it('reaches as far as its corners and ends do', () => {
    expect(coveredBox(tip, subsBounds)!.y).toBe(40)
    expect(coveredBox({ ...tip, line: { join: 'miter' } }, subsBounds)!.y).toBeCloseTo(50 - 10 * Math.hypot(1, 2), 1)
    expect(coveredBox({ d: 'M0 0L10 10', stroke: 2, line: { cap: 'square' } }, subsBounds)!.x).toBeCloseTo(-Math.SQRT2, 2)
  })
  it('is given as an area only for a line that isn’t round and whole', () => {
    expect(lineArea(tip)).toBeNull()
    expect(subsBounds(parsePath(lineArea({ ...tip, line: { join: 'miter' } })!))!.y).toBeCloseTo(50 - 10 * Math.hypot(1, 2), 1)
  })
})

describe('a styled line, exported', () => {
  const doc: Doc = { width: 20, height: 20, paths: [{ id: 'a', d: 'M0 10L20 10', fill: '#000000', stroke: 2, line: { cap: 'butt', join: 'miter', dash: [2, 1] } }, { id: 'b', d: 'M0 5L20 5', fill: '#000000', stroke: 2 }] }
  const drawing = { width: 20, height: 20, background: null, paths: visiblePaths(doc, none) }
  const size = { width: 20, height: 20, unit: 'pt' as const }
  it('in SVG', () => {
    expect(buildSvg(doc)).toContain('stroke-linecap="butt" stroke-linejoin="miter" stroke-dasharray="4 2"')
  })
  it('in EPS, the next line round again', () => {
    const eps = buildEps(drawing, size)
    expect(eps).toMatch(/gsave\n.*setlinewidth 1 setlinecap 1 setlinejoin\n0 setlinecap 0 setlinejoin 4 setmiterlimit \[4 2\] 0 setdash\n[^]*?stroke\ngrestore\n.*setlinewidth 1 setlinecap 1 setlinejoin\n0 15 moveto/)
  })
  it('in PDF, as in EPS', () => {
    const pdf = buildPdf(drawing, { ...size, width: 40, height: 40 })
    const text = strFromU8(pdf, true)
    const content = strFromU8(unzlibSync(pdf.slice(text.indexOf('stream\n') + 7, text.indexOf('\nendstream'))))
    expect(content).toMatch(/q\n.*4 w 1 J 1 j\n0 J 0 j 4 M \[8 4\] 0 d\n[^]*?S\nQ\n.*4 w 1 J 1 j\n0 30 m/)
  })
  it('in DXF, a polyline for each dash', () => {
    expect(buildDxf(drawing, size).match(/\nPOLYLINE\n/g)).toHaveLength(5)
  })
})
