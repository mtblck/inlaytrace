import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NO_INKS, type Doc } from './doc'
import type { Drawing } from './exportSvg'

/** What the worker posted, and a way to answer it as the page would. */
const posted: Record<string, unknown>[] = []
const send = (data: unknown) => (self.onmessage as (e: MessageEvent) => Promise<void>)({ data } as MessageEvent)
const original = self.postMessage
beforeAll(async () => {
  self.postMessage = vi.fn((m: Record<string, unknown>) => {
    posted.push(m)
    // The page answers an SVG to optimize; this one hands it back as it is.
    if (typeof m.optimize === 'string') queueMicrotask(() => void send({ svgId: m.svgId, svg: m.optimize }))
  }) as typeof self.postMessage
  await import('./exportsWorker')
})
afterAll(() => {
  self.postMessage = original
})

const doc: Doc = { width: 100, height: 50, paths: [{ id: 'a', fill: '#ff0000', d: 'M10 10L30 10L30 40L10 40Z' }, { id: 'b', fill: '#0000ff', d: 'M60 10L90 10L90 40L60 40Z' }] }
const drawing: Drawing = {
  name: 'badge',
  doc,
  edits: { inks: NO_INKS, background: null },
  sticker: null,
  size: { width: 200, height: 100, unit: 'px' },
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path fill="#ff0000" d="M10 10h20v30H10z"/></svg>',
  optimized: null,
}
const answer = async (id: number) => {
  await vi.waitFor(() => expect(posted.some((m) => m.id === id)).toBe(true))
  return posted.find((m) => m.id === id)!
}

describe('export worker', () => {
  it('says it is ready', () => {
    expect(posted[0]).toEqual({ ready: true })
  })

  it('makes a file, asking the page to optimize each SVG', async () => {
    await send({ id: 1, kind: 'objectsZip', args: [drawing] })
    const m = await answer(1)
    expect(m.error).toBeUndefined()
    expect((m.file as { name: string }).name).toBe('badge-objects.zip')
    expect(posted.filter((p) => 'optimize' in p).length).toBeGreaterThan(0)
  })

  it('says why a file could not be made, and whether it is for the person', async () => {
    // Only the background: nothing to put in an objects zip.
    await send({ id: 2, kind: 'objectsZip', args: [{ ...drawing, doc: { ...doc, paths: [{ id: 'bg', fill: '#ffffff', d: 'M0 0L100 0L100 50L0 50Z' }] } }] })
    const m = await answer(2)
    expect(m.file).toBeUndefined()
    expect(m.error).toMatch('Nothing to export')
    expect(m.exportError).toBe(true)
  })

  it('makes only the formats it is for', async () => {
    await send({ id: 3, kind: 'save', args: [] })
    expect((await answer(3)).error).toMatch(/not made here/)
  })
})
