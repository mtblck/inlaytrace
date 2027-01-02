import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportError } from './exportSvg'
import type { Drawing } from './exportSvg'

/** A stand-in for the export worker: records what the page sends, and answers as the test says. */
class FakeWorker {
  static made: FakeWorker[] = []
  sent: Record<string, unknown>[] = []
  terminated = false
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e: { message: string; preventDefault: () => void }) => void) | null = null
  constructor() {
    FakeWorker.made.push(this)
  }
  postMessage(m: Record<string, unknown>) {
    this.sent.push(m)
  }
  terminate() {
    this.terminated = true
  }
  say(data: unknown) {
    this.onmessage!({ data })
  }
  fail() {
    this.onerror!({ message: 'failed', preventDefault: () => {} })
  }
}

const optimizeSvg = vi.fn<(svg: string) => Promise<string>>()
vi.mock('./save', async (real) => ({ ...(await real<typeof import('./save')>()), optimizeSvg: (svg: string) => optimizeSvg(svg) }))

const drawing = { name: 'badge', doc: { width: 1, height: 1, paths: [] } } as unknown as Drawing
const load = async () => (await import('./exportsClient')).offThread
const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  vi.resetModules()
  FakeWorker.made = []
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => vi.unstubAllGlobals())

describe('export worker client', () => {
  it('asks once the worker is ready, and hands back the file', async () => {
    const offThread = await load()
    const ready = offThread()
    const w = FakeWorker.made[0]
    w.say({ ready: true })
    const file = (await ready).pdfFile(drawing)
    await tick()
    expect(w.sent[0]).toMatchObject({ kind: 'pdfFile', args: [drawing] })
    const blob = new Blob(['%PDF'])
    w.say({ id: w.sent[0].id, file: { blob, name: 'badge.pdf' } })
    await expect(file).resolves.toEqual({ blob, name: 'badge.pdf' })
  })

  it('keeps an ExportError an ExportError, and anything else a plain error', async () => {
    const offThread = await load()
    const ready = offThread()
    const w = FakeWorker.made[0]
    w.say({ ready: true })
    const f = await ready
    const a = f.objectsZip(drawing)
    const b = f.dxfFile(drawing)
    await tick()
    w.say({ id: w.sent[0].id, error: 'Nothing to export', exportError: true })
    w.say({ id: w.sent[1].id, error: 'boom', exportError: false })
    await expect(a).rejects.toThrow(ExportError)
    await expect(a).rejects.toThrow('Nothing to export')
    await expect(b).rejects.not.toBeInstanceOf(ExportError)
  })

  it('says a worker that never loaded didn’t load, and starts a new one at the next ask', async () => {
    const offThread = await load()
    const first = offThread()
    FakeWorker.made[0].fail()
    await expect(first).rejects.toThrow(/didn’t load/)
    await expect(first).rejects.toBeInstanceOf(ExportError)
    expect(FakeWorker.made[0].terminated).toBe(true)
    void offThread().catch(() => {})
    expect(FakeWorker.made).toHaveLength(2)
  })

  it('fails the files a crashed worker was making, saying so', async () => {
    const offThread = await load()
    const ready = offThread()
    const w = FakeWorker.made[0]
    w.say({ ready: true })
    const file = (await ready).layersZip(drawing)
    await tick()
    w.fail()
    await expect(file).rejects.toThrow('the export stopped unexpectedly')
    await expect(file).rejects.toBeInstanceOf(ExportError)
  })

  it('optimizes an SVG for the worker, answering null when it can’t be', async () => {
    const offThread = await load()
    void offThread()
    const w = FakeWorker.made[0]
    optimizeSvg.mockResolvedValueOnce('<svg small/>').mockRejectedValueOnce(new ExportError('no'))
    w.say({ optimize: '<svg big/>', svgId: 7 })
    w.say({ optimize: '<svg bad/>', svgId: 8 })
    await tick()
    expect(w.sent).toContainEqual({ svgId: 7, svg: '<svg small/>' })
    expect(w.sent).toContainEqual({ svgId: 8, svg: null })
  })
})
