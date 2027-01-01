import { describe, expect, it, vi } from 'vitest'
import { traceFile, traceSet } from './batch'
import { setItem, type SetItem } from '../lib/imageSet'
import type { TracePool } from './pool'
import { settingsFor, type TraceOptions } from './presets'
import type { TraceClient } from './client'

// A small image, upscaled 4× for tracing, as pixelsOf does under 512 px.
vi.mock('../lib/image', () => ({
  loadSource: async () => ({ bitmap: { close() {} }, url: 'blob:x' }),
  pixelsOf: () => ({ rgba: new Uint8ClampedArray(16 * 16 * 4), width: 16, height: 16, upscale: 4 }),
  manyColored: () => kind.now,
}))
const kind: { now: 'photo' | 'drawing' | null } = { now: null }

const client = (seen: TraceOptions[] = []) =>
  ({
    trace: async (_rgba: Uint8ClampedArray, _w: number, _h: number, o: TraceOptions) => (seen.push(o), { type: 'traced', svg: '<svg/>' }),
    optimize: async () => ({ type: 'optimized', svg: '<svg>small</svg>' }),
  }) as unknown as TraceClient

describe('tracing an image of a set', () => {
  const file = new File(['x'], 'small.png', { type: 'image/png' })
  it('traces Outline art with lines scaled by how far the image was upscaled', async () => {
    const seen: TraceOptions[] = []
    const got = await traceFile(file, { settings: settingsFor('outline') }, client(seen), () => settingsFor('logo'))
    expect(got?.svg).toBe('<svg>small</svg>')
    expect(got?.trace).toBe('<svg/>')
    expect(got?.settings.preset).toBe('outline')
    expect(seen[0].strokes).toBe(true)
    expect(seen[0].scale).toBe(4)
  })
  it('asks for settings only when the image has none', async () => {
    const pick = vi.fn(() => settingsFor('lineart'))
    expect((await traceFile(file, { settings: null }, client(), pick))?.settings.preset).toBe('lineart')
    expect(pick).toHaveBeenCalledTimes(1)
  })
  it('marks a photo traced in a flat look to check', async () => {
    kind.now = 'photo'
    expect((await traceFile(file, { settings: settingsFor('logo') }, client(), () => settingsFor('logo')))?.check).toMatch(/looks like a photo/)
    expect((await traceFile(file, { settings: settingsFor('photo') }, client(), () => settingsFor('logo')))?.check).toBeNull()
    kind.now = null
  })
  it('gives null when the worker was stopped, and throws a failure', async () => {
    const stopped = { trace: async () => null } as unknown as TraceClient
    expect(await traceFile(file, { settings: settingsFor('logo') }, stopped, () => settingsFor('logo'))).toBeNull()
    const failing = { trace: async () => ({ type: 'error', message: 'too big' }) } as unknown as TraceClient
    await expect(traceFile(file, { settings: settingsFor('logo') }, failing, () => settingsFor('logo'))).rejects.toThrow('too big')
  })
  it('traces every wanted image of a set once across the pool, lands each with its mark, and puts the pool away', async () => {
    let items: SetItem[] = ['a', 'b', 'c'].map((k) => setItem(new File(['x'], `${k}.png`), k))
    const landed: [string, Partial<SetItem>][] = []
    const land = (key: string, gen: number, change: Partial<SetItem>) => {
      landed.push([key, change])
      items = items.map((i) => (i.key === key && i.gen === gen ? { ...i, ...change } : i))
      return true
    }
    const dispose = vi.fn()
    const workers = { clients: [client(), client()], dispose } as unknown as TracePool
    const pool = { current: null as TracePool | null }
    await traceSet({ pool, items: () => items, wanted: (i) => i.state === 'waiting', land, pick: () => settingsFor('logo'), start: () => workers })
    expect(landed.filter(([, c]) => c.state === 'done').map(([k]) => k).sort()).toEqual(['a', 'b', 'c'])
    expect(landed.find(([, c]) => c.state === 'done')?.[1]).toHaveProperty('check', null)
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(pool.current).toBeNull()
  })
})
