import { describe, expect, it } from 'vitest'
import { clearCaches, sticker, trace, traceAsync, traceInlay, type InlayResult } from './index'
import { hexToRgb, normalizeHex } from './palette'

/** 8 × 8: a blue square on white. */
function tiny() {
  const width = 8
  const height = 8
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const x = i % width
    const y = (i / width) | 0
    const dark = x >= 2 && x < 6 && y >= 2 && y < 6
    data.set(dark ? [20, 20, 200, 255] : [255, 255, 255, 255], i * 4)
  }
  return { data, width, height }
}

describe('colors are checked (#374)', () => {
  it('reads #rgb as #rrggbb, in any case', () => {
    expect(hexToRgb('#fff')).toEqual([255, 255, 255])
    expect(hexToRgb('#A0b')).toEqual([170, 0, 187])
    expect(hexToRgb('#1E3cC8')).toEqual([30, 60, 200])
    expect(normalizeHex('#FfF')).toBe('#ffffff')
  })
  it.each(['red', 'rgb(1,2,3)', '#ffff', '#12345g', 'fff', '', '#'])('refuses %j with a message that says what to use', (bad) => {
    expect(() => hexToRgb(bad)).toThrow(/Not a color: .*#rrggbb/)
  })
  it('traces with a short-hand or upper-case palette as it does with the long one', () => {
    const long = trace(tiny(), { palette: ['#ffffff', '#1414c8'] })
    expect(trace(tiny(), { palette: ['#FFF', '#1414c8'] })).toEqual(trace(tiny(), { palette: ['#ffffff', '#1414c8'] }))
    expect(trace(tiny(), { palette: ['#FFFFFF', '#1414C8'] })).toEqual(long)
  })
  it('refuses a palette or merge color that is not hex, before tracing', async () => {
    expect(() => trace(tiny(), { palette: ['#ffffff', 'red'] })).toThrow(/Not a color: "red"/)
    expect(() => trace(tiny(), { palette: ['#ffffff', '#1414c8'], merge: { '#ffffff': 'blue' } })).toThrow(/Not a color: "blue"/)
    expect(() => traceInlay(tiny(), { palette: ['nope'] })).toThrow(/Not a color/)
    await expect(traceAsync(tiny(), { palette: ['nope'] })).rejects.toThrow(/Not a color/)
  })
})

describe('sizes are checked (#374)', () => {
  it.each([
    [2.5, 8],
    [8, 0.5],
    [0, 8],
    [-8, -8],
    [NaN, 8],
    [Infinity, 8],
  ])('refuses %d × %d', (width, height) => {
    const { data } = tiny()
    expect(() => trace({ data, width, height })).toThrow(/whole numbers of at least 1/)
  })
  it('still refuses data that is too short', () => {
    expect(() => trace({ data: new Uint8Array(10), width: 8, height: 8 })).toThrow(/needs 8 × 8 × 4 bytes/)
  })
})

describe('scale is checked', () => {
  it.each([NaN, 0, -2, Infinity])('refuses %d', (scale) => {
    expect(() => trace(tiny(), { scale })).toThrow(/`scale` must be a number above 0/)
  })
  it('accepts a number, or none', () => {
    expect(() => trace(tiny(), { scale: 2 })).not.toThrow()
    expect(() => trace(tiny(), { scale: undefined })).not.toThrow()
  })
})

describe('sticker numbers are checked (#374)', () => {
  const r: InlayResult = { width: 20, height: 20, paths: [{ d: 'M5 5L15 5L15 15L5 15Z', fill: '#000000' }] }
  it.each(['margin', 'roundOff', 'corners', 'bleed', 'cutOffset'] as const)('refuses a NaN or infinite %s', (key) => {
    expect(() => sticker(r, { [key]: NaN })).toThrow(new RegExp(`\`${key}\` must be a finite number`))
    expect(() => sticker(r, { [key]: Infinity })).toThrow(/finite number/)
  })
  it('accepts a number, or none', () => {
    expect(sticker(r, { margin: 2 }).backing.d).not.toBe('')
    expect(sticker(r, { margin: undefined }).backing.d).not.toBe('')
  })
})

describe('clearCaches (#374)', () => {
  it('changes nothing about a trace, only what is kept between traces', () => {
    const o = { preset: 'illustration', smoothShading: true } as const
    const first = trace(tiny(), o)
    clearCaches()
    expect(trace(tiny(), o)).toEqual(first)
    clearCaches()
    clearCaches()
  })
})

describe('the forms removed in 0.18 throw, naming what replaced them', () => {
  // Old callers in plain JS (or with a cast) would otherwise trace something else without a word.
  type Loose = Record<string, unknown>
  it('refuses the positional form', () => {
    const { data, width, height } = tiny()
    const old = { mode: 'palette', palette: ['#ffffff', '#1414c8'] }
    expect(() => (trace as unknown as (...a: unknown[]) => unknown)(data, width, height, old)).toThrow(/`trace\(rgba, width, height, options\)` was removed in 0\.18: use `trace\(\{ data: rgba, width, height \}, \{ preset, … \}\)`/)
    expect(() => (traceInlay as unknown as (...a: unknown[]) => unknown)(data, width, height, old)).toThrow(/`traceInlay\(rgba, width, height, options\)` was removed in 0\.18/)
  })
  it.each([
    [{ layers: true }, /`layers` was removed in 0\.18: use `shapes: 'layers'`/],
    [{ layers: false }, /`layers` was removed in 0\.18: .*`shapes: 'cutout'`/],
    [{ wholeBackground: false }, /`wholeBackground` was removed in 0\.18: use `shapes: 'tiled'`/],
    [{ shapes: true }, /`shapes: true` was removed in 0\.18: use `exactShapes: true`/],
    [{ shapes: false }, /`shapes: false` was removed in 0\.18: use `exactShapes: false`/],
  ] as [Loose, RegExp][])('refuses %o', async (o, message) => {
    expect(() => trace(tiny(), o)).toThrow(message)
    await expect(traceAsync(tiny(), o)).rejects.toThrow(message)
  })
})
