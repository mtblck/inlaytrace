/**
 * Invariants on a photo enlarged smoothly: no overlap, nested or tiled (#375).
 * The checker and the overview are in invariants.testkit.ts.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { trace, type PresetName } from './index'

import { coverage, enlarged, expectNested, expectTiled, FIXTURES } from './invariants.testkit'

describe('coverage and overlap', () => {
  // #375: chains drawn as their pixels, the last resort where they cross, still crossed where a junction had been
  // moved off its pixel corner: chelsea enlarged smoothly to 640 px overlapped by 12 px² in Illustration.
  it.each(['logo', 'illustration'] as PresetName[])('chelsea enlarged smoothly, %s: no overlap, nested or tiled', (preset) => {
    const img = enlarged(join(FIXTURES, 'photos/chelsea.jpg'), 640)
    const nested = coverage(trace(img, { preset }))
    expect(nested.gapAt).toEqual([])
    expectNested(nested)
    const tiled = coverage(trace(img, { preset, shapes: 'tiled' }))
    expect(tiled.gapAt).toEqual([])
    expectTiled(tiled)
  })

})
