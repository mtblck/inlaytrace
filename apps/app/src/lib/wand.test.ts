import { describe, expect, it } from 'vitest'
import { nearColor, similarShapes } from './wand'

describe('the Magic wand', () => {
  it('goes by the channel that’s furthest off', () => {
    expect(nearColor('#102030', '#302010', 32)).toBe(true)
    expect(nearColor('#102030', '#312030', 32)).toBe(false)
    expect(nearColor('#000000', '#ffffff', 255)).toBe(true)
  })

  it('never picks a clip mask by its color, and a mask clicked picks only itself', () => {
    const shapes = [{ id: 'a', fill: '#c8c8c8' }, { id: 'mask', fill: '#c8c8c8', mask: 'g1' }, { id: 'b', fill: '#c0c0c0' }]
    expect(similarShapes(shapes, 'a', 32)).toEqual(['a', 'b'])
    expect(similarShapes(shapes, 'mask', 32)).toEqual(['mask'])
    expect(similarShapes(shapes, 'gone', 32)).toEqual([])
  })
})
