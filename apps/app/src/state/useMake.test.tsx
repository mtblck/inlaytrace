// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMake } from './useMake'
import { save } from '../lib/save'
import { track } from '../lib/track'
import { settingsFor } from '../engine/presets'

vi.mock('../lib/track', () => ({ track: vi.fn() }))
import { USES, type Use } from '../lib/uses'
import type { PresetId, Settings } from '../engine/presets'
import type { StickerSettings } from '../lib/sticker'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const START = { preset: 'logo', speckle: 2, shapes: 'cutout', gradients: false, colors: 8 } as unknown as Settings
type Make = ReturnType<typeof useMake> & { settings: Settings; sticker: StickerSettings | null; setImage: (u: string) => void; setOwnSticker: (s: StickerSettings) => void }

/** useMake over real state: `confirm` says whether the re-trace prompt is confirmed (shapes edited) or cancelled. */
let make: Make
let confirm = true
function Harness({ useCase = null, traced = true, guided = !!useCase, start = START, inSet = false, onCard }: { useCase?: Use | null; traced?: boolean; guided?: boolean; start?: Settings; inSet?: boolean; onCard?: Parameters<typeof useMake>[0]['onCard'] }) {
  const [settings, setSettings] = useState(start)
  const [sticker, setSticker] = useState<StickerSettings | null>(null)
  const [image, setImage] = useState('blob:a')
  const changeSettings = (next: Settings, after?: () => void) => {
    if (!confirm) return
    setSettings(next)
    after?.()
  }
  const pickLook = (id: PresetId, extra?: Partial<Settings>, after?: () => void) => changeSettings({ ...settings, preset: id, ...extra }, after)
  make = { ...useMake({ settings, stickerSettings: sticker, useCase, guided, name: 'bird.png', image, traced, changeSettings, pickLook, setSticker, settleSticker: setSticker, inSet, onCard }), settings, sticker, setImage, setOwnSticker: setSticker }
  return null
}

let root: Root
const mount = (props: Parameters<typeof Harness>[0] = {}) => act(() => root.render(<Harness {...props} />))
const choose = (id: Parameters<Make['chooseCard']>[0]) => act(() => make.chooseCard(id))

beforeEach(() => {
  confirm = true
  root = createRoot(document.createElement('div'))
})
afterEach(() => act(() => root.unmount()))

describe('useMake', () => {
  it('in a set, keeps the card on another image and tells the set each card picked', () => {
    const onCard = vi.fn()
    mount({ inSet: true, onCard })
    choose('laser')
    expect(onCard).toHaveBeenCalledWith(expect.objectContaining({ id: 'print' }), expect.objectContaining({ id: 'laser' }), null)
    act(() => make.setImage('blob:b'))
    expect(make.card.id).toBe('laser')
    choose('sticker')
    expect(onCard.mock.calls.at(-1)?.[2]).toEqual(make.sticker)
    // The next image, opened on the Sticker card, gets the set's sticker.
    act(() => make.setOwnSticker(null as unknown as StickerSettings))
    act(() => make.setImage('blob:c'))
    expect(make.sticker).not.toBeNull()
    expect(make.card.id).toBe('sticker')
  })

  it('outside a set, another image starts on Print or web again', () => {
    mount()
    choose('laser')
    act(() => make.setImage('blob:b'))
    expect(make.card.id).toBe('print')
  })

  it('starts on Print or web, or on the job a use-case page opened', () => {
    mount()
    expect(make.card.id).toBe('print')
    act(() => root.unmount())
    root = createRoot(document.createElement('div'))
    mount({ useCase: USES.find((u) => u.id === 'laser')! })
    expect(make.card.id).toBe('laser')
  })

  it('a card sets up its job, and leaving it puts back what it changed', () => {
    mount()
    choose('laser')
    expect(make.card.id).toBe('laser')
    expect(make.settings.shapes).toBe('tiled')
    expect(make.settings.speckle).not.toBe(START.speckle)
    choose('print')
    expect(make.settings).toEqual(START)
  })

  it('the plotter draws single strokes, and leaving it goes back to the look before', () => {
    mount()
    choose('plotter')
    expect([make.card.id, make.settings.preset]).toEqual(['plotter', 'centerline'])
    choose('print')
    expect(make.settings.preset).toBe('logo')
  })

  it('cancelling the re-trace prompt keeps the card it was on', () => {
    mount()
    confirm = false
    choose('laser')
    expect(make.card.id).toBe('print')
    expect(make.settings).toEqual(START)
  })

  it('the Sticker card turns the sticker on, keeps its options when you leave, and brings them back', () => {
    mount()
    choose('sticker')
    expect(make.sticker).not.toBeNull()
    act(() => make.setOwnSticker({ ...make.sticker!, margin: 99 }))
    choose('print')
    expect(make.sticker).toBeNull()
    choose('sticker')
    expect(make.sticker?.margin).toBe(99)
  })

  it('a look picked while a card is on keeps the card’s setup', () => {
    mount()
    choose('laser')
    act(() => make.pickLook('illustration'))
    expect([make.card.id, make.settings.preset, make.settings.shapes]).toEqual(['laser', 'illustration', 'tiled'])
  })

  it('an opened SVG only picks the download: nothing re-traces', () => {
    mount({ traced: false })
    choose('plotter')
    expect(make.settings).toEqual(START)
    choose('laser')
    expect([make.card.id, make.settings]).toEqual(['laser', START])
  })

  it('a sticker job opens with the sticker on', () => {
    mount({ useCase: USES.find((u) => u.id === 'sticker')! })
    expect([make.card.id, make.sticker?.cutLine]).toEqual(['sticker', true])
  })

  it('leaving the job’s card on an image opened for it puts back the look’s own values', () => {
    const laser = USES.find((u) => u.id === 'laser')!
    mount({ useCase: laser, start: { ...START, ...laser.settings('logo') } })
    expect(make.card.id).toBe('laser')
    choose('print')
    expect([make.settings.shapes, make.settings.speckle]).toEqual([settingsFor('logo').shapes, settingsFor('logo').speckle])
  })

  it('counts the first download of each image after arriving from the site, and nothing otherwise', () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
    const file = () => save(new Blob(['x']), 'x.svg')
    vi.mocked(track).mockClear()
    mount({ guided: true })
    file()
    file()
    expect(vi.mocked(track).mock.calls.filter(([e]) => e === 'guided')).toEqual([['guided', 'bird.png']])
    act(() => make.setImage('blob:b'))
    file()
    expect(vi.mocked(track).mock.calls.filter(([e]) => e === 'guided').length).toBe(2)
    act(() => root.unmount())
    root = createRoot(document.createElement('div'))
    vi.mocked(track).mockClear()
    mount({ guided: false })
    file()
    expect(vi.mocked(track).mock.calls.filter(([e]) => e === 'guided')).toEqual([])
  })

  it('a new image starts on its job’s card', () => {
    mount()
    choose('cricut')
    act(() => make.setImage('blob:b'))
    expect(make.card.id).toBe('print')
  })
})
