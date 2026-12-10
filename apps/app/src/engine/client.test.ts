import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TraceClient } from './client'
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

  it('keeps one waiting request per channel: a newer one supersedes it with null', async () => {
    const c = new TraceClient()
    const first = trace(c) // in flight
    const second = trace(c) // waiting
    const third = trace(c) // replaces the second
    expect(await second).toBeNull()
    made[0].reply({ type: 'error', id: made[0].posted[0].id, message: 'x' })
    expect(await first).not.toBeNull()
    // The worker starts only the latest.
    expect(made[0].posted).toHaveLength(2)
    made[0].reply({ type: 'error', id: made[0].posted[1].id, message: 'y' })
    expect(await third).toMatchObject({ id: made[0].posted[1].id })
  })

  it('runs traces before optimizes', () => {
    const c = new TraceClient()
    void c.symmetry(px, 1, 1) // in flight
    void c.optimize('<svg/>')
    void trace(c)
    made[0].reply({ type: 'error', id: made[0].posted[0].id, message: 'x' })
    expect(kinds(made[0])).toEqual(['symmetry', 'trace'])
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
