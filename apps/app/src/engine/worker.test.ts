// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkerRequest, WorkerResponse } from './worker'

// The trace, stubbed: it runs until the test finishes it, or until its signal aborts, when it rejects as
// traceAsync does at its next pause.
const traces: { signal?: AbortSignal; finish: () => void }[] = []
vi.mock('./run', () => ({
  runTraceAsync: (_px: Uint8Array, _w: number, _h: number, _o: unknown, signal?: AbortSignal) =>
    new Promise((resolve, reject) => {
      const finish = () => resolve({ svg: '<svg/>', smoothed: false, shaded: false })
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('The trace was aborted.'), { name: 'AbortError' })))
      traces.push({ signal, finish })
    }),
}))

// The worker's global scope, as far as worker.ts uses it.
const scope = { onmessage: null as ((e: { data: WorkerRequest }) => Promise<void>) | null, postMessage: vi.fn<(m: WorkerResponse) => void>() }
const send = (data: WorkerRequest) => scope.onmessage!({ data })
const posted = () => scope.postMessage.mock.calls.map(([m]) => m)
const trace = (id: number): WorkerRequest => ({ type: 'trace', id, rgba: new ArrayBuffer(4), width: 1, height: 1, options: {} as never })

beforeAll(async () => {
  vi.stubGlobal('self', scope)
  await import('./worker')
})
afterAll(() => vi.unstubAllGlobals())
beforeEach(() => {
  traces.length = 0
  scope.postMessage.mockClear()
})

describe('the worker stops a trace on cancel (#371)', () => {
  it('answers a cancelled trace with exactly one cancelled', async () => {
    const done = send(trace(1))
    expect(traces).toHaveLength(1)
    await send({ type: 'cancel', id: 1 })
    expect(traces[0].signal?.aborted).toBe(true)
    await done
    // A second cancel for it finds nothing running.
    await send({ type: 'cancel', id: 1 })
    expect(posted()).toEqual([
      { type: 'started', id: 1 },
      { type: 'cancelled', id: 1 },
    ])
  })

  it('posts nothing for a cancel that comes after the trace finished', async () => {
    const done = send(trace(2))
    traces[0].finish()
    await done
    await send({ type: 'cancel', id: 2 })
    expect(posted()).toHaveLength(2)
    expect(posted()[1]).toMatchObject({ type: 'traced', id: 2, svg: '<svg/>' })
    expect(traces[0].signal?.aborted).toBe(false)
  })

  it('stops only the trace it names', async () => {
    const first = send(trace(3))
    const second = send(trace(4))
    await send({ type: 'cancel', id: 3 })
    await first
    traces[1].finish()
    await second
    expect(posted().filter((m) => m.type !== 'started')).toEqual([{ type: 'cancelled', id: 3 }, expect.objectContaining({ type: 'traced', id: 4 })])
  })
})
