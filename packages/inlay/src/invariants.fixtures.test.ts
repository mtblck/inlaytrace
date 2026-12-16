/**
 * Invariants on the drawn fixtures: no gaps, nested or tiled (#360, #364), and the checker itself.
 * The checker and the overview are in invariants.testkit.ts.
 */
import { describe, expect, it } from 'vitest'
import { trace, type TraceOptions } from './index'

import { coverage, CUT, expectNested, expectTiled, FILLED, fixtures, lossy, render, SLOW } from './invariants.testkit'

describe('coverage and overlap', () => {
  // Thin lines and junctions, a painted poster, soft gradients, and a broken ring whose arcs crossed (see OVERLAP).
  const SPREAD = ['broken', 'junctions-hair', 'painted', 'gradients-soft']
  describe.each(SLOW ? fixtures : fixtures.filter((f) => SPREAD.includes(f.name)))('$name', ({ svg }) => {
    // 320 px, half what `npm run score` traces at, and Tiled through the JPEG only (the clean image has no lossy-only
    // steps to tell the two apart), keep 20 fixtures × 13 traces within CI's time.
    const clean = render(svg, 320)
    const inputs = { clean, jpeg: lossy(clean) }
    it.each(Object.keys(inputs) as (keyof typeof inputs)[])('%s: no gaps in any preset; cut out, nested or tiled', (kind) => {
      const img = inputs[kind]
      for (const preset of FILLED) {
        const c = coverage(trace(img, { preset }))
        expect({ preset, gap: c.gap, at: c.gapAt }).toEqual({ preset, gap: 0, at: [] })
        if (preset === 'pixel') expect(c.overlap).toBe(0)
        if (CUT.includes(preset)) expectNested(c)
      }
      if (kind === 'jpeg')
        for (const preset of CUT) {
          const c = coverage(trace(img, { preset, shapes: 'tiled' }))
          expect({ preset, gap: c.gap, at: c.gapAt }).toEqual({ preset, gap: 0, at: [] })
          expectTiled(c)
        }
    })
  })

  // #364: lines under a pixel wide are shapes of their own width (ridges.ts), level, slanted, curved, crossing, on two
  // colors and beside an edge. Each still lies whole on the shape it is drawn on, or in a hole of its own outline.
  it('hairlines: covered, nested or tiled', () => {
    const lines = [0.5, 0.75, 1].map((sw, k) => `<path d="M20 ${30 + k * 22}H180M${230 + k * 30} 20L${250 + k * 30} 150M40 ${200 + k * 30}Q160 ${150 + k * 30} 290 ${215 + k * 30}" stroke="#1b1b28" stroke-width="${sw}" fill="none"/>`)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><rect width="320" height="320" fill="#f4ecd8"/><rect x="60" y="100" width="130" height="80" fill="#3f8f5a"/><path d="M70 110L180 170M70 170L180 110M125 104V176" stroke="#cfe6a8" stroke-width="0.6" fill="none"/>${lines.join('')}</svg>`
    const clean = render(svg, 320)
    let found = 0
    for (const img of [clean, lossy(clean)])
      for (const preset of CUT) {
        const nested = trace(img, { preset })
        found += nested.paths.length
        const c = coverage(nested)
        expect({ preset, gap: c.gap, at: c.gapAt }).toEqual({ preset, gap: 0, at: [] })
        expectNested(c)
        const t = coverage(trace(img, { preset, shapes: 'tiled' }))
        expect({ preset, gap: t.gap, at: t.gapAt }).toEqual({ preset, gap: 0, at: [] })
        expectTiled(t)
      }
    // The lines are there to be checked: paper, the block, and most of the twelve lines, in each of six traces.
    expect(found).toBeGreaterThan(6 * 8)
  })

  // A thin line's color merged away stays merged: the line pass must not draw it again over the pixels you merged,
  // in that color or in one it measures anew. Merges that empty the trace of the line's colors, as on main.
  it.each([
    ['#e0201c', 0.5],
    ['#e0201c', 0.8],
    ['#20a040', 0.5],
    ['#20a040', 0.6],
  ] as const)('hairline %s %d px: merged into the paper, gone', (color, width) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#f4ecd8"/><rect x="70" y="70" width="40" height="40" fill="#2b4c9a"/><path d="M5 10L60 30M10 50Q30 30 55 60" stroke="${color}" stroke-width="${width}" fill="none"/></svg>`
    const img = render(svg, 120)
    const fills = (o: TraceOptions = {}) => [...new Set(trace(img, { preset: 'logo', ...o }).paths.map((p) => p.fill))]
    const extra = fills().filter((f) => f !== '#f4ecd8' && f !== '#2b4c9a')
    expect(extra.length).toBeGreaterThan(0)
    expect(fills({ merge: Object.fromEntries(extra.map((f) => [f, '#f4ecd8'])) }).sort()).toEqual(['#2b4c9a', '#f4ecd8'])
  })

  // The checker itself: a gap, an overlap and a partial overlap are each seen, and a shape on another counts as nested.
  it('sees gaps and overlaps', () => {
    const at = (d: string[]) => coverage({ width: 10, height: 10, paths: d.map((d) => ({ d, fill: '#000000' })) })
    expect(at(['M0 0L10 0L10 10L0 10Z'])).toMatchObject({ gap: 0, overlap: 0, partial: 0 })
    expect(at(['M0 0L10 0L10 10L0 10Z', 'M2 2L4 2L4 4L2 4Z'])).toMatchObject({ gap: 0, overlap: 4, partial: 0 })
    expect(at(['M0 0L5 0L5 10L0 10Z', 'M6 0L10 0L10 10L6 10Z'])).toMatchObject({ gap: 10, overlap: 0 })
    expect(at(['M0 0L6 0L6 10L0 10Z', 'M5 0L10 0L10 10L5 10Z'])).toMatchObject({ gap: 0, overlap: 10, partial: 10 })
    // A cubic's bulge counts: this one closes 6h = 40.02 px² over its chord (h = 6.67, its handles' height).
    expect(Math.abs(at(['M0 5C0 -1.67 10 -1.67 10 5Z']).gap - (100 - 40.02))).toBeLessThan(1)
  })
})
