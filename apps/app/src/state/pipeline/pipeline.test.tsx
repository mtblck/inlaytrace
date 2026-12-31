// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Prepared } from '../../engine/prepClient'
import { settingsFor, type Settings } from '../../engine/presets'
import type { WorkerResponse } from '../../engine/worker'
import type { CleanupOp } from '../../lib/cleanup'
import type { Source } from '../../lib/image'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The workers' requests, for each test to answer when it likes. */
type Asked<T> = { resolve: (r: T) => void; args: unknown[] }
const asked = vi.hoisted(() => ({ trace: [] as Asked<unknown>[], optimize: [] as Asked<unknown>[], prepare: [] as Asked<unknown>[], stops: 0, cancels: 0 }))
const ask = vi.hoisted(() => (list: Asked<unknown>[], ...args: unknown[]) => new Promise((resolve) => list.push({ resolve, args })))

vi.mock('../../engine/client', () => ({
  TraceClient: class {
    trace = (...args: unknown[]) => ask(asked.trace, ...args)
    optimize = (...args: unknown[]) => ask(asked.optimize, ...args)
    symmetry = async () => null
    blur = async () => null
    cancel = () => void asked.cancels++
    dispose() {}
  },
}))
vi.mock('../../engine/prepClient', () => ({
  PrepClient: class {
    prepare = (...args: unknown[]) => ask(asked.prepare, ...args)
    stop = () => void asked.stops++
  },
}))
vi.mock('../../lib/image', async (real) => ({
  ...(await real<typeof import('../../lib/image')>()),
  pixelsOf: () => ({ rgba: new Uint8ClampedArray(4), width: 1, height: 1, upscale: 1 }),
  blurPixels: () => null,
}))
const clean = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('../../lib/cleanupRun', () => ({ cleanedSource: clean.run }))

const { useOptimized, usePipeline } = await import('.')

const image = (name: string): Source => ({ name, url: `blob:${name}`, bitmap: { width: 100, height: 100, close: vi.fn() } as unknown as ImageBitmap, originalWidth: 100, originalHeight: 100 }) as Source
const svgOf = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="${fill}" d="M0 0L10 0L10 10Z"/></svg>`
const tracedAs = (fill: string) => ({ type: 'traced', id: 1, svg: svgOf(fill), ms: 5, smoothed: false, shaded: false }) as WorkerResponse
const crop: CleanupOp = { kind: 'crop', x: 0, y: 0, width: 0.5, height: 0.5 } as CleanupOp

let root: Root
let seen: ReturnType<typeof usePipeline>
let optimized: ReturnType<typeof useOptimized>
const onError = vi.fn()
const onTraced = vi.fn()
const NO_OPS: CleanupOp[] = []

function Probe({ source, settings, ops = NO_OPS, svg = '', hold = false }: { source: Source | null; settings: Settings; ops?: CleanupOp[]; svg?: string; hold?: boolean }) {
  seen = usePipeline(source, ops, ops, settings, { onError, onTraced, onSymmetry: () => {}, hold })
  optimized = useOptimized(seen.client, svg, seen.trace)
  return null
}
const show = (props: Parameters<typeof Probe>[0]) => act(async () => root.render(<Probe {...props} />))
/** Let the pause before a trace or an optimize pass, and whatever that starts. */
const wait = (ms = 400) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const answer = <T,>(a: Asked<unknown>, r: T) => act(async () => a.resolve(r))
const fills = () => seen.trace?.paths.map((p) => p.fill)

const logo = settingsFor('logo')

beforeEach(() => {
  vi.useFakeTimers()
  asked.trace.length = asked.optimize.length = asked.prepare.length = 0
  asked.stops = asked.cancels = 0
  vi.clearAllMocks()
  URL.revokeObjectURL = vi.fn()
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
})

describe('from the image to its trace', () => {
  it('traces an image once it settles, and says it did', async () => {
    const a = image('a')
    await show({ source: a, settings: logo })
    await wait()
    expect(seen.status.kind).toBe('tracing')
    await answer(asked.trace[0], tracedAs('#ff0000'))
    expect(fills()).toEqual(['#ff0000'])
    expect(seen.status).toEqual({ kind: 'done', ms: 5 })
    expect(seen.tracedWith).toBe(logo)
    expect(onTraced).toHaveBeenCalledWith(a)
  })

  it('traces only the last of several quick changes', async () => {
    const a = image('a')
    for (const colors of [3, 4, 5]) await show({ source: a, settings: { ...logo, colors } })
    await wait()
    expect(asked.trace).toHaveLength(1)
    expect(asked.trace[0].args[3]).toMatchObject({ colors: 5 })
  })

  it('leaves the newer trace on screen when an older one is dropped', async () => {
    const a = image('a')
    await show({ source: a, settings: logo })
    await wait()
    await show({ source: a, settings: { ...logo, colors: 3 } })
    await wait()
    await answer(asked.trace[1], tracedAs('#00ff00'))
    await answer(asked.trace[0], null)
    expect(fills()).toEqual(['#00ff00'])
    expect(seen.status.kind).toBe('done')
  })

  it('says why a trace failed, and traces again after a change', async () => {
    const a = image('a')
    await show({ source: a, settings: logo })
    await wait()
    await answer(asked.trace[0], { type: 'error', id: 1, message: 'out of memory' })
    expect(seen.status).toEqual({ kind: 'error', message: 'out of memory' })
    expect(seen.trace).toBeNull()
    await show({ source: a, settings: { ...logo, colors: 3 } })
    await wait()
    await answer(asked.trace[1], tracedAs('#00ff00'))
    expect(fills()).toEqual(['#00ff00'])
  })

  it('reset puts the trace and its status away', async () => {
    await show({ source: image('a'), settings: logo })
    await wait()
    await answer(asked.trace[0], tracedAs('#ff0000'))
    act(() => seen.reset())
    expect(seen.trace).toBeNull()
    expect(seen.status.kind).toBe('idle')
  })

  it('a trace stopped by closing its image is cancelled, and its late result dropped', async () => {
    await show({ source: image('a'), settings: logo })
    await wait()
    act(() => seen.reset())
    await show({ source: null, settings: logo })
    expect(asked.cancels).toBe(1)
    await answer(asked.trace[0], tracedAs('#ff0000'))
    expect(seen.trace).toBeNull()
    expect(seen.status.kind).toBe('idle')
    expect(onTraced).not.toHaveBeenCalled()
  })
})

describe('Clean up', () => {
  it('traces the cleaned image, and not the original meanwhile', async () => {
    const cleaned = image('cleaned')
    let done!: (s: Source) => void
    clean.run.mockReturnValue(new Promise((r) => (done = r)))
    await show({ source: image('a'), settings: logo, ops: [crop] })
    await wait()
    expect(seen.base).toBeNull()
    expect(asked.trace).toHaveLength(0)
    await act(async () => done(cleaned))
    await wait()
    expect(seen.traceSource).toBe(cleaned)
    expect(asked.trace).toHaveLength(1)
  })

  it('lets go of a cleaned image that arrives after another opened', async () => {
    const late = image('late')
    let done!: (s: Source) => void
    clean.run.mockReturnValue(new Promise((r) => (done = r)))
    await show({ source: image('a'), settings: logo, ops: [crop] })
    await wait()
    const b = image('b')
    await show({ source: b, settings: logo })
    await act(async () => done(late))
    await wait()
    expect(late.bitmap.close).toHaveBeenCalled()
    expect(seen.traceSource).toBe(b)
  })

  it('traces the original when the changes fail, and says why', async () => {
    clean.run.mockRejectedValue(new Error('no memory'))
    const a = image('a')
    await show({ source: a, settings: logo, ops: [crop] })
    await wait()
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('no memory'))
    expect(seen.traceSource).toBe(a)
  })
})

describe('the AI steps', () => {
  const cutout = { ...logo, removeBackground: true }

  it('hold the trace until the prepared image is ready, and show how far they are', async () => {
    await show({ source: image('a'), settings: cutout })
    await wait()
    expect(asked.trace).toHaveLength(0)
    const progress = asked.prepare[0].args[4] as (stage: string, done: number, total: number) => void
    act(() => progress('background', 2, 10))
    expect(seen.prep.status).toEqual({ stage: 'background', done: 2, total: 10, behind: false })
  })

  it('turning a step off stops it and traces the image as it is', async () => {
    const a = image('a')
    await show({ source: a, settings: cutout })
    const before = asked.stops
    await show({ source: a, settings: logo })
    await wait()
    expect(asked.stops).toBeGreaterThan(before)
    expect(seen.prep.status).toBeNull()
    expect(seen.traceSource).toBe(a)
    // The step's late answer changes nothing.
    await answer(asked.prepare[0], { rgba: new Uint8ClampedArray(4), width: 1, height: 1, text: [] } satisfies Prepared)
    expect(seen.traceSource).toBe(a)
  })

  it('say why a step failed', async () => {
    await show({ source: image('a'), settings: cutout })
    await answer(asked.prepare[0], new Error('The model could not be loaded.'))
    expect(seen.prep.error).toBe('The model could not be loaded.')
    expect(seen.prep.status).toBeNull()
  })
})

describe('a small image to upscale', () => {
  const upscale = { ...logo, aiUpscale: true }
  const big: Prepared = { rgba: new Uint8ClampedArray(16 * 4), width: 4, height: 4, text: [] }
  beforeEach(() => {
    // jsdom has neither: the prepared copy's bitmap and file.
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 4, close: vi.fn() }))
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = () => ({ putImageData() {} })
        convertToBlob = async () => new Blob()
      },
    )
    vi.stubGlobal('ImageData', class {})
    URL.createObjectURL = () => 'blob:prepared'
  })
  afterEach(() => vi.unstubAllGlobals())

  it('traces the image as it is while it upscales, then the upscaled image', async () => {
    const a = image('a')
    await show({ source: a, settings: upscale })
    await wait()
    expect(seen.traceSource).toBe(a)
    expect(asked.trace).toHaveLength(1)
    expect(seen.prep.status).toMatchObject({ stage: 'upscale', behind: true })
    await answer(asked.prepare[0], big)
    await wait()
    expect(seen.traceSource?.url).toBe('blob:prepared')
    expect(seen.prep.status).toBeNull()
    expect(asked.trace).toHaveLength(2)
  })

  it('keeps the trace of the image as it is when upscaling fails, and says so', async () => {
    const a = image('a')
    await show({ source: a, settings: upscale })
    await wait()
    await answer(asked.trace[0], tracedAs('#ff0000'))
    await answer(asked.prepare[0], new Error('Failed to fetch'))
    await wait()
    expect(seen.traceSource).toBe(a)
    expect(fills()).toEqual(['#ff0000'])
    expect(seen.prep.error).toBe('Couldn’t download the upscaling model, so this is traced without upscaling. Check your connection, then try again.')
    // It doesn't stand in for the trace, as an error before a first trace does.
    expect(seen.prep.errorBlocks).toBe(false)
    // Try again runs the upscale once more, and the trace stays meanwhile.
    await act(async () => seen.prep.retry())
    expect(asked.prepare).toHaveLength(2)
    expect(seen.prep.error).toBeNull()
    expect(seen.traceSource).toBe(a)
  })

  it('holds the upscaled image while shapes are edited, until asked for', async () => {
    const a = image('a')
    await show({ source: a, settings: upscale, hold: true })
    await wait()
    await answer(asked.prepare[0], big)
    await wait()
    expect(seen.traceSource).toBe(a)
    expect(asked.trace).toHaveLength(1)
    expect(seen.prep.sharper).toBeTypeOf('function')
    await act(async () => seen.prep.sharper!())
    await wait()
    expect(seen.traceSource?.url).toBe('blob:prepared')
    expect(seen.prep.sharper).toBeNull()
    // Taken, it stays when there are edits again.
    await show({ source: a, settings: upscale, hold: true })
    await wait()
    expect(seen.traceSource?.url).toBe('blob:prepared')
  })

  it('takes the held upscaled image once the edits are undone', async () => {
    const a = image('a')
    await show({ source: a, settings: upscale, hold: true })
    await wait()
    await answer(asked.prepare[0], big)
    await wait()
    expect(seen.traceSource).toBe(a)
    await show({ source: a, settings: upscale, hold: false })
    await wait()
    expect(seen.traceSource?.url).toBe('blob:prepared')
  })

  it('runs the other steps without upscaling first, and traces that meanwhile', async () => {
    await show({ source: image('a'), settings: { ...upscale, removeBackground: true } })
    await wait()
    expect(asked.trace).toHaveLength(0)
    expect(asked.prepare[0].args[3]).toMatchObject({ background: true, upscale: false })
    await answer(asked.prepare[0], { ...big, width: 1, height: 1 })
    await wait()
    expect(asked.prepare[1].args[3]).toMatchObject({ background: true, upscale: true })
    expect(seen.prep.status).toMatchObject({ behind: true })
    expect(asked.trace).toHaveLength(1)
    const quick = seen.traceSource
    await answer(asked.prepare[1], big)
    await wait()
    expect(asked.trace).toHaveLength(2)
    expect(seen.traceSource).not.toBe(quick)
    expect(seen.prep.status).toBeNull()
  })

  it('an error before any trace still stands in for it', async () => {
    await show({ source: image('a'), settings: { ...upscale, removeBackground: true } })
    await answer(asked.prepare[0], new Error('Failed to fetch'))
    expect(seen.prep.errorBlocks).toBe(true)
    expect(seen.traceSource).toBeNull()
  })
})

describe('optimizing', () => {
  it('counts only for the drawing it was made from', async () => {
    const a = image('a')
    await show({ source: a, settings: logo })
    await wait()
    await answer(asked.trace[0], tracedAs('#ff0000'))
    await show({ source: a, settings: logo, svg: '<svg>1</svg>' })
    await wait()
    await answer(asked.optimize[0], { type: 'optimized', id: 2, svg: '<svg/>' })
    expect(optimized).toEqual({ fresh: '<svg/>', once: true })
    // An edit since: the numbers are for the last drawing, and nothing waits for the new ones.
    await show({ source: a, settings: logo, svg: '<svg>2</svg>' })
    expect(optimized).toEqual({ fresh: null, once: true })
  })
})

describe('a failed AI step', () => {
  it('says which download failed instead of "Failed to fetch"', async () => {
    const { prepMessage } = await import('./usePrepared')
    expect(prepMessage('Failed to fetch', 'background')).toBe('Couldn’t download the background model. Check your connection, then try again.')
    expect(prepMessage('TypeError: NetworkError when attempting to fetch resource.', 'textData')).toMatch(/the text recognition data/)
    expect(prepMessage('Out of memory', 'upscale')).toBe('Out of memory')
    const { upscaleFailed } = await import('./usePrepared')
    expect(upscaleFailed('Out of memory', 'upscale')).toBe('Upscaling failed, so this is traced without it. Out of memory')
    expect(upscaleFailed('Couldn’t download the fonts. Check your connection, then try again.', 'textData')).toBe('Couldn’t download the fonts. Check your connection, then try again. This is traced without upscaling.')
  })
})
