import { describe, expect, it } from 'vitest'
import { settingsFor } from '../engine/presets'
import { bestSettings, chosenEdge, chosenInk, chosenSpeck, edgeChoices, guessLook, lookOf, looksInky, presetNameOf, previewSettings, speckChoices } from './guide'

/** `n` pixels of one colour, as RGBA. */
const px = (n: number, r: number, g: number, b: number, a = 255) => Array.from({ length: n }, () => [r, g, b, a]).flat()

describe('guide', () => {
  it('calls black ink on white paper inky, and a colored logo not', () => {
    expect(looksInky([...px(90, 255, 255, 255), ...px(10, 20, 20, 20)])).toBe(true)
    expect(looksInky([...px(80, 255, 255, 255), ...px(10, 20, 20, 20), ...px(10, 230, 60, 40)])).toBe(false)
    // Blank paper has no ink.
    expect(looksInky(px(100, 250, 250, 250))).toBe(false)
    // Transparent pixels say nothing.
    expect(looksInky([...px(50, 255, 0, 0, 0), ...px(45, 255, 255, 255), ...px(5, 0, 0, 0)])).toBe(true)
  })

  it('guesses Photo bands for a photo, Black lines for ink, else Flat colors', () => {
    const ink = [...px(90, 255, 255, 255), ...px(10, 0, 0, 0)]
    expect(guessLook(ink, true)).toBe('photo')
    expect(guessLook(ink, false)).toBe('lineart')
    expect(guessLook(px(100, 30, 120, 200), false)).toBe('logo')
    // A dark gray drawing on pale gray, half of it dark, is a drawing in gray, not ink.
    expect(guessLook([...px(50, 230, 230, 235), ...px(50, 35, 38, 45)], false)).toBe('logo')
    // But a black silhouette is ink, however much of it there is.
    expect(guessLook([...px(50, 255, 255, 255), ...px(50, 5, 5, 5)], false)).toBe('lineart')
  })

  it('turns on what makes the best artwork, sized to the image', () => {
    expect(bestSettings(1000)).toEqual({ deblur: true, keepOutlines: true, recogniseText: true, aiUpscale: false, fineDetail: true })
    // Small images are upscaled with AI instead of at 2×; at 2048 px there's still room under the 3200 px fine-detail cap, at 3200 px there isn't.
    expect(bestSettings(400)).toMatchObject({ aiUpscale: true, fineDetail: false })
    expect(bestSettings(2048)).toMatchObject({ aiUpscale: false, fineDetail: true })
    expect(bestSettings(3200)).toMatchObject({ aiUpscale: false, fineDetail: false })
    // The preview traces with them, light ink still following the background.
    const s = previewSettings('illustration', false, bestSettings(1000))
    expect(s.deblur && s.keepOutlines && s.fineDetail).toBe(true)
    expect(previewSettings('illustration', false).deblur).toBe(false)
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
    expect(previewSettings('lineart', true).lightInk).toBe(true)
    expect(previewSettings('logo', true).lightInk).toBe(false)
    expect(previewSettings('lineart', false, undefined, true).linesOnly).toBe(true)
    expect(previewSettings('centerline', false, undefined, true).linesOnly).toBe(true)
    expect(previewSettings('lineart', false).linesOnly).toBe(false)
    expect(previewSettings('logo', false, undefined, true).linesOnly).toBe(false)
  })
})
