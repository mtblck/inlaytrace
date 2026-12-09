import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TraceClient } from './client'
import { TracePool } from './pool'
import { settingsFor } from './presets'
import { moves as movesFrom } from './targetSize'
import type { WorkerRequest } from './worker'

// A stand-in for the tracing worker: `answer` decides what each request gets.
type Answer = (req: WorkerRequest, worker: FakeWorker) => void
let answer: Answer
let made: FakeWorker[]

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
    setTimeout(() => !this.terminated && answer(req, this), 1)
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

const measured = { bytes: 100, error: 1, fills: 6 }
const ok: Answer = (req, worker) => worker.reply({ type: 'candidate', id: req.id, measured })
const candidates = () => made.reduce((n, w) => n + w.posted.filter((r) => r.type === 'candidate').length, 0)
const px = new Uint8ClampedArray(4 * 4 * 4)
const from = settingsFor('logo')

beforeEach(() => {
  made = []
  answer = ok
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => vi.unstubAllGlobals())

describe('trace pool', () => {
  it('ends the search with the error when one candidate fails, and hands out no more', async () => {
    // The start answers; in the next step (several moves) the first fails fast.
    let n = 0
    answer = (req, worker) => {
      n++
      if (n === 1) ok(req, worker)
      else if (n === 2) worker.reply({ type: 'error', id: req.id, message: 'out of memory' })
      else setTimeout(() => ok(req, worker), 5)
    }
    const moves = movesFrom(from, true, measured.fills).length
    const pool = new TracePool(2)
    const r = await pool.fitSize(px, 4, 4, from, 1, () => {})
    expect(r).toEqual({ type: 'error', message: 'out of memory' })
    expect(candidates()).toBe(3) // the start, the failed move and the one already running
    expect(moves).toBeGreaterThan(2) // so some were never handed out
  })

  it('returns null when disposed mid-search, and takes no more candidates', async () => {
    const pool = new TracePool(2)
    // The start answers; the moves never do, so dispose has to end it.
    answer = (req, worker) => candidates() === 1 && ok(req, worker)
    const search = pool.fitSize(px, 4, 4, from, 1, () => {})
    await new Promise((r) => setTimeout(r, 10))
    expect(candidates()).toBe(3)
    pool.dispose()
    expect(await search).toBeNull()
    expect(candidates()).toBe(3)
    expect(made.every((w) => w.terminated)).toBe(true)
  })

  it('finds settings when every candidate answers', async () => {
    const r = await new TracePool(2).fitSize(px, 4, 4, from, 1000, () => {})
    expect(r?.type).toBe('sized')
  })
})

describe('trace client', () => {
  it('replaces a worker that failed, for the next request', async () => {
    answer = (_req, worker) => worker.fail('crashed')
    const client = new TraceClient()
    expect(await client.candidate(px, 4, 4, from)).toMatchObject({ type: 'error', message: 'crashed' })
    expect(made[0].terminated).toBe(true)
    answer = ok
    expect(await client.candidate(px, 4, 4, from)).toMatchObject({ type: 'candidate', measured })
    expect(made).toHaveLength(2)
  })
})
