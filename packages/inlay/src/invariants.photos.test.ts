/**
 * Invariants on photos at 640 px: no gaps, nested or tiled (#355, #381).
 * The checker and the overview are in invariants.testkit.ts.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { trace, type PresetName } from './index'

import { coverage, CUT, expectNested, expectTiled, FILLED, FIXTURES, photo, SLOW } from './invariants.testkit'

describe('coverage and overlap', () => {
  // #355: Logo moved a junction off the bottom edge of the rocket photo at 640 px, leaving 80 px² there in no shape.
  it('a photo, Logo: the edge stays covered', () => {
    const img = photo(join(FIXTURES, 'photos/rocket.jpg'), 640)
    expect([img.width, img.height]).toEqual([640, 427])
    const nested = coverage(trace(img, { preset: 'logo' }))
    expect(nested.gapAt).toEqual([])
    expectNested(nested)
    const tiled = coverage(trace(img, { preset: 'logo', shapes: 'tiled' }))
    expect(tiled.gapAt).toEqual([])
    expectTiled(tiled)
  })

  // #381: a chain along the image's edge turning a corner a pixel or three from its end was fitted round the corner,
  // which no shape then covered (chelsea's bottom-left in every cut-out preset; Poster on all three photos). CI runs
  // chelsea in Logo and Poster, INLAY_SLOW every photo in every filled preset.
  const PHOTOS = SLOW ? ['chelsea', 'coffee', 'rocket'] : ['chelsea']
  describe.each(PHOTOS)('photo %s at 640 px', (name) => {
    const img = photo(join(FIXTURES, `photos/${name}.jpg`), 640)
    it.each(SLOW ? FILLED : (['logo', 'poster'] as PresetName[]))('%s: no gaps; cut out, nested or tiled', (preset) => {
      const c = coverage(trace(img, { preset }))
      expect(c.gapAt).toEqual([])
      if (CUT.includes(preset)) {
        expectNested(c)
        const tiled = coverage(trace(img, { preset, shapes: 'tiled' }))
        expect(tiled.gapAt).toEqual([])
        expectTiled(tiled)
      }
    })
  })

})
