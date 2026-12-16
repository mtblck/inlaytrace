import { describe, expect, it } from 'vitest'
import { addStop, angleOf, baked, colorAt, colorStop, defaultGradient, lineOf, moveStop, removeStop, reversed, withAngle, withLine, withType } from './gradientEdit'
import type { Gradient } from './svg'

const g: Gradient = { type: 'linear', x1: 0, y1: 0, x2: 10, y2: 0, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }] }

describe('editing a gradient', () => {
  it('reads and sets its line, folding a moved shape’s matrix in', () => {
    const moved: Gradient = { ...g, transform: [2, 0, 0, 2, 5, 5] }
    expect(lineOf(moved)).toEqual({ a: { x: 5, y: 5 }, b: { x: 25, y: 5 } })
    expect(baked(moved)).toMatchObject({ x1: 5, y1: 5, x2: 25, y2: 5 })
    expect(baked(moved).transform).toBeUndefined()
    expect(withLine(g, { x: 1, y: 1 }, { x: 1, y: 1 })).toBe(g) // no length: left alone
  })

  it('reads and sets its angle, turning the line about its middle', () => {
    expect(angleOf(g)).toBe(0)
    const down = withAngle(g, 90)
    expect(down).toMatchObject({ x1: 5, y1: -5, x2: 5, y2: 5 })
    expect(angleOf(down)).toBe(90)
    expect(angleOf(withAngle(g, 225))).toBe(225)
  })

  it('turns radial and back along the same line', () => {
    const r = withType(g, 'radial')
    expect(r).toMatchObject({ type: 'radial', cx: 0, cy: 0, r: 10 })
    expect(withType(r, 'linear')).toMatchObject({ type: 'linear', x1: 0, y1: 0, x2: 10, y2: 0 })
  })

  it('adds a stop in the color already there, moves it between its neighbors, recolors and removes it', () => {
    const { gradient, index } = addStop(g, 0.5)
    expect(index).toBe(1)
    expect(gradient.stops[1]).toEqual({ offset: 0.5, color: '#808080' })
    expect(colorAt(gradient, 0.25)).toBe('#404040')
    expect(moveStop(gradient, 1, 2).stops[1].offset).toBe(1)
    expect(moveStop(gradient, 2, 0.2).stops[2].offset).toBe(0.5)
    expect(colorStop(gradient, 1, '#F00').stops[1].color).toBe('#ff0000')
    expect(colorStop(gradient, 1, 'red"/>')).toBe(gradient)
    expect(removeStop(gradient, 1).stops).toHaveLength(2)
    expect(removeStop(g, 0)).toBe(g) // two at least
    expect(reversed(gradient).stops.map((s) => s.color)).toEqual(['#ffffff', '#808080', '#000000'])
  })

  it('stops at 16 stops', () => {
    let many: Gradient = g
    for (let i = 1; i < 30; i++) many = addStop(many, i / 30).gradient
    expect(many.stops).toHaveLength(16)
  })

  it('starts a flat shape off with its own color fading across its width', () => {
    const d = defaultGradient({ x: 10, y: 20, w: 40, h: 10 }, '#203b4e')!
    expect(d).toMatchObject({ type: 'linear', x1: 10, y1: 25, x2: 50, y2: 25 })
    expect(d.stops[0].color).toBe('#203b4e')
    expect(d.stops[1].color).not.toBe('#203b4e')
  })
})
