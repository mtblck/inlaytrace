/** The Stencil card's bridges, on the real paper.js core build loaded under jsdom (as lib/boolean.test.ts). */
import { beforeAll, describe, expect, it } from 'vitest'
import type PaperNS from 'paper/dist/paper-core'
import { cutFills, stencilOf } from './stencil'
import { flatten, winding } from '../lib/polyline'
import type { Drawable } from '../lib/vectorExport'

let paper: typeof PaperNS
beforeAll(async () => {
  const inert: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'canvas' ? undefined : inert),
    apply: () => inert,
  })
  HTMLCanvasElement.prototype.getContext = (() => inert) as unknown as HTMLCanvasElement['getContext']
  const m = await import('paper/dist/paper-core')
  paper = ((m as unknown as { default?: typeof PaperNS }).default ?? m) as typeof PaperNS
})

const square = (x0: number, y0: number, x1: number, y1: number, ccw = false) => (ccw ? `M${x0} ${y0}L${x0} ${y1}L${x1} ${y1}L${x1} ${y0}Z` : `M${x0} ${y0}L${x1} ${y0}L${x1} ${y1}L${x0} ${y1}Z`)
/** A square "O": a ring 10 wide round a 40 × 40 hole, on white. */
const letterO = (hole: number): Drawable => ({
  width: 100,
  height: 100,
  background: null,
  paths: [
    { d: square(0, 0, 100, 100), fill: '#ffffff' },
    { d: `${square(20, 20, 40 + hole, 40 + hole)}${square(30, 30, 30 + hole, 30 + hole, true)}`, fill: '#111111' },
  ],
})
const filled = (subs: ReturnType<typeof stencilOf>['cut'], x: number, y: number) => winding(subs.map((s) => flatten(s)), { x, y }) !== 0

describe('the stencil', () => {
  it('cuts the dark parts, or the light ones', () => {
    expect([...cutFills(letterO(40), 'dark')]).toEqual(['#111111'])
    expect([...cutFills(letterO(40), 'light')]).toEqual(['#ffffff'])
  })

  it('bridges a big island twice, so the O’s middle stays and the ring is cut in two', () => {
    const st = stencilOf(paper, letterO(40), { cut: 'dark', bridge: 3, margin: 10 })
    expect(st.islands).toBe(1)
    expect(st.bridges).toBe(2)
    // No hole is left in what is cut: every ring is an outside one.
    expect(st.cut.length).toBe(2)
    expect(filled(st.cut, 50, 50)).toBe(false)
    expect(st.sheet).toEqual({ x: -10, y: -10, width: 120, height: 120 })
  })

  it('bridges a small island once, across the ring’s nearest side', () => {
    const st = stencilOf(paper, letterO(4), { cut: 'dark', bridge: 2, margin: 5 })
    expect(st.bridges).toBe(1)
    expect(st.cut.length).toBe(1)
  })

  it('leaves a shape with no island alone', () => {
    const d: Drawable = { width: 50, height: 50, background: null, paths: [{ d: square(10, 10, 40, 40), fill: '#000000' }] }
    const st = stencilOf(paper, d, { cut: 'dark', bridge: 2, margin: 5 })
    expect(st.islands).toBe(0)
    expect(st.bridges).toBe(0)
    expect(filled(st.cut, 25, 25)).toBe(true)
  })
})

describe('the stencil file', () => {
  it('is red hairlines: the sheet’s edge and the bridged cut, at the export size plus the margin', async () => {
    const { stencilSvg } = await import('./stencil')
    const st = stencilOf(paper, letterO(40), { cut: 'dark', bridge: 3, margin: 10 })
    const svg = stencilSvg(st, 100, { width: 100, height: 100, unit: 'mm' })
    expect(svg).toContain('width="120mm"')
    expect(svg).toContain('viewBox="-10 -10 120 120"')
    expect(svg.match(/<path /g)).toHaveLength(3)
    expect(svg).toContain('stroke="#ff0000"')
  })
})

describe('the stencil of stacked shapes', () => {
  it('cuts only what shows of the dark shapes: a light one painted over a dark one is an island', () => {
    const d: Drawable = {
      width: 100,
      height: 100,
      background: null,
      paths: [
        { d: square(10, 10, 90, 90), fill: '#000000' },
        { d: square(40, 40, 60, 60), fill: '#ffffff' },
      ],
    }
    const st = stencilOf(paper, d, { cut: 'dark', bridge: 2, margin: 5 })
    expect(st.islands).toBe(1)
    expect(filled(st.cut, 50, 50)).toBe(false)
    expect(filled(st.cut, 20, 20)).toBe(true)
  })
})

describe('the stencil of tiled shapes', () => {
  it('takes the cut colors’ shapes as they are, two dark colors joined', () => {
    const d: Drawable = {
      width: 100,
      height: 100,
      background: null,
      paths: [
        { d: `${square(0, 0, 100, 100)}${square(20, 20, 80, 80, true)}`, fill: '#ffffff' },
        { d: `${square(20, 20, 50, 80)}${square(30, 40, 40, 60, true)}`, fill: '#000000' },
        { d: square(50, 20, 80, 80, true), fill: '#222222' },
        { d: square(30, 40, 40, 60), fill: '#ffffff' },
      ],
    }
    const st = stencilOf(paper, d, { cut: 'dark', bridge: 2, margin: 5, tiled: true })
    expect(st.islands).toBe(1)
    expect(filled(st.cut, 65, 50)).toBe(true)
    expect(filled(st.cut, 35, 50)).toBe(false)
  })
})

describe('a stencil with nothing to cut', () => {
  it('says why: no light part in one ink, or no shapes at all', async () => {
    const { nothingToCut } = await import('./stencil')
    const ink: Drawable = { width: 50, height: 50, background: null, paths: [{ d: square(10, 10, 40, 40), fill: '#000000' }] }
    const light = stencilOf(paper, ink, { cut: 'light', bridge: 2, margin: 5 })
    expect(light.cut).toEqual([])
    expect(nothingToCut(light, 'light')).toContain('Dark parts')
    const lines = stencilOf(paper, { ...ink, paths: [{ d: 'M0 0L50 50', fill: '#000000', stroke: 2 }] }, { cut: 'dark', bridge: 2, margin: 5 })
    expect(lines.noShapes).toBe(true)
    expect(nothingToCut(lines, 'dark')).toContain('all lines')
  })

  it('keeps the margin at least a bridge wide', () => {
    expect(stencilOf(paper, letterO(40), { cut: 'dark', bridge: 3, margin: 0 }).sheet.x).toBe(-3)
  })
})
