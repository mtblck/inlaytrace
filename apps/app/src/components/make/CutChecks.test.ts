import { describe, expect, it } from 'vitest'
import { thinNote } from './CutChecks'

describe('the thin-part note', () => {
  it('says what the check found, or why it has nothing to say', () => {
    expect(thinNote(null, 0, { laser: true })).toMatch(/^Off/)
    expect(thinNote(null, 0.5, { laser: true })).toMatch(/^Checking/)
    expect(thinNote('failed', 0.5, { laser: true })).toMatch(/couldn’t run/)
    expect(thinNote({ parts: 0, spots: [], coarse: true }, 0.5, { laser: true })).toMatch(/too big to check/)
    expect(thinNote({ parts: 0, spots: [] }, 0.5, { laser: true })).toBe('No part is thinner than 0.5 mm at the export size.')
    expect(thinNote({ parts: 1, spots: [] }, 0.5, { laser: true })).toMatch(/^1 part is .* a laser may burn/)
    expect(thinNote({ parts: 3, spots: [] }, 0.5, { laser: false })).toMatch(/^3 parts are .* a blade may tear/)
    expect(thinNote({ parts: 200, spots: [] }, 0.5, { laser: true })).toMatch(/^200 or more/)
    expect(thinNote({ parts: 2, spots: [] }, 0.5, { laser: true, hidden: true })).toMatch(/once the preview is off/)
  })
})
