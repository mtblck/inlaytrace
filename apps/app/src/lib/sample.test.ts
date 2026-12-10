import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findUse } from './uses'
import { BADGE, guessWith, isSample, SAMPLE_NAME, sampleNamed, SAMPLES } from './sample'
import { FINE_BY_DEFAULT } from './guide'

describe('samples', () => {
  it('counts every sample, and only samples, as a sample (kept out of "traced")', () => {
    for (const s of [...SAMPLES, BADGE]) expect(isSample(s.name)).toBe(true)
    expect(isSample(SAMPLE_NAME)).toBe(true)
    expect(isSample('cardinal')).toBe(false)
    expect(isSample('my-logo')).toBe(false)
  })

  it('has four images, each with its full size and thumbnail in public/samples', () => {
    expect(SAMPLES).toHaveLength(4)
    expect(new Set(SAMPLES.map((s) => s.name)).size).toBe(4)
    const pub = join(__dirname, '../../public')
    for (const s of SAMPLES) {
      for (const url of [s.src!, s.thumb!]) expect(existsSync(join(pub, url.replace(/^\/app\//, '').replace(/^\//, '')))).toBe(true)
    }
  })

  it("makes a sample's own look the guide's guess, with a job still having its say", () => {
    expect(guessWith(null, undefined)).toBeUndefined()
    const job = findUse('cricut')!.look
    expect(guessWith(null, job)).toBe(job)
    expect(guessWith('illustration')!('logo')).toBe('illustration')
    // Cutting vinyl wants flat colors, except for a photo.
    expect(guessWith('illustration', job)!('photo')).toBe('logo')
    expect(guessWith('photo', job)!('logo')).toBe('photo')
  })

  it('finds a sample by the name it opens as, and nothing else', () => {
    for (const s of SAMPLES) expect(sampleNamed(s.name)).toBe(s)
    expect(sampleNamed(SAMPLE_NAME)).toBeUndefined()
    expect(sampleNamed('pumpkin-patch')).toBeUndefined()
    expect(sampleNamed(null)).toBeUndefined()
  })

  it('opens the pumpkin poster in Outline art with Trace at 2× and text on, since Outline art starts at 1× (its 1.2 px eyes are lost there)', () => {
    const pumpkin = sampleNamed('sample-pumpkin-patch')!
    expect(pumpkin.look).toBe('outline')
    expect(FINE_BY_DEFAULT.has(pumpkin.look)).toBe(false)
    expect(pumpkin.settings).toEqual({ recogniseText: true, fineDetail: true })
    // No other sample sets its own 2×: the rest follow their look.
    for (const s of SAMPLES.filter((x) => x !== pumpkin)) expect(s.settings?.fineDetail).toBeUndefined()
  })
})
