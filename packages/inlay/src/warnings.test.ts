import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { trace, traceWarnings, type ImageLike, type PresetName } from './index'

const photo: ImageLike = jpeg.decode(readFileSync(join(__dirname, '../../../scripts/fixtures/photos/chelsea.jpg')), { useTArray: true, formatAsRGBA: true })
/** The photo traced once per preset: each trace takes a second or more, and several tests read the same one. */
const traced = new Map<PresetName, ReturnType<typeof trace>>()
const traceOnce = (image: ImageLike, preset: PresetName) => {
  if (image !== photo) return trace(image, { preset })
  if (!traced.has(preset)) traced.set(preset, trace(photo, { preset }))
  return traced.get(preset)!
}
const codes = (image: ImageLike, preset: PresetName) => traceWarnings(traceOnce(image, preset), image, preset).map((w) => w.code)

/** A red disc on white, `size` px. */
function disc(size: number): ImageLike {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) data.set((x - size / 2) ** 2 + (y - size / 2) ** 2 < (size / 3) ** 2 ? [220, 40, 40, 255] : [255, 255, 255, 255], (y * size + x) * 4)
  return { data, width: size, height: size }
}

describe('traceWarnings', () => {
  it('is quiet on a photo traced with Poster, and on flat art traced with Logo', () => {
    expect(codes(photo, 'poster')).toEqual([])
    expect(codes(disc(200), 'logo')).toEqual([])
    expect(codes(disc(16), 'pixel'), 'a tiny image never counts as too big').toEqual([])
  })

  it('flags a photo traced with a flat-color preset', () => {
    for (const preset of ['logo', 'illustration'] as const) expect(codes(photo, preset), preset).toEqual(['photo-flat-preset'])
    const [w] = traceWarnings(traceOnce(photo, 'logo'), photo, 'logo')
    expect(w.message).toMatch(/looks like a photo.*poster preset/)
  })

  it('flags too many shapes and a large SVG: a photo as pixel art', () => {
    expect(codes(photo, 'pixel')).toEqual(['many-shapes', 'large-svg', 'photo-flat-preset'])
  })

  it('takes the preset as Logo when none is given', () => {
    const result = traceOnce(photo, 'logo')
    expect(traceWarnings(result, photo).map((w) => w.code)).toEqual(['photo-flat-preset'])
  })
})
