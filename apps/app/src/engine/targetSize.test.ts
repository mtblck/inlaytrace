import { describe, expect, it } from 'vitest'
import { moves, render, searchSize } from './targetSize'
import { settingsFor } from './presets'

describe('drawing back', () => {
  it('fills with the nonzero rule at pixel centers, holes included', () => {
    const img = render('<svg><path d="M1 1L9 1L9 9L1 9ZM3 3L3 7L7 7L7 3Z" fill="#ff0000"/></svg>', 10, 10)
    const at = (x: number, y: number) => Array.from(img.slice((y * 10 + x) * 3, (y * 10 + x) * 3 + 3))
    expect(at(1, 1)).toEqual([255, 0, 0])
    expect(at(5, 5)).toEqual([255, 255, 255]) // the hole winds the other way
    expect(at(0, 0)).toEqual([255, 255, 255])
    expect(at(8, 8)).toEqual([255, 0, 0])
    expect(at(9, 9)).toEqual([255, 255, 255])
  })
  it('draws a centerline stroke as a band its width', () => {
    const img = render('<svg><path d="M0 5L10 5" fill="none" stroke="#000000" stroke-width="2"/></svg>', 10, 10)
    expect(img[(4 * 10 + 5) * 3]).toBe(0)
    expect(img[(2 * 10 + 5) * 3]).toBe(255)
  })
})

describe('target size', () => {
  // A noisy two-tone picture: plenty of specks for the search to trade away.
  const w = 96
  const h = 96
  const px = new Uint8Array(w * h * 4)
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = Math.hypot(x - 48, y - 48) < 30 + 4 * Math.sin(x / 3)
      const flip = rand() < 0.04
      const v = inside !== flip ? 40 : 230
      px.set([v, v, v + 10, 255], (y * w + x) * 4)
    }
  const measure = (svg: string) => svg.length
  // No speck filter and tight curves: a large file with room to shrink.
  const noisy = { ...settingsFor('logo'), speckle: 0, smoothing: 0 }

  it('finds smaller settings that fit, starting from the current ones', async () => {
    const start = (await searchSize(px, w, h, noisy, Infinity, measure)).start
    const r = await searchSize(px, w, h, noisy, Math.round(start.bytes * 0.6), measure)
    expect(r.fits).toBe(true)
    expect(r.best.bytes).toBeLessThanOrEqual(start.bytes * 0.6)
    expect(r.start).toEqual(start)
    expect(r.tried).toBeGreaterThan(1)
  })

  it('says when nothing fits, and offers the smallest it found', async () => {
    const r = await searchSize(px, w, h, noisy, 10, measure)
    expect(r.fits).toBe(false)
    expect(r.best.bytes).toBeLessThan(r.start.bytes)
  })

  it('stops at once when the file already fits', async () => {
    const r = await searchSize(px, w, h, noisy, 1e9, measure)
    expect(r.tried).toBe(1)
    expect(r.best).toEqual(r.start)
  })
})

describe('a clean trace, where no single move saves', () => {
  // Five flat bands: nothing for smoother curves or a bigger speck filter to take.
  const w = 100
  const h = 40
  const bands = [[20, 30, 60], [200, 40, 40], [240, 200, 60], [40, 140, 90], [245, 245, 240]]
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([...bands[Math.floor(x / 20)], 255], (y * w + x) * 4)
  // Only fewer colors are left to try, and the first one fewer makes the file a little bigger.
  const stuck = { ...settingsFor('logo'), smoothing: 3, speckle: 32 }
  const fillsOf = (svg: string) => new Set(svg.match(/fill="#[0-9a-f]{6}"/g) ?? []).size
  const measure = (svg: string) => ({ 5: 1000, 4: 1010 })[fillsOf(svg)] ?? 500

  it('counts fewer colors from what the trace drew, not the look’s cap', () => {
    expect(moves(stuck, false, 5).map((m) => m.colors)).toEqual([4])
    expect(moves(stuck, false).map((m) => m.colors)).toEqual([7])
    // Never more than the setting, and never under two.
    expect(moves({ ...stuck, colors: 3 }, false, 5).map((m) => m.colors)).toEqual([2])
    expect(moves(stuck, false, 1).map((m) => m.colors)).toEqual([])
  })

  it('goes on from the smallest move, and gets there', async () => {
    const r = await searchSize(px, w, h, stuck, 600, measure)
    expect(r.start.fills).toBe(5)
    expect(r.start.bytes).toBe(1000)
    expect(r.fits).toBe(true)
    expect(r.best.bytes).toBe(500)
    expect(r.best.settings.colors).toBe(3)
  })
})

describe('moves with your own colors', () => {
  it('never tries fewer colors: the list is fixed, and the count is ignored', () => {
    const own = { ...settingsFor('logo'), ownColors: ['#000000', '#ffffff', '#ff0000'], useOwnColors: true }
    for (const big of [false, true]) {
      const tried = moves(own, big)
      expect(tried.length).toBeGreaterThan(0)
      for (const m of tried) expect(m.colors).toBe(own.colors)
    }
    // The control: without them, one move drops a colour.
    expect(moves(settingsFor('logo'), false).some((m) => m.colors < settingsFor('logo').colors)).toBe(true)
  })
})

describe('low-poly moves', () => {
  it('trades triangles, never smoothing or specks', () => {
    const s = { ...settingsFor('lowpoly'), triangles: 2000 }
    const out = moves(s, true)
    expect(out.some((m) => m.triangles === 1000)).toBe(true)
    expect(out.every((m) => m.smoothing === s.smoothing && m.speckle === s.speckle)).toBe(true)
    expect(moves({ ...s, triangles: 200 }, true).some((m) => m.triangles !== 200)).toBe(false)
  })
})
