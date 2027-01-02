import { describe, expect, it } from 'vitest'
import { againOn } from './again'
import { apply, rotateAbout, scaleFromHandle, translate, type Affine } from './transform'

const box = { x: 0, y: 0, w: 20, h: 10 }
const other = { x: 100, y: 50, w: 40, h: 40 }
const by = (m: Affine, ids = ['b']) => {
  const c = againOn({ by: m, ids: ['a'], box }, ids, ids[0] === 'a' ? box : other)
  return c.kind === 'transform' ? c.by : null
}

describe('Transform Again', () => {
  it('is the very same transform on the same shapes, and a move on any', () => {
    const turn = rotateAbout({ x: 10, y: 5 }, 30)
    expect(by(turn, ['a'])).toBe(turn)
    expect(by(translate(5, 3))).toEqual(translate(5, 3))
  })
  it('turns other shapes about their own middle', () => {
    const at = apply(by(rotateAbout({ x: 10, y: 5 }, 30))!, { x: 120, y: 70 })
    expect([at.x, at.y].map((n) => +n.toFixed(6))).toEqual([120, 70])
  })
  it('turns them about their middle after a flat line’s turn too', () => {
    const c = againOn({ by: rotateAbout({ x: 20, y: 10 }, 90), ids: ['a'], box: { x: 0, y: 10, w: 40, h: 0 } }, ['b'], other)
    expect(c.kind === 'transform' && apply(c.by, { x: 120, y: 70 })).toEqual({ x: 120, y: 70 })
  })
  it('scales other shapes from the corner that stayed put', () => {
    const m = by(scaleFromHandle(box, { h: 1, v: 1 }, { x: 40, y: 20 }))!
    expect([apply(m, { x: 100, y: 50 }), apply(m, { x: 140, y: 90 })]).toEqual([{ x: 100, y: 50 }, { x: 180, y: 130 }])
  })
  it('does a flip or a copy as it was', () => {
    expect(againOn({ command: { kind: 'flip', axis: 'h' } }, ['b'], other)).toEqual({ kind: 'flip', axis: 'h' })
  })
})
