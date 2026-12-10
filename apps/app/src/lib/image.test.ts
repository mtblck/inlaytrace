import { describe, expect, it } from 'vitest'
import { canTraceFiner, coverColours, fileTitle, inColor, traceScale, type Source } from './image'

/** A 96 × 96 image from a colour per pixel. */
function image(colour: (x: number, y: number) => [number, number, number]) {
  const rgba = new Uint8ClampedArray(96 * 96 * 4)
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const i = (y * 96 + x) * 4
      rgba.set([...colour(x, y), 255], i)
    }
  return rgba
}

describe('coverColours', () => {
  it('counts a few for flat art', () => {
    const flag = image((x) => (x < 32 ? [200, 30, 40] : x < 64 ? [250, 250, 250] : [20, 40, 160]))
    expect(coverColours(flag)).toBe(3)
  })

  it('counts many for a smooth two-way gradient, as in a photo', () => {
    const sky = image((x, y) => [x * 2.6, y * 2.6, 128])
    expect(coverColours(sky)).toBeGreaterThan(30)
  })

  it('ignores transparent pixels', () => {
    const rgba = image(() => [10, 10, 10])
    for (let i = 0; i < rgba.length / 2; i += 4) rgba.set([255, 0, 0, 0], i)
    expect(coverColours(rgba)).toBe(1)
  })
})

describe('inColor (Lines only starts on for an image in color)', () => {
  /** n pixels of each [r, g, b, a] given as [pixel, count]. */
  const px = (...runs: [number[], number][]) => Uint8ClampedArray.from(runs.flatMap(([p, n]) => Array.from({ length: n }, () => p).flat()))
  it('is off for black ink on white, scanned grays and all', () => {
    expect(inColor(px([[255, 255, 255, 255], 900], [[20, 20, 20, 255], 80], [[140, 130, 120, 255], 20]))).toBe(false)
  })
  it('is on for a painted drawing, and from 3% of colored pixels', () => {
    expect(inColor(px([[255, 255, 255, 255], 600], [[200, 100, 50, 255], 300], [[0, 0, 0, 255], 100]))).toBe(true)
    expect(inColor(px([[255, 255, 255, 255], 97], [[200, 100, 50, 255], 3]))).toBe(true)
    expect(inColor(px([[255, 255, 255, 255], 98], [[200, 100, 50, 255], 2]))).toBe(false)
  })
  it('leaves transparent pixels out, and is off for a fully transparent image', () => {
    expect(inColor(px([[200, 100, 50, 0], 900], [[0, 0, 0, 255], 100]))).toBe(false)
    expect(inColor(px([[200, 100, 50, 0], 100]))).toBe(false)
  })
})

describe('traceScale', () => {
  it('enlarges a mid-size image a full 2× for fine detail, up to 3200 px', () => {
    // A 1073 × 1600 poster: its own size without fine detail, 2× with it (not the 1.28× a 2048 px cap gave).
    expect(traceScale(1600, 2048)).toBe(1)
    expect(traceScale(1600, 2048, true, true)).toBe(2)
    expect(traceScale(2000, 2048, true, true)).toBe(1.6)
    // Pixel art (no upscaling) is never enlarged.
    expect(traceScale(1600, 4096, false, true)).toBe(1)
    // Small images are enlarged to 1024 px either way.
    expect(traceScale(256, 2048, true, true)).toBe(4)
  })
  it('has no jump at 2048 px, and treats 511 and 512 px as before', () => {
    expect(traceScale(511, 2048, true, true)).toBeCloseTo(1024 / 511)
    expect(traceScale(512, 2048)).toBe(1)
    expect(traceScale(512, 2048, true, true)).toBe(2)
    expect(traceScale(2047, 2048, true, true)).toBeCloseTo(3200 / 2047)
    expect(traceScale(2048, 2048, true, true)).toBe(1.5625)
    expect(traceScale(2048, 2048)).toBe(1)
  })
  it('raises the cap to 3200 px for fine detail: shrinks from there, not 2048', () => {
    expect(traceScale(3200, 2048, true, true)).toBe(1)
    expect(traceScale(4000, 2048, true, true)).toBe(0.8)
    expect(traceScale(8000, 2048, true, true)).toBe(0.4)
    expect(traceScale(4000, 2048)).toBe(0.512)
    // Pixel art's 4096 px cap stays where it is.
    expect(traceScale(4096, 4096, true, true)).toBe(1)
    expect(traceScale(5000, 4096, true, true)).toBe(0.8192)
  })
})

describe('canTraceFiner', () => {
  const sized = (long: number) => ({ bitmap: { width: long, height: Math.round(long * 0.75) } }) as unknown as Source

  it('offers fine detail wherever it changes the trace', () => {
    expect(canTraceFiner(sized(511), 2048)).toBe(false) // enlarged anyway
    expect(canTraceFiner(sized(512), 2048)).toBe(true)
    expect(canTraceFiner(sized(2048), 2048)).toBe(true)
    // Past the raised cap it still matters: 3200 px with it, 2048 without.
    expect(canTraceFiner(sized(3200), 2048)).toBe(true)
    expect(canTraceFiner(sized(4000), 2048)).toBe(true)
    expect(traceScale(4000, 2048, true, true)).not.toBe(traceScale(4000, 2048, true, false))
  })

  it('not past a cap fine detail doesn’t raise (pixel art’s 4096 px)', () => {
    expect(canTraceFiner(sized(3000), 4096)).toBe(true)
    expect(canTraceFiner(sized(4096), 4096)).toBe(false)
    expect(canTraceFiner(sized(5000), 4096)).toBe(false)
  })
})

describe('fileTitle', () => {
  it('makes a typed name safe for downloads, as an opened file’s is', () => {
    expect(fileTitle('My logo')).toBe('My-logo')
    expect(fileTitle('  shop sign.png ')).toBe('shop-sign')
    expect(fileTitle('final.v2')).toBe('final.v2')
    expect(fileTitle('a/b\\c:d*?"<>|')).toBe('a-b-c-d')
    expect(fileTitle('..hidden')).toBe('hidden')
    expect(fileTitle('x'.repeat(100))).toHaveLength(60)
  })
  it('is null when nothing is left, so the image keeps its own name', () => {
    expect(fileTitle('')).toBeNull()
    expect(fileTitle('   ')).toBeNull()
    expect(fileTitle('***')).toBeNull()
    expect(fileTitle('.svg')).toBeNull()
  })
})
