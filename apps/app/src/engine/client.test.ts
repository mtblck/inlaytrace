import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STOP_GRACE, TraceClient } from './client'
import type { WorkerRequest } from './worker'

let made: FakeWorker[]

// A stand-in for the tracing worker that only answers when the test says so.
class FakeWorker {
  onmessage?: (e: { data: unknown }) => void
  onerror?: (e: { message: string }) => void
  terminated = false
  posted: WorkerRequest[] = []
  constructor() {
    made.push(this)
  }
  postMessage(req: WorkerRequest) {
    this.posted.push(req)
  }
  reply(data: unknown) {
    this.onmessage?.({ data })
  }
  fail(message: string) {
    this.onerror?.({ message })
  }
  terminate() {
    this.terminated = true
  }
}

const px = new Uint8ClampedArray(4)
const options = {} as Parameters<TraceClient['trace']>[3]
const trace = (c: TraceClient) => c.trace(px, 1, 1, options)
const kinds = (w: FakeWorker) => w.posted.map((r) => r.type)

beforeEach(() => {
  made = []
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => vi.unstubAllGlobals())

describe('TraceClient', () => {
  it('resolves a request with the worker’s answer', async () => {
    const c = new TraceClient()
    const p = trace(c)
    const req = made[0].posted[0]
    made[0].reply({ type: 'error', id: req.id, message: 'x' })
    expect(await p).toMatchObject({ id: req.id })
  })

  it('tells the running trace’s stages, starting each trace from none, and drops a stopped trace’s', () => {
    const c = new TraceClient()
    const stages: unknown[] = []
    c.onStage = (s) => stages.push(s)
    void trace(c)
    const first = made[0].posted[0].id
    made[0].reply({ type: 'stage', id: first, stage: 'palette' })
    expect(stages).toEqual([null, 'palette'])
    // A second trace stops the first: it starts from none at once, though the worker is still busy.
    void trace(c)
    expect(stages.at(-1)).toBeNull()
    made[0].reply({ type: 'stage', id: first, stage: 'fit' })
    expect(stages.at(-1)).toBeNull()
  })

  it('keeps one waiting request per channel: a newer one supersedes it with null', async () => {
    const c = new TraceClient()
    const first = c.optimize('<svg/>') // in flight
    const second = c.optimize('<svg/>') // waiting
    const third = c.optimize('<svg/>') // replaces the second
    expect(await second).toBeNull()
    made[0].reply({ type: 'error', id: made[0].posted[0].id, message: 'x' })
    expect(await first).not.toBeNull()
    // The worker starts only the latest.
    expect(made[0].posted).toHaveLength(2)
    made[0].reply({ type: 'error', id: made[0].posted[1].id, message: 'y' })
    expect(await third).toMatchObject({ id: made[0].posted[1].id })
  })

  it('stops a running trace that a newer one supersedes, and starts the newer once the worker has stopped (#371)', async () => {
    const c = new TraceClient()
    const first = trace(c) // in flight
    const second = trace(c)
    // The stale one resolves null at once, and the worker is told to drop it.
    expect(await first).toBeNull()
    expect(made[0].posted.map((r) => [r.type, r.id])).toEqual([
      ['trace', 1],
      ['cancel', 1],
    ])
    // Its late answer is ignored; the newer trace starts on the same worker.
    made[0].reply({ type: 'cancelled', id: 1 })
    expect(kinds(made[0])).toEqual(['trace', 'cancel', 'trace'])
    made[0].reply({ type: 'error', id: 2, message: 'x' })
    expect(await second).toMatchObject({ id: 2 })
    expect(made).toHaveLength(1)
  })

  it('a trace stops a running symmetry search, but not an optimize', async () => {
    const c = new TraceClient()
    const symmetry = c.symmetry(px, 1, 1)
    void trace(c)
    expect(await symmetry).toBeNull()
    expect(kinds(made[0])).toEqual(['symmetry', 'cancel'])
    made[0].reply({ type: 'cancelled', id: 1 })
    expect(kinds(made[0])).toEqual(['symmetry', 'cancel', 'trace'])
    const d = new TraceClient()
    const optimize = d.optimize('<svg/>')
    void trace(d)
    expect(kinds(made[1])).toEqual(['optimize'])
    made[1].reply({ type: 'optimized', id: 1, svg: '<svg/>' })
    expect(await optimize).toMatchObject({ type: 'optimized' })
  })

  it('a trace stops a running Detail area, and a newer area the older one', async () => {
    const c = new TraceClient()
    const area = c.detail(px, 1, 1, options)
    void trace(c)
    expect(await area).toBeNull()
    expect(kinds(made[0])).toEqual(['trace', 'cancel'])
    made[0].reply({ type: 'cancelled', id: 1 })
    made[0].reply({ type: 'error', id: 2, message: 'x' })
    const older = c.detail(px, 1, 1, options)
    void c.detail(px, 1, 1, options)
    expect(await older).toBeNull()
    expect(kinds(made[0]).slice(-2)).toEqual(['trace', 'cancel'])
  })

  it('replaces a worker that hasn’t stopped within STOP_GRACE of starting the trace', async () => {
    vi.useFakeTimers()
    try {
      const c = new TraceClient()
      void trace(c)
      made[0].reply({ type: 'started', id: 1 })
      const second = trace(c)
      vi.advanceTimersByTime(STOP_GRACE - 1)
      expect(made[0].terminated).toBe(false)
      vi.advanceTimersByTime(1)
      expect(made[0].terminated).toBe(true)
      expect(kinds(made[1])).toEqual(['trace'])
      // The old worker's answer, if one still comes, settles nothing.
      made[0].reply({ type: 'traced', id: 1, svg: '', ms: 0, smoothed: false, shaded: false })
      made[1].reply({ type: 'error', id: made[1].posted[0].id, message: 'x' })
      expect(await second).toMatchObject({ id: made[1].posted[0].id })
    } finally {
      vi.useRealTimers()
    }
  })

  it('counts the grace from when the worker starts the trace, not from the cancel: a fresh worker may still be loading', () => {
    vi.useFakeTimers()
    try {
      const c = new TraceClient()
      void trace(c)
      void trace(c) // stops the first before the worker has said it started it
      vi.advanceTimersByTime(10 * STOP_GRACE)
      expect(made[0].terminated).toBe(false)
      // A started message for anything but the trace running counts for nothing.
      made[0].reply({ type: 'started', id: 7 })
      vi.advanceTimersByTime(STOP_GRACE)
      expect(made[0].terminated).toBe(false)
      made[0].reply({ type: 'started', id: 1 })
      vi.advanceTimersByTime(STOP_GRACE - 1)
      expect(made[0].terminated).toBe(false)
      // Stopped in time: the newer trace starts on the same worker, and nothing is replaced later.
      made[0].reply({ type: 'cancelled', id: 1 })
      expect(kinds(made[0])).toEqual(['trace', 'cancel', 'trace'])
      vi.advanceTimersByTime(10 * STOP_GRACE)
      expect(made[0].terminated).toBe(false)
      expect(made).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('copies the pixels only when a request starts, not while it waits (#370)', () => {
    const c = new TraceClient()
    const copies = () => (pixels.slice as ReturnType<typeof vi.fn>).mock.calls.length
    const pixels = new Uint8ClampedArray(4)
    pixels.slice = vi.fn(() => new Uint8ClampedArray(4))
    void c.optimize('<svg/>') // keeps the worker busy
    for (let k = 0; k < 5; k++) void c.trace(pixels, 1, 1, options)
    expect(copies()).toBe(0)
    made[0].reply({ type: 'optimized', id: 1, svg: '' })
    expect(copies()).toBe(1)
  })

  it('runs traces before optimizes', () => {
    const c = new TraceClient()
    void c.blur(px, 1, 1) // in flight
    void c.optimize('<svg/>')
    void trace(c)
    made[0].reply({ type: 'error', id: made[0].posted[0].id, message: 'x' })
    expect(kinds(made[0])).toEqual(['blur', 'trace'])
  })

  it('dispose resolves the in-flight and every waiting request with null, and clears the queue', async () => {
    const c = new TraceClient()
    const inFlight = trace(c)
    const waitingOptimize = c.optimize('<svg/>')
    const waitingSymmetry = c.symmetry(px, 1, 1)
    c.dispose()
    expect(await Promise.all([inFlight, waitingOptimize, waitingSymmetry])).toEqual([null, null, null])
    expect(made[0].terminated).toBe(true)
    // A fresh worker gets only what is asked after the dispose, not the stale queue.
    const fresh = trace(c)
    expect(made).toHaveLength(2)
    expect(kinds(made[1])).toEqual(['trace'])
    made[1].reply({ type: 'error', id: made[1].posted[0].id, message: 'z' })
    expect(await fresh).not.toBeNull()
  })

  it('answers a worker error with an error response, and the queued request goes to a new worker', async () => {
    const c = new TraceClient()
    const failed = trace(c)
    const queued = c.optimize('<svg/>')
    made[0].fail('out of memory')
    expect(await failed).toMatchObject({ type: 'error', message: 'out of memory' })
    expect(made[0].terminated).toBe(true)
    expect(made).toHaveLength(2)
    expect(kinds(made[1])).toEqual(['optimize'])
    made[1].reply({ type: 'error', id: made[1].posted[0].id, message: 'q' })
    expect(await queued).not.toBeNull()
  })

  it('names the failure when the worker gives no message', async () => {
    const c = new TraceClient()
    const p = trace(c)
    made[0].fail('')
    expect(await p).toMatchObject({ type: 'error', message: 'The tracing worker failed to start.' })
  })
})
