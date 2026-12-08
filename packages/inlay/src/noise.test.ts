import { describe, expect, it } from 'vitest'
import { noiseLevel } from './noise'
import { toSvg } from './inlay'
import { NOISY, trace } from './presets'

/** A w × h image, each pixel's colour from `f`. */
function image(w: number, h: number, f: (x: number, y: number) => [number, number, number, number?]) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = f(x, y)
      data.set([r, g, b, a], (y * w + x) * 4)
    }
  return { data, width: w, height: h }
}

/** Grain of up to `amp` levels either way, the same every run. */
const grain = (x: number, y: number, amp: number) => {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177)
  h ^= h >>> 15
  h = Math.imul(h, 2246822519)
  h ^= h >>> 13
  return Math.round((((h >>> 0) / 4294967296) * 2 - 1) * amp)
}

const W = 120
const H = 90
/** A red disc and a pale blue square (21 from the white beside it) on white, with `amp` levels of grain. */
const art = (amp: number) =>
  image(W, H, (x, y) => {
    const n = amp ? grain(x, y, amp) : 0
    const c: [number, number, number] = Math.hypot(x - 35, y - 45) < 22 ? [200, 40, 40] : x >= 70 && x < 105 && y >= 25 && y < 65 ? [238, 244, 249] : [255, 255, 255]
    return [c[0] + n, c[1] + n, c[2] + n]
  })
const segments = (svg: string) => (svg.match(/[CLQA]/g) ?? []).length

describe('noiseLevel', () => {
  it('is next to nothing for flat art, pale fill and all, and 0 for an image too small to measure', () => {
    expect(noiseLevel(art(0).data, W, H)).toBeLessThan(NOISY / 5)
    expect(noiseLevel(new Uint8ClampedArray(4 * 4 * 4), 4, 4)).toBe(0)
  })

  it('does not count a smooth gradient', () => {
    const ramp = image(W, H, (x, y) => [Math.round(40 + x * 1.5), Math.round(60 + y), 200])
    expect(noiseLevel(ramp.data, W, H)).toBeLessThan(NOISY)
  })

  it('counts grain in flat areas', () => {
    expect(noiseLevel(art(6).data, W, H)).toBeGreaterThan(0.2)
  })

  it('measures only where every pixel of the window is opaque', () => {
    const half = image(W, H, (x, y) => [128 + grain(x, y, 6), 128, 128, x < 60 ? 0 : 255])
    const clear = image(W, H, () => [128, 128, 128, 0])
    expect(noiseLevel(half.data, W, H)).toBeGreaterThan(0.1)
    expect(noiseLevel(clear.data, W, H)).toBe(0)
  })
})

describe('smoothing a noisy image unasked', () => {
  it('leaves a clean image exactly as it traced', () => {
    for (const preset of ['logo', 'illustration', 'outline'] as const) {
      const auto = trace(art(0), { preset })
      expect(auto.smoothed).toBeUndefined()
      expect(toSvg(auto)).toBe(toSvg(trace(art(0), { preset, smoothShading: false })))
    }
  })

  it('smooths a noisy image in Logo, Illustration and Outline art, and draws it with fewer points', () => {
    for (const preset of ['logo', 'illustration', 'outline'] as const) {
      const auto = trace(art(16), { preset })
      const off = trace(art(16), { preset, smoothShading: false })
      expect(auto.smoothed).toBe(true)
      expect(off.smoothed).toBeUndefined()
      expect(segments(toSvg(auto))).toBeLessThan(segments(toSvg(off)))
    }
  })

  it('keeps a pale fill beside white', () => {
    const fills = new Set(trace(art(16), { preset: 'logo' }).paths.map((p) => p.fill))
    expect(fills.size).toBe(3)
  })

  it('smooths only when asked in Poster and Pixel art, and never for ink', () => {
    for (const preset of ['poster', 'pixel', 'lineart', 'centerline'] as const) expect(trace(art(16), { preset }).smoothed).toBeUndefined()
    expect(trace(art(16), { preset: 'poster', smoothShading: true }).smoothed).toBe(true)
  })
})
