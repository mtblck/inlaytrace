import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { presetById, settingsFor, toTraceOptions } from '../engine/presets'
import { speckChoices } from './guide'
import { findUse, USES } from './uses'

describe('uses (the guide set up for a job)', () => {
  it('finds a use by its ?guide= value, and none for a plain or unknown one', () => {
    expect(findUse('cricut')?.id).toBe('cricut')
    expect(findUse('')).toBeNull()
    expect(findUse(null)).toBeNull()
    expect(findUse('nonsense')).toBeNull()
  })

  it('every link the site sends here names a use the app knows', () => {
    // Tests run from the repo root (one npm workspace).
    const site = ['uses', 'articles'].map((f) => readFileSync(`apps/site/src/data/${f}.ts`, 'utf8')).join('\n')
    const named = [...site.matchAll(/guide\('([\w-]+)'\)/g)].map((m) => m[1])
    expect(named.length).toBeGreaterThan(8)
    for (const id of named) expect(findUse(id), id).not.toBeNull()
  })

  it('a plotter starts on single-line strokes whatever the guess', () => {
    const plotter = findUse('plotter')!
    for (const guess of ['logo', 'photo', 'lineart'] as const) expect(plotter.look(guess)).toBe('centerline')
  })

  it('cutting and printing keep a photo or a drawing as guessed, and flatten the rest', () => {
    for (const id of ['cricut', 'laser', 'screen-print'] as const) {
      const use = findUse(id)!
      expect(use.look('photo')).toBe('photo')
      expect(use.look('lineart')).toBe('lineart')
      expect(use.look('illustration')).toBe('logo')
    }
  })

  it('tidier specks are the guide’s own Tidier, for whichever look', () => {
    for (const preset of ['logo', 'lineart', 'photo'] as const) {
      expect(findUse('cricut')!.settings(preset).speckle).toBe(speckChoices(preset)[2].value)
      expect(speckChoices(preset)[2].value).toBeGreaterThanOrEqual(presetById(preset).defaults.speckle)
    }
  })

  it('jobs that cut, burn or print flat color never trace a gradient, even in the looks that find shading by themselves', () => {
    const jobs = USES.filter((u) => u.settings('logo').gradients === false)
    expect(jobs.map((u) => u.id)).toContain('cricut')
    for (const use of jobs)
      for (const preset of ['logo', 'photo', 'illustration'] as const) {
        expect(use.settings(preset).autoGradients).toBe(false)
        expect(toTraceOptions({ ...settingsFor(preset), ...use.settings(preset) }).gradients).toBe(false)
      }
  })

  it('a laser or a plotter gets pieces that tile; vinyl and screens keep each shape whole under what is on it', () => {
    for (const id of ['laser', 'plotter'] as const) {
      const use = findUse(id)!
      for (const preset of ['logo', 'illustration', 'outline'] as const) {
        expect(use.settings(preset).shapes, `${id} ${preset}`).toBe('tiled')
        expect(toTraceOptions({ ...settingsFor(preset), ...use.settings(preset) }).shapes).toBe('tiled')
      }
      // Looks without Tiled keep their own shapes.
      for (const preset of ['photo', 'lineart', 'centerline', 'pixel'] as const) expect(use.settings(preset).shapes, `${id} ${preset}`).toBeUndefined()
    }
    for (const id of ['cricut', 'screen-print', 'sticker', 'blurry-logo', 'logo'] as const)
      for (const preset of ['logo', 'illustration', 'outline'] as const) {
        expect(findUse(id)!.settings(preset).shapes, `${id} ${preset}`).toBeUndefined()
        expect(toTraceOptions({ ...settingsFor(preset), ...findUse(id)!.settings(preset) }).shapes).toBe('cutout')
      }
  })

  it('a stencil is two colors of tidy, tiled pieces, and a photo’s shapes cut out rather than stacked', () => {
    const stencil = findUse('stencil')!
    for (const preset of ['logo', 'illustration', 'outline'] as const) expect(stencil.settings(preset)).toMatchObject({ colors: 2, shapes: 'tiled', gradients: false })
    expect(stencil.settings('photo')).toMatchObject({ colors: 2, shapes: 'cutout' })
    expect(stencil.look('illustration')).toBe('logo')
  })

  it('a logo starts on Logo, or Line art when that is the guess, with its own settings', () => {
    const logo = findUse('logo')!
    expect(logo.look('photo')).toBe('logo')
    expect(logo.look('illustration')).toBe('logo')
    expect(logo.look('lineart')).toBe('lineart')
    expect(logo.settings('logo')).toEqual({})
  })

  it('a sticker starts with a cut line; the blurry logo with Remove blur', () => {
    expect(findUse('sticker')!.sticker?.cutLine).toBe(true)
    expect(findUse('blurry-logo')!.settings('logo').deblur).toBe(true)
    expect(findUse('blurry-logo')!.look('photo')).toBe('logo')
    expect(findUse('blurry-logo')!.look('lineart')).toBe('lineart')
    expect(USES.filter((u) => u.sticker).map((u) => u.id)).toEqual(['sticker'])
  })
})
