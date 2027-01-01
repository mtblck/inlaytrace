import { describe, expect, it } from 'vitest'
import { MAKE_CARDS, cardById, cardForUse, downloadOff, showsCut, showsMaterial, showsShading, withCard } from './cards'
import { setFiles, switchCard } from './setCards'
import { settingsFor } from '../engine/presets'
import { USES, findUse } from '../lib/uses'

describe('Make cards', () => {
  it('each job card sets up the drawing as its use-case page does', () => {
    for (const card of MAKE_CARDS) {
      const use = USES.find((u) => u.id === card.id)
      if (!use) continue
      const look = card.look ?? 'logo'
      expect(card.settings?.(look) ?? {}, card.id).toEqual(use.settings(look))
      if (use.sticker) expect(card.sticker, card.id).toEqual(use.sticker)
    }
  })

  it('only the Sticker card turns the sticker on, and every card names its download', () => {
    expect(MAKE_CARDS.filter((c) => c.sticker).map((c) => c.id)).toEqual(['sticker'])
    for (const card of MAKE_CARDS) expect(card.download.label, card.id).toMatch(/^Download /)
  })

  it('a laser or plotter shows the lines it follows, and a plotter draws single strokes', () => {
    expect(MAKE_CARDS.filter((c) => c.preview === 'outlines').map((c) => c.id)).toEqual(['laser', 'plotter'])
    expect(cardById('plotter').look).toBe('centerline')
  })

  it('Plotter shading works from the photo: its view is the strokes, in Make, and its download needs a photo', () => {
    const view = { docked: true, workMode: 'sticker', card: cardById('shading'), jobs: { cutOn: 'off' } }
    expect(showsShading(view)).toBe(true)
    expect(showsMaterial(view)).toBe(true)
    expect(showsShading({ ...view, workMode: 'edit' })).toBe(false)
    expect(downloadOff({ card: cardById('shading'), engravable: false, exportable: true })).toBe(true)
    expect(downloadOff({ card: cardById('shading'), engravable: true, exportable: false })).toBe(false)
  })

  it('a job with no card of its own starts on Print or web', () => {
    expect(cardForUse(undefined)).toBe('print')
    expect(cardForUse('laser')).toBe('laser')
    expect(cardForUse('blurry-logo')).toBe('print')
    expect(cardForUse('logo')).toBe('print')
  })

  it('the stencil link and the Stencil card set up the same trace', () => {
    expect(cardForUse('stencil')).toBe('stencil')
    for (const preset of ['logo', 'photo'] as const) expect(cardById('stencil').settings!(preset)).toEqual(findUse('stencil')!.settings(preset))
  })

  it('Laser cut shows its material view only once a material is picked, and in Make', () => {
    const at = (card: Parameters<typeof cardById>[0], cutOn: string, workMode = 'sticker') => ({ docked: true, workMode, card: cardById(card), jobs: { cutOn } })
    expect(showsCut(at('laser', 'off'))).toBe(false)
    expect(showsCut(at('laser', 'birch'))).toBe(true)
    expect(showsCut(at('laser', 'birch', 'edit'))).toBe(false)
    expect(showsCut(at('plotter', 'birch'))).toBe(false)
    expect(showsMaterial(at('engrave', 'off'))).toBe(true)
    expect(showsMaterial(at('laser', 'off'))).toBe(false)
  })
})

describe('Make cards for a set', () => {
  const laser = cardById('laser')
  const print = cardById('print')
  const plotter = cardById('plotter')
  it('lays a card’s settings over each image’s own look', () => {
    const s = withCard(settingsFor('illustration'), laser)
    expect(s.preset).toBe('illustration')
    expect(s).toMatchObject(laser.settings!('illustration'))
  })
  it('puts back what the last card set, where the image still has it', () => {
    const own = settingsFor('logo')
    const onLaser = withCard(own, laser)
    expect(switchCard(onLaser, laser, print)).toEqual(own)
    // Changed since: kept.
    const changed = { ...onLaser, shapes: 'stacked' as const }
    expect(switchCard(changed, laser, print)?.shapes).toBe('stacked')
  })
  it('gives a plotter’s look, and on leaving it has each image’s look guessed again', () => {
    const s = switchCard({ ...settingsFor('logo'), ownColors: ['#ff0000'] }, print, plotter)!
    expect(s.preset).toBe('centerline')
    expect(s.ownColors).toEqual(['#ff0000'])
    expect(switchCard(s, plotter, print)).toBeNull()
  })
  it('says what the set’s Download makes', () => {
    expect(setFiles('laser', 4)).toBe('4 cut files')
    expect(setFiles('cricut', 1)).toBe('1 set of layers')
  })
})
