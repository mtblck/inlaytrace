import { describe, expect, it } from 'vitest'
import { arrowStep, clampTo } from './crosshair'

describe('the keyboard crosshair', () => {
  it('steps 8 screen pixels an arrow, 40 with Shift', () => {
    expect(arrowStep({ key: 'ArrowLeft', shiftKey: false })).toEqual({ dx: -8, dy: 0 })
    expect(arrowStep({ key: 'ArrowDown', shiftKey: true })).toEqual({ dx: 0, dy: 40 })
  })
  it('ignores every other key', () => {
    expect(arrowStep({ key: 'Enter', shiftKey: false })).toBeNull()
    expect(arrowStep({ key: ' ', shiftKey: true })).toBeNull()
  })
  it('keeps it on the image', () => {
    expect(clampTo(-3, 10)).toBe(0)
    expect(clampTo(12, 10)).toBe(10)
    expect(clampTo(4, 10)).toBe(4)
  })
})
