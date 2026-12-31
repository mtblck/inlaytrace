import { describe, expect, it } from 'vitest'
import { MAKE_CARDS, cardById, cardForUse, downloadOff, showsCut, showsMaterial, showsShading } from './cards'
import { USES } from '../lib/uses'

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
