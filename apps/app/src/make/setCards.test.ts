import { describe, expect, it, vi } from 'vitest'
import { cardPlan, takeOut, type Out } from './setCards'
import { cardById } from './cards'
import { settingsFor } from '../engine/presets'
import { setItem, type SetItem } from '../lib/imageSet'
import { NO_INKS } from '../lib/doc'

const item = (extra: Partial<SetItem>): SetItem => ({ ...setItem(new File(['x'], 'a.png'), Math.random().toString(36)), ...extra })
const edited = { inks: { recolor: { '#ff0000': '#00ff00' }, removed: [] }, doc: null, background: null }
const laser = cardById('laser')
const print = cardById('print')
const sticker = cardById('sticker')

describe('a card picked for the images of a set off screen', () => {
  it('traces again an image whose settings change, and holds back one with edits until you say so', () => {
    const plain = item({ settings: settingsFor('logo'), state: 'done', trace: '<svg/>' })
    const mine = item({ settings: settingsFor('logo'), state: 'done', trace: '<svg/>', edits: edited })
    const { change, edited: held } = cardPlan([plain, mine], print, laser, null)
    expect([...held]).toEqual([mine.key])
    const moved = change(plain, false)
    expect(moved.state).toBe('waiting')
    expect(moved.trace).toBeNull()
    expect(moved.gen).toBe(plain.gen + 1)
    expect(moved.settings).toMatchObject(laser.settings!('logo'))
    const dropped = change(mine, true)
    expect(dropped.edits?.inks).toEqual(NO_INKS)
  })

  it('leaves alone an image the card doesn’t change, and sends one being guessed back to be guessed on the card', () => {
    const same = item({ settings: settingsFor('logo'), state: 'done', trace: '<svg/>' })
    const guessing = item({ state: 'tracing' })
    const { change, edited: held } = cardPlan([same, guessing], print, sticker, null)
    expect(held.size).toBe(0)
    expect(change(same, false).gen).toBe(same.gen)
    const again = change(guessing, false)
    expect(again.state).toBe('waiting')
    expect(again.gen).toBe(guessing.gen + 1)
  })

  it('turns the set’s sticker on for an image with edits, and off again on another card', () => {
    const shown = item({ settings: settingsFor('logo'), state: 'done', trace: '<svg/>', edits: { ...edited, inks: NO_INKS } })
    const on = { ...sticker.sticker!, margin: 0.2 }
    const withSticker = cardPlan([shown], print, sticker, on).change(shown, false)
    expect(withSticker.edits?.sticker).toEqual(on)
    expect(cardPlan([withSticker], sticker, print, null).change(withSticker, false).edits?.sticker).toBeNull()
  })
})

describe('taking an image out of a set', () => {
  const setOf = (n: number) => Array.from({ length: n }, (_, i) => item({ title: `i${i}`, state: 'done' }))
  const run = (items: SetItem[], current: string, more: Partial<Out> = {}) => {
    let list = items
    const o = {
      items, current, now: () => list, screen: () => current, edits: { inks: NO_INKS, doc: null, background: null },
      setItems: vi.fn((f: (l: SetItem[]) => SetItem[]) => (list = f(list))), setPending: vi.fn(), clear: vi.fn(), open: vi.fn(), ...more,
    } as Out
    return { o, list: () => list }
  }
  it('hands the screen to the next image when the one on screen goes', () => {
    const items = setOf(3)
    const { o, list } = run(items, items[0].key)
    takeOut(o, items[0].key)
    expect(list().map((i) => i.key)).toEqual([items[1].key, items[2].key])
    expect(o.open).toHaveBeenCalledWith(items[1], true)
  })
  it('ends the set at one image left, which stays on screen', () => {
    const items = setOf(2)
    const { o } = run(items, items[0].key)
    takeOut(o, items[1].key)
    expect(o.clear).toHaveBeenCalled()
    expect(o.open).not.toHaveBeenCalled()
  })
  it('asks first when the image has edits, and takes it out only once you say so', () => {
    const items = [...setOf(2), item({ title: 'mine', edits: edited })]
    const { o, list } = run(items, items[0].key)
    takeOut(o, items[2].key)
    expect(list()).toHaveLength(3)
    const asked = (o.setPending as ReturnType<typeof vi.fn>).mock.calls[0][0]
    expect(asked.message).toMatch(/^Take mine out of the set\? Its edits go with it/)
    asked.run()
    expect(list()).toHaveLength(2)
  })
})
