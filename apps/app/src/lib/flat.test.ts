import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Doc } from './doc'
import { flatDoc, flatDrawing } from './flat'
import { ExportError } from './save'

const flatten = vi.hoisted(() => vi.fn())
vi.mock('./maskFlat', () => ({ flatten }))

const plain: Doc = { width: 100, height: 100, paths: [{ id: 'p1', d: 'M0 0H50V50H0Z', fill: '#aa1111' }], groups: {} } as unknown as Doc
const masked = { ...plain, paths: [{ ...plain.paths[0], group: 'g1' }, { ...plain.paths[0], id: 'p2', group: 'g1', mask: 'g1' }], groups: { g1: {} } } as Doc
const drawing = (doc: Doc) => ({ doc, svg: 'before', optimized: 'before', edits: { inks: { recolor: {}, removed: [] } } }) as unknown as Parameters<typeof flatDrawing>[0]

describe('a drawing with its clip masks worked in', () => {
  afterEach(() => flatten.mockReset())

  it('is the same one when it has none, with nothing loaded', async () => {
    const d = drawing(plain)
    expect(await flatDrawing(d)).toBe(d)
    expect(flatten).not.toHaveBeenCalled()
  })

  it('is written again from the cropped shapes', async () => {
    flatten.mockResolvedValue(plain)
    const out = await flatDrawing(drawing(masked), true)
    expect(flatten).toHaveBeenCalledWith(masked, true)
    expect(out.doc).toBe(plain)
    expect(out.svg).toContain('#aa1111')
    expect(out.optimized).toBeNull()
  })

  it('says why when the cropping code doesn’t load', async () => {
    flatten.mockRejectedValue(new Error('network'))
    await expect(flatDoc(masked)).rejects.toThrow(ExportError)
  })
})
