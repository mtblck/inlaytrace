import { describe, expect, it } from 'vitest'
import { settingsFor } from '../engine/presets'
import { arrivalSettings, bestSettings, chosenEdge, FINE_BY_DEFAULT, fineFor, chosenInk, chosenSpeck, edgeChoices, guessLook, lookOf, openingSettings, presetNameOf, previewSettings, speckChoices, withLook } from './guide'
import { sampleNamed, SAMPLES } from './sample'
import { USES } from './uses'
import type { Source } from './image'

/** `n` pixels of one colour, as RGBA. */
const px = (n: number, r: number, g: number, b: number, a = 255) => Array.from({ length: n }, () => [r, g, b, a]).flat()

const plain = { dark: false, color: false }

describe('guide', () => {
  it('guesses Photo bands for a photo, Black lines for ink, else Flat colors', () => {
    const ink = [...px(90, 255, 255, 255), ...px(10, 0, 0, 0)]
    expect(guessLook(ink, 'photo')).toBe('photo')
    expect(guessLook(ink, 'drawing')).toBe('illustration')
    expect(guessLook(ink, null)).toBe('lineart')
    expect(guessLook(px(100, 30, 120, 200), null)).toBe('logo')
    // A dark gray drawing on pale gray, half of it dark, is a drawing in gray, not ink.
    expect(guessLook([...px(50, 230, 230, 235), ...px(50, 35, 38, 45)], null)).toBe('logo')
    // But a black silhouette is ink, however much of it there is.
    expect(guessLook([...px(50, 255, 255, 255), ...px(50, 5, 5, 5)], null)).toBe('lineart')
  })

  it('turns on what makes the best artwork, sized to the image', () => {
    expect(bestSettings(1000, 'logo')).toEqual({ deblur: true, keepOutlines: true, recogniseText: true, aiUpscale: false, fineDetail: true, autoFine: true })
    // Small images are upscaled with AI instead of at 2×; at 2048 px there's still room under the 3200 px fine-detail cap, at 3200 px there isn't.
    expect(bestSettings(400, 'logo')).toMatchObject({ aiUpscale: true, fineDetail: false, autoFine: false })
    expect(bestSettings(2048, 'logo')).toMatchObject({ aiUpscale: false, fineDetail: true, autoFine: true })
    expect(bestSettings(3200, 'logo')).toMatchObject({ aiUpscale: false, fineDetail: false, autoFine: false })
    // The quick previews trace bare.
    expect(previewSettings('illustration', plain).deblur).toBe(false)
  })

  it('traces at 2× by default only in Logo, Line art and Illustration, and only from 512 px to the cap', () => {
    const on = { logo: true, lineart: true, illustration: true, outline: false, photo: false, centerline: false, pixel: false } as const
    for (const [id, fine] of Object.entries(on) as [keyof typeof on, boolean][]) {
      expect(bestSettings(1000, id).fineDetail).toBe(fine)
      expect(bestSettings(1000, id).autoFine).toBe(true)
      for (const long of [400, 3200, 5000]) expect(bestSettings(long, id)).toMatchObject({ fineDetail: false, autoFine: false })
      // Choosing another look follows its own default, whichever look the guide started on.
      expect(withLook({ ...settingsFor('illustration'), ...bestSettings(1000, 'illustration') }, id, plain).fineDetail).toBe(fine)
      expect(withLook({ ...settingsFor('logo'), ...bestSettings(1000, 'logo') }, id, plain).fineDetail).toBe(fine)
    }
    expect([...FINE_BY_DEFAULT].sort()).toEqual(['illustration', 'lineart', 'logo'])
  })

  it('carries 2× to a new look by its default while the guide set it, and as set once touched', () => {
    const auto = bestSettings(1000, 'logo')
    expect(fineFor(auto, 'outline')).toBe(false)
    expect(fineFor(auto, 'illustration')).toBe(true)
    expect(fineFor(auto, 'lineart')).toBe(true)
    expect(fineFor({ ...auto, fineDetail: false }, 'logo')).toBe(true)
    // Touched by hand (autoFine off): on stays on in Poster, off stays off in Logo.
    expect(fineFor({ fineDetail: true, autoFine: false }, 'photo')).toBe(true)
    expect(fineFor({ fineDetail: false, autoFine: false }, 'logo')).toBe(false)
    // Too small or too large for 2×: the guide leaves it off and not automatic, so no look turns it on.
    expect(fineFor(bestSettings(3200, 'logo'), 'logo')).toBe(false)
    // The full app's own default: off, and set by hand.
    expect(fineFor(settingsFor('illustration'), 'logo')).toBe(false)
  })

  it("starts a sample that asks for 2× (the pumpkin poster, in Outline art) with it on, as if set by hand", () => {
    const pumpkin = sampleNamed('sample-pumpkin-patch')!
    expect(pumpkin.look).toBe('outline')
    const s = bestSettings(1600, 'outline', pumpkin.settings)
    expect(s).toMatchObject({ fineDetail: true, autoFine: false })
    // Held in every look's card and after picking another look, not only in its own.
    for (const id of ['outline', 'illustration', 'photo', 'logo'] as const) {
      expect(withLook({ ...settingsFor('outline'), ...s }, id, plain).fineDetail).toBe(true)
      expect(fineFor(s, id)).toBe(true)
    }
    // Only where 2× applies at all: not for an image under 512 px (AI upscale) or at the cap.
    expect(bestSettings(400, 'outline', pumpkin.settings)).toMatchObject({ fineDetail: false, autoFine: false, aiUpscale: true })
    expect(bestSettings(3200, 'outline', pumpkin.settings)).toMatchObject({ fineDetail: false, autoFine: false })
    // Every other sample, and any other image, gets the look's own default.
    for (const sample of SAMPLES.filter((x) => x !== pumpkin)) expect(bestSettings(1600, 'outline', sample.settings)).toEqual(bestSettings(1600, 'outline'))
    expect(bestSettings(1600, 'outline', { recogniseText: true })).toMatchObject({ fineDetail: false, autoFine: true })
  })

  it('puts Outline art under Smooth colors', () => {
    expect(lookOf('outline').id).toBe('outline')
    expect(presetNameOf(lookOf('photo'))).toBe('Poster')
    expect(lookOf('centerline').title).toBe('Single-line strokes')
  })

  it('starts each choice on the preset’s own setting', () => {
    for (const id of ['logo', 'illustration', 'lineart'] as const) {
      const s = settingsFor(id)
      expect(chosenEdge(s).label).toBe('Balanced')
      expect(chosenSpeck(s).label).toBe('Tidy')
    }
    expect(chosenInk(settingsFor('lineart'))?.label).toBe('Auto')
  })

  it('reads each choice back once picked', () => {
    const s = settingsFor('logo')
    for (const c of edgeChoices('logo')) expect(chosenEdge({ ...s, smoothing: c.value }).label).toBe(c.label)
    for (const c of speckChoices('logo')) expect(chosenSpeck({ ...s, speckle: c.value }).label).toBe(c.label)
    expect(new Set(edgeChoices('illustration').map((c) => c.value)).size).toBe(3)
    expect(chosenInk({ ...s, threshold: 90 })?.label).toBe('Darkest only')
    expect(chosenInk({ ...s, threshold: 170 })?.label).toBe('Faint lines too')
    expect(chosenInk({ ...s, threshold: null })).toBeNull()
  })

  it('previews ink looks as light ink on a dark background', () => {
    expect(previewSettings('lineart', { dark: true, color: false }).lightInk).toBe(true)
    expect(previewSettings('logo', { dark: true, color: false }).lightInk).toBe(false)
    expect(previewSettings('lineart', { dark: false, color: true }).linesOnly).toBe(true)
    expect(previewSettings('centerline', { dark: false, color: true }).linesOnly).toBe(true)
    expect(previewSettings('lineart', plain).linesOnly).toBe(false)
    expect(previewSettings('logo', { dark: false, color: true }).linesOnly).toBe(false)
  })

  it('opens an image on its guessed look, keeping what carries across looks', () => {
    const tuned = { ...settingsFor('logo'), colors: 5, removeBackground: true, ownColors: ['#112233'], useOwnColors: true }
    // The same look as before: as you left it, sliders and all.
    expect(openingSettings(tuned, 'logo', plain)).toBe(tuned)
    // Another one: its own sliders, your own colors and background choice.
    expect(openingSettings(tuned, 'photo', plain)).toEqual({ ...settingsFor('photo'), removeBackground: true, ownColors: ['#112233'], useOwnColors: true })
  })

  it('sets light ink and Lines only afresh for each image opened as ink', () => {
    const chalk = openingSettings(settingsFor('logo'), 'lineart', { dark: true, color: false })
    expect(chalk).toMatchObject({ preset: 'lineart', lightInk: true, linesOnly: false })
    // Black ink straight after white: not left on light ink.
    expect(openingSettings(chalk, 'lineart', plain).lightInk).toBe(false)
  })

  it('keeps merges when a look is reset, not when it changes', () => {
    const merged = { ...settingsFor('logo'), colors: 3, merge: { '#111111': '#222222' } }
    expect(withLook(merged, 'logo', null)).toEqual({ ...settingsFor('logo'), merge: merged.merge })
    expect(withLook(merged, 'illustration', null).merge).toEqual({})
  })
})

describe('arrivalSettings', () => {
  const source = { bitmap: { width: 300, height: 200 } } as unknown as Source
  it('gives an image from the site the best settings, text off, and the job’s on top', () => {
    const s = arrivalSettings(settingsFor('logo'), 'logo', source, USES.find((u) => u.id === 'laser')!)
    expect([s.deblur, s.keepOutlines, s.recogniseText, s.aiUpscale]).toEqual([true, true, false, true])
    expect(s.shapes).toBe('tiled')
  })
})
