import { describe, expect, it } from 'vitest'
import { checkOf, MANY_SHAPES, shapesIn, toCheck } from './setCheck'
import { setItem } from './imageSet'
import { retrace } from '../make/setCards'
import { settingsFor } from '../engine/presets'

const png = (name: string) => new File(['x'], name, { type: 'image/png' })

describe('Check this', () => {
  it('marks a photo traced in a look made for flat art, not in Poster or Illustration', () => {
    expect(checkOf(40, 'photo', 'logo')).toMatch(/looks like a photo/)
    expect(checkOf(40, 'photo', 'lineart')).toMatch(/looks like a photo/)
    // Centerline (the Pen plotter's) and Pixel art are picked for what they do to any image.
    expect(checkOf(40, 'photo', 'centerline')).toBeNull()
    expect(checkOf(40, 'photo', 'pixel')).toBeNull()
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
  it('lists the ticked images to check with why, thin parts only while a card that cuts is picked, in the set’s order', () => {
    const a = { ...setItem(png('a.png'), 'a'), check: 'looks like a photo: Poster may suit it better' }
    const b = { ...setItem(png('b.png'), 'b'), thin: 3, title: 'Sign' }
    const c = { ...setItem(png('c.png'), 'c'), check: 'x', out: true }
    const d = { ...setItem(png('d.png'), 'd'), thin: 1, check: 'y' }
    expect(toCheck([a, b, c, d], false)).toEqual([
      { key: 'a', name: 'a.png', why: 'looks like a photo: Poster may suit it better' },
      { key: 'd', name: 'd.png', why: 'y' },
    ])
    expect(toCheck([a, b, c, d, setItem(png('e.png'), 'e')], true)).toEqual([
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
