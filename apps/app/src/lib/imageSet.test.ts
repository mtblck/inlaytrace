import { describe, expect, it } from 'vitest'
import { neighbor, setItem } from './imageSet'
import { retrace } from '../make/setCards'
import { planAdd, SET_LIMIT } from './setAdd'
import { checkOf, MANY_SHAPES, shapesIn, toCheck } from './setCheck'
import { settingsFor } from '../engine/presets'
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

describe('Check this', () => {
  it('marks a photo traced in a look made for flat art, not in Poster or Illustration', () => {
    expect(checkOf(40, 'photo', 'logo')).toMatch(/looks like a photo/)
    expect(checkOf(40, 'photo', 'lineart')).toMatch(/looks like a photo/)
    expect(checkOf(40, 'photo', 'photo')).toBeNull()
    expect(checkOf(40, 'photo', 'illustration')).toBeNull()
    expect(checkOf(40, 'drawing', 'logo')).toBeNull()
  })
  it('marks far more shapes than the look should make, except where many are meant', () => {
    expect(checkOf(MANY_SHAPES + 1, null, 'logo')).toBe(`${(MANY_SHAPES + 1).toLocaleString('en-US')} shapes, which may be noise`)
    expect(checkOf(MANY_SHAPES, null, 'logo')).toBeNull()
    expect(checkOf(MANY_SHAPES * 2, null, 'photo')).toBeNull()
    expect(checkOf(MANY_SHAPES * 2, null, 'lowpoly')).toBeNull()
  })
  it('counts the shapes an SVG draws', () => {
    expect(shapesIn('<svg><path d="M0 0"/><g><path d="M1 1"/></g><pathway/></svg>')).toBe(2)
  })
  it('lists the ticked images to check with why, thin parts too, in the set’s order', () => {
    const a = { ...setItem(png('a.png'), 'a'), check: 'looks like a photo: Poster may suit it better' }
    const b = { ...setItem(png('b.png'), 'b'), thin: 3, title: 'Sign' }
    const c = { ...setItem(png('c.png'), 'c'), check: 'x', out: true }
    const d = { ...setItem(png('d.png'), 'd'), thin: 1, check: 'y' }
    expect(toCheck([a, b, c, d, setItem(png('e.png'), 'e')])).toEqual([
      { key: 'a', name: 'a.png', why: 'looks like a photo: Poster may suit it better' },
      { key: 'b', name: 'Sign', why: '3 parts too thin to cut' },
      { key: 'd', name: 'd.png', why: 'y; 1 part too thin to cut' },
    ])
  })
  it('forgets a mark when the image is traced again', () => {
    const marked = { ...setItem(png('a.png'), 'a'), check: 'x', thin: 2, out: true }
    const again = retrace(marked, settingsFor('photo'))
    expect(again.check).toBeNull()
    expect(again.thin).toBeUndefined()
    expect(again.out).toBe(true)
  })
})
