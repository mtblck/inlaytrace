import { describe, expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { isSvgFile, runBatch, zipName } from './batch'
import { settingsFor, type TraceOptions } from './presets'
import type { TraceClient } from './client'

// A small image, upscaled 4× for tracing, as pixelsOf does under 512 px.
vi.mock('../lib/image', () => ({
  loadSource: async () => ({ bitmap: { close() {} }, url: 'blob:x' }),
  pixelsOf: () => ({ rgba: new Uint8ClampedArray(16 * 16 * 4), width: 16, height: 16, upscale: 4 }),
}))

describe('batch naming', () => {
  it('names each SVG after its image, keeping repeats apart', () => {
    const used = new Set<string>()
    expect(['logo.png', 'logo.jpg', 'logo.png', 'photo.webp', '.png'].map((f, i) => zipName(f, i, used))).toEqual(['logo.svg', 'logo-2.svg', 'logo-3.svg', 'photo.svg', 'image-5.svg'])
  })
  it('skips SVGs, by type or name', () => {
    expect(isSvgFile({ name: 'a.svg', type: '' })).toBe(true)
    expect(isSvgFile({ name: 'a', type: 'image/svg+xml' })).toBe(true)
    expect(isSvgFile({ name: 'a.png', type: 'image/png' })).toBe(false)
  })
})

describe('batch tracing', () => {
  it('traces Outline art with lines scaled by how far each image was upscaled', async () => {
    const seen: TraceOptions[] = []
    const client = {
      trace: async (_rgba: Uint8ClampedArray, _w: number, _h: number, o: TraceOptions) => (seen.push(o), { type: 'traced', svg: '<svg/>' }),
      optimize: async (svg: string) => ({ type: 'optimized', svg }),
    } as unknown as TraceClient
    const zip = await runBatch([new File(['x'], 'small.png', { type: 'image/png' })], settingsFor('outline'), [client], () => {}, () => false)
    expect(zip?.length).toBeGreaterThan(0)
    expect(seen).toHaveLength(1)
    expect(seen[0].strokes).toBe(true)
    expect(seen[0].scale).toBe(4)
  })
})

describe('batch tracing on several workers', () => {
  it('traces side by side and zips in the files’ order, whatever finishes first', async () => {
    let running = 0
    let most = 0
    const lane = (delay: number) =>
      ({
        trace: async () => {
          running++
          most = Math.max(most, running)
          await new Promise((r) => setTimeout(r, delay))
          running--
          return { type: 'traced', svg: '<svg/>' }
        },
        optimize: async (svg: string) => ({ type: 'optimized', svg }),
      }) as unknown as TraceClient
    const names = ['b.png', 'a.png', 'b.png', 'c.svg', 'd.png']
    const files = names.map((n) => new File(['x'], n, { type: n.endsWith('.svg') ? 'image/svg+xml' : 'image/png' }))
    const states: string[] = []
    const zip = await runBatch(files, settingsFor('logo'), [lane(15), lane(1)], (i, item) => states.push(`${i}:${item.state}`), () => false)
    expect(Object.keys(unzipSync(zip!))).toEqual(['b.svg', 'a.svg', 'b-2.svg', 'd.svg'])
    expect(most).toBe(2)
    expect(states).toContain('3:skipped')
  })

  it('stops handing out images once cancelled', async () => {
    let traced = 0
    let cancel = false
    const client = {
      trace: async () => {
        traced++
        cancel = true
        return { type: 'traced', svg: '<svg/>' }
      },
      optimize: async (svg: string) => ({ type: 'optimized', svg }),
    } as unknown as TraceClient
    const files = [1, 2, 3].map((n) => new File(['x'], `${n}.png`, { type: 'image/png' }))
    expect(await runBatch(files, settingsFor('logo'), [client], () => {}, () => cancel)).toBeNull()
    expect(traced).toBe(1)
  })
})
