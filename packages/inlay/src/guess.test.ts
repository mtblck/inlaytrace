import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { coverColors, inColor, looksInky, looksLikePhoto, shrink } from './guess'
import { guessPreset, type ImageLike } from './index'

const FIXTURES = join(__dirname, '../../../scripts/fixtures')

/** A fixture drawn `width` px wide on white, then through a JPEG at q72, as `npm run score` prepares it. */
function drawn(file: string, width = 640): ImageLike {
  const r = new Resvg(readFileSync(join(FIXTURES, file), 'utf8'), { fitTo: { mode: 'width', value: width }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
  const d = jpeg.decode(jpeg.encode({ data: r.pixels, width: r.width, height: r.height }, 72).data, { useTArray: true, formatAsRGBA: true })
  return { data: d.data, width: d.width, height: d.height }
}
const photo = (name: string): ImageLike => jpeg.decode(readFileSync(join(FIXTURES, 'photos', name)), { useTArray: true, formatAsRGBA: true })

/** `n` pixels of one color, as RGBA. */
const px = (n: number, r: number, g: number, b: number, a = 255) => Array.from({ length: n }, () => [r, g, b, a]).flat()
/** A 96 × 96 image from a color per pixel. */
function image(color: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(96 * 96 * 4)
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) rgba.set([...color(x, y), 255], (y * 96 + x) * 4)
  return rgba
}

describe('guessPreset', () => {
  it('picks Poster for photos', () => {
    for (const name of ['chelsea.jpg', 'coffee.jpg', 'rocket.jpg']) expect(guessPreset(photo(name)), name).toBe('poster')
  })

  it('picks Illustration for art with many colors that is no photo: smooth, not grainy', () => {
    // A smooth two-way gradient: hundreds of colors, as a photo has, but no grain.
    const w = 256
    const data = new Uint8ClampedArray(w * w * 4)
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) data.set([x, y, 255 - ((x + y) >> 1), 255], (y * w + x) * 4)
    const smooth = { data, width: w, height: w }
    expect(looksLikePhoto(smooth)).toBe(true)
    expect(guessPreset(smooth)).toBe('illustration')
  })

  it('picks Line art for black lines on white', () => {
    expect(guessPreset(drawn('strokes.svg'))).toBe('lineart')
    expect(guessPreset(drawn('broken.svg'))).toBe('lineart')
  })

  it('picks Logo for a black shape shaded in grays, not Line art', () => {
    // A black panel on white with gray facets inside it (a faceted stag): no color, mostly dark, but shaded.
    const w = 256
    const data = new Uint8ClampedArray(w * w * 4).fill(255)
    for (let y = 64; y < 192; y++)
      for (let x = 32; x < 224; x++) {
        const facet = ((x >> 4) + (y >> 4)) % 3 === 0
        const v = facet ? 120 : 10
        data.set([v, v, v, 255], (y * w + x) * 4)
      }
    expect(guessPreset({ data, width: w, height: w })).toBe('logo')
    // Without its width the old ink check still reads it as ink (the app's guide passes the width).
    expect(looksInky(data)).toBe(true)
    expect(looksInky(data, w)).toBe(false)
  })

  it('picks Logo for flat color art, colored lines included', () => {
    for (const file of ['emblem.svg', 'pinwheel.svg', 'overlap.svg', 'junctions.svg']) expect(guessPreset(drawn(file)), file).toBe('logo')
  })

  it('reads any size, large or tiny', () => {
    expect(guessPreset({ data: new Uint8Array(4).fill(255), width: 1, height: 1 })).toBe('logo')
    const big = drawn('strokes.svg', 2400)
    expect(guessPreset(big)).toBe('lineart')
  })
})

describe('the checks under it', () => {
  it('counts a few cover colors for flat art and many for a photo-like gradient', () => {
    expect(coverColors(image((x) => (x < 32 ? [200, 30, 40] : x < 64 ? [250, 250, 250] : [20, 40, 160])))).toBe(3)
    expect(coverColors(image((x, y) => [x * 2.6, y * 2.6, 128]))).toBeGreaterThan(30)
    const half = image(() => [10, 10, 10])
    for (let i = 0; i < half.length / 2; i += 4) half.set([255, 0, 0, 0], i)
    expect(coverColors(half), 'transparent pixels left out').toBe(1)
  })

  it('is in color from 3% of colored pixels, scanned grays and transparent pixels left out', () => {
    expect(inColor([...px(900, 255, 255, 255), ...px(80, 20, 20, 20), ...px(20, 140, 130, 120)])).toBe(false)
    expect(inColor([...px(97, 255, 255, 255), ...px(3, 200, 100, 50)])).toBe(true)
    expect(inColor([...px(98, 255, 255, 255), ...px(2, 200, 100, 50)])).toBe(false)
    expect(inColor([...px(900, 200, 100, 50, 0), ...px(100, 0, 0, 0)])).toBe(false)
    expect(inColor(px(100, 200, 100, 50, 0))).toBe(false)
  })

  it('calls black ink on white paper inky, and not a colored logo, blank paper or a gray drawing', () => {
    expect(looksInky([...px(90, 255, 255, 255), ...px(10, 20, 20, 20)])).toBe(true)
    expect(looksInky([...px(80, 255, 255, 255), ...px(10, 20, 20, 20), ...px(10, 230, 60, 40)])).toBe(false)
    expect(looksInky(px(100, 250, 250, 250))).toBe(false)
    expect(looksInky([...px(50, 255, 0, 0, 0), ...px(45, 255, 255, 255), ...px(5, 0, 0, 0)])).toBe(true)
    // A dark gray drawing on pale gray, half of it dark, is a drawing in gray, not ink…
    expect(looksInky([...px(50, 230, 230, 235), ...px(50, 35, 38, 45)])).toBe(false)
    // …but a black silhouette is ink, however much of it there is.
    expect(looksInky([...px(50, 255, 255, 255), ...px(50, 5, 5, 5)])).toBe(true)
  })

  it('shrinks by averaging, leaves a small image alone, and keeps transparent color out', () => {
    const small = { data: new Uint8Array(96 * 96 * 4), width: 96, height: 96 }
    expect(shrink(small, 96)).toBe(small)
    // 4 × 2: an opaque red pixel beside a transparent green one, in every pair.
    const data = new Uint8Array(4 * 2 * 4)
    for (let p = 0; p < 8; p++) data.set(p % 2 ? [0, 255, 0, 0] : [255, 0, 0, 255], p * 4)
    const half = shrink({ data, width: 4, height: 2 }, 2)
    expect([half.width, half.height]).toEqual([2, 1])
    expect([...half.data.slice(0, 4)]).toEqual([255, 0, 0, 128])
    expect(looksLikePhoto({ data, width: 4, height: 2 })).toBe(false)
  })
})
