import { describe, expect, it } from 'vitest'
import { doneTo, stepOf, stepsFor } from './steps'

describe('steps', () => {
  it('an image has three steps, an opened SVG two', () => {
    expect(stepsFor(true)).toEqual(['clean', 'trace', 'sticker'])
    expect(stepsFor(false)).toEqual(['trace', 'sticker'])
  })
  it('Edit shapes sits over the step it came from, or Look', () => {
    expect(stepOf('edit', 'sticker', stepsFor(true))).toBe('sticker')
    expect(stepOf('sticker', 'trace', stepsFor(true))).toBe('sticker')
    expect(stepOf('edit', 'clean', stepsFor(false))).toBe('trace')
  })
  it('Done editing goes back, but never to Image', () => {
    expect(doneTo('sticker', stepsFor(true))).toBe('sticker')
    expect(doneTo('clean', stepsFor(true))).toBe('trace')
  })
})
