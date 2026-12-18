import { describe, expect, it } from 'vitest'
import { held, HOLD_MS, LINE_MS, TRACE_LINES, TRACE_START, traceLine } from './traceLines'

describe('the lines a running trace shows', () => {
  it('has a few for every stage the tracer reports, none ending in a mark (the canvas adds the ellipsis)', () => {
    expect(Object.keys(TRACE_LINES).sort()).toEqual(['clean', 'deblur', 'fit', 'label', 'palette', 'regions', 'shapes'])
    const all = [TRACE_START, ...Object.values(TRACE_LINES).flat()]
    expect(new Set(all).size).toBe(all.length)
    for (const line of all) {
      expect(line).toMatch(/^[A-Z]/)
      expect(line).not.toMatch(/[.…!]$/)
      expect(line.length).toBeLessThanOrEqual(50)
    }
    for (const lines of Object.values(TRACE_LINES)) expect(lines.length).toBeGreaterThanOrEqual(2)
  })

  it('starts on the opening line, then gives a stage its lines in turn and stays on the last', () => {
    expect(traceLine(null)).toBe(TRACE_START)
    expect(traceLine('palette')).toBe(TRACE_LINES.palette[0])
    expect(traceLine('palette', LINE_MS - 1)).toBe(TRACE_LINES.palette[0])
    expect(traceLine('palette', LINE_MS)).toBe(TRACE_LINES.palette[1])
    expect(traceLine('palette', 60_000)).toBe(TRACE_LINES.palette.at(-1))
    expect(traceLine('fit', -5)).toBe(TRACE_LINES.fit[0])
  })

  it('holds a line long enough to read, so quick stages are skipped, and starts afresh on a new run', () => {
    const first = held(null, 'a', 1000, 'logo')
    expect(first).toEqual({ line: 'a', at: 1000, run: 'logo' })
    expect(held(first, 'b', 1000 + HOLD_MS - 1, 'logo')).toBe(first)
    expect(held(first, 'b', 1000 + HOLD_MS, 'logo').line).toBe('b')
    expect(held(first, 'a', 99_000, 'logo')).toBe(first)
    expect(held(first, 'b', 1001, 'photo')).toEqual({ line: 'b', at: 1001, run: 'photo' })
  })
})
