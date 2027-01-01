import { describe, expect, it } from 'vitest'
import { countSet, neighbor, setItem, type SetItem } from './imageSet'
import { planAdd, SET_LIMIT } from './setAdd'
import { isSvgFile } from './fileKind'

const png = (name: string) => new File(['x'], name, { type: 'image/png' })

describe('adding to a set', () => {
  it('takes images and says nothing when nothing is left out', () => {
    const got = planAdd([png('a.png'), png('b.png')], 0)
    expect(got.taken.map((f) => f.name)).toEqual(['a.png', 'b.png'])
    expect(got.note).toBeNull()
  })
  it('leaves out SVGs and files that are not images, saying why', () => {
    const got = planAdd([png('a.png'), new File(['<svg/>'], 'b.svg', { type: '' }), new File(['x'], 'notes.txt', { type: 'text/plain' })], 0)
    expect(got.taken.map((f) => f.name)).toEqual(['a.png'])
    expect(got.note).toBe('2 files were left out: SVGs are already vectors: open one on its own to edit it; only images can be traced.')
  })
  it('stops at the limit, counting what the set holds', () => {
    const got = planAdd([png('a.png'), png('b.png'), png('c.png')], SET_LIMIT - 1)
    expect(got.taken).toHaveLength(1)
    expect(got.note).toBe(`2 files were left out: a set holds up to ${SET_LIMIT} images.`)
  })
})

describe('the set’s images', () => {
  it('hands the screen to the next image, or the one before the last', () => {
    const items = ['a', 'b', 'c'].map((k) => setItem(png(`${k}.png`), k))
    expect(neighbor(items, 'a')?.key).toBe('b')
    expect(neighbor(items, 'c')?.key).toBe('b')
    expect(neighbor(items, 'x')).toBeUndefined()
  })
  it('knows an SVG by its type or its ending', () => {
    expect(isSvgFile(new Blob([''], { type: '' }), 'a.SVG')).toBe(true)
    expect(isSvgFile(new Blob([''], { type: 'image/svg+xml' }), 'a')).toBe(true)
    expect(isSvgFile(new Blob([''], { type: 'image/png' }), 'a.png')).toBe(false)
  })
})

describe('what the strip counts', () => {
  const item = (key: string, state: SetItem['state'], more: Partial<SetItem> = {}): SetItem => ({ ...setItem(png(`${key}.png`), key), state, ...(state === 'done' ? { trace: '<svg/>' } : {}), ...more })
  it('waits for and zips only ticked images, but says all that still trace', () => {
    const items = [item('a', 'done'), item('b', 'tracing', { out: true }), item('c', 'done', { out: true }), item('d', 'waiting'), item('e', 'failed')]
    expect(countSet(items, 'a', { ready: true, broken: false })).toEqual({ waiting: 1, tracing: 2, failed: 1, zipped: 1 })
  })
  it('counts the image on screen as it is now, unless it’s unticked', () => {
    const items = [item('a', 'done'), item('b', 'done')]
    expect(countSet(items, 'a', { ready: false, broken: false })).toEqual({ waiting: 1, tracing: 1, failed: 0, zipped: 1 })
    expect(countSet([{ ...items[0], out: true }, items[1]], 'a', { ready: false, broken: false })).toEqual({ waiting: 0, tracing: 1, failed: 0, zipped: 1 })
    expect(countSet(items, 'a', { ready: false, broken: true })).toEqual({ waiting: 0, tracing: 0, failed: 1, zipped: 1 })
  })
})
