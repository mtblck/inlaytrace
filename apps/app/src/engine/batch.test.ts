import { describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { isSvgFile, traceFile, zipName, zipSvgs } from './batch'
import { settingsFor, type TraceOptions } from './presets'
import type { TraceClient } from './client'

// A small image, upscaled 4× for tracing, as pixelsOf does under 512 px.
vi.mock('../lib/image', () => ({
  loadSource: async () => ({ bitmap: { close() {} }, url: 'blob:x' }),
  pixelsOf: () => ({ rgba: new Uint8ClampedArray(16 * 16 * 4), width: 16, height: 16, upscale: 4 }),
}))

const client = (seen: TraceOptions[] = []) =>
  ({
    trace: async (_rgba: Uint8ClampedArray, _w: number, _h: number, o: TraceOptions) => (seen.push(o), { type: 'traced', svg: '<svg/>' }),
    optimize: async () => ({ type: 'optimized', svg: '<svg>small</svg>' }),
  }) as unknown as TraceClient

describe('set naming', () => {
  it('names each SVG after its image, keeping repeats apart', () => {
    const used = new Set<string>()
    expect(['logo.png', 'logo.jpg', 'logo.png', 'photo.webp', '.png'].map((f, i) => zipName(f, i, used))).toEqual(['logo.svg', 'logo-2.svg', 'logo-3.svg', 'photo.svg', 'image-5.svg'])
  })
  it('knows SVGs, by type or name', () => {
    expect(isSvgFile({ name: 'a.svg', type: '' })).toBe(true)
    expect(isSvgFile({ name: 'a', type: 'image/svg+xml' })).toBe(true)
    expect(isSvgFile({ name: 'a.png', type: 'image/png' })).toBe(false)
  })
  it('zips in the order given', () => {
    const zip = unzipSync(zipSvgs([{ name: 'b.png', svg: '<svg>1</svg>' }, { name: 'a.png', svg: '<svg>2</svg>' }, { name: 'b.jpg', svg: '<svg>3</svg>' }]))
    expect(Object.keys(zip)).toEqual(['b.svg', 'a.svg', 'b-2.svg'])
    expect(strFromU8(zip['b-2.svg'])).toBe('<svg>3</svg>')
  })
})

describe('tracing an image of a set', () => {
  const file = new File(['x'], 'small.png', { type: 'image/png' })
  it('traces Outline art with lines scaled by how far the image was upscaled', async () => {
    const seen: TraceOptions[] = []
    const got = await traceFile(file, { settings: settingsFor('outline') }, client(seen), () => settingsFor('logo'))
    expect(got?.svg).toBe('<svg>small</svg>')
    expect(got?.settings.preset).toBe('outline')
    expect(seen[0].strokes).toBe(true)
    expect(seen[0].scale).toBe(4)
  })
  it('asks for settings only when the image has none', async () => {
    const pick = vi.fn(() => settingsFor('lineart'))
    expect((await traceFile(file, { settings: null }, client(), pick))?.settings.preset).toBe('lineart')
    expect(pick).toHaveBeenCalledTimes(1)
  })
  it('gives null when the worker was stopped, and throws a failure', async () => {
    const stopped = { trace: async () => null } as unknown as TraceClient
    expect(await traceFile(file, { settings: settingsFor('logo') }, stopped, () => settingsFor('logo'))).toBeNull()
    const failing = { trace: async () => ({ type: 'error', message: 'too big' }) } as unknown as TraceClient
    await expect(traceFile(file, { settings: settingsFor('logo') }, failing, () => settingsFor('logo'))).rejects.toThrow('too big')
  })
})
