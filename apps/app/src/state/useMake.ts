import { useEffect, useRef, useState } from 'react'
import { cardById, cardForUse, type MakeCard, type MakeCardId } from '../make/cards'
import type { PresetId, Settings } from '../engine/presets'
import type { StickerSettings } from '../lib/sticker'
import type { Use } from '../lib/uses'
import { track } from '../lib/track'
import type { useExports } from './useExports'

type Args = {
  settings: Settings
  stickerSettings: StickerSettings | null
  useCase: Use | null
  /** Arrived from the site (?guide, state/useEntry): a first download of each image counts as a guided trace. */
  guided: boolean
  /** The open image's name, for that count. */
  name: string | null
  /** The open image's object URL, new with each open: a new image starts on its job's card. */
  image: string | null
  /** False for an opened SVG, which isn't traced: a card only picks its download. */
  traced: boolean
  changeSettings: (next: Settings, after?: () => void) => void
  pickLook: (id: PresetId, extra?: Partial<Settings>, after?: () => void) => void
  setSticker: (next: StickerSettings | null) => void
}

/** What the picked card changed, as it was before: put back when another card is picked, where nothing has changed it since. */
type Before = { preset?: PresetId; set: Partial<Settings>; was: Partial<Settings> }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The Make step's card (make/cards.ts). A sticker that is on is the Sticker
 * card wherever it was turned on (a phone's panel, a saved session), and the
 * Sticker card with the sticker turned off elsewhere is Print or web, as is a
 * card that needs a look once another look is picked. A use-case page's job
 * starts on its card. The card changes only once its settings are applied, so
 * cancelling the re-trace prompt leaves it where it was. Leaving a card puts
 * back what it changed, and the sticker's own options are kept for when the
 * Sticker card is picked again. A look picked while a card is on gets the
 * card's settings too (`pickLook`).
 */
export function useMake({ settings, stickerSettings, useCase, guided, name, image, traced, changeSettings, pickLook, setSticker }: Args) {
  const [picked, setPicked] = useState<MakeCardId>(() => cardForUse(useCase?.id))
  const before = useRef<Before>({ set: {}, was: {} })
  const lastSticker = useRef<StickerSettings | null>(null)
  // The guide can pick a job after the page opened, and a new image starts on its job's card.
  const [forUse, setForUse] = useState(useCase?.id)
  const [forImage, setForImage] = useState(image)
  if (useCase?.id !== forUse || image !== forImage) {
    setForUse(useCase?.id)
    setForImage(image)
    setPicked(cardForUse(useCase?.id))
    before.current = { set: {}, was: {} }
  }
  const chosen = cardById(picked)
  const id: MakeCardId = stickerSettings ? 'sticker' : picked === 'sticker' || (chosen.look && chosen.look !== settings.preset) ? 'print' : picked
  const card: MakeCard = cardById(id)

  const chooseCard = (next: MakeCardId) => {
    if (next === id) return
    const to = cardById(next)
    const done = () => {
      setPicked(next)
      if (stickerSettings && !to.sticker) lastSticker.current = stickerSettings
      if (to.sticker) setSticker(lastSticker.current ?? to.sticker)
      else if (stickerSettings) setSticker(null)
    }
    if (!traced) return done()
    // Put back what the last card set, where it still holds what that card set.
    const b = before.current
    const back: Partial<Settings> = {}
    for (const k of Object.keys(b.set) as (keyof Settings)[]) if (same(settings[k], b.set[k])) Object.assign(back, { [k]: b.was[k] })
    const from = b.preset && settings.preset === card.look ? b.preset : settings.preset
    const look = to.look ?? from
    const base = { ...settings, ...back }
    const extra = to.settings?.(look) ?? {}
    const after = () => {
      before.current = { preset: to.look && to.look !== from ? from : undefined, set: extra, was: Object.fromEntries(Object.keys(extra).map((k) => [k, base[k as keyof Settings]])) }
      done()
    }
    if (look !== settings.preset) pickLook(look, { ...back, ...extra }, after)
    else if (Object.entries({ ...back, ...extra }).some(([k, v]) => !same(settings[k as keyof Settings], v))) changeSettings({ ...base, ...extra }, after)
    else after()
  }

  /** A look picked in Look keeps the card's setup: Laser cut stays tiled and tidied on Illustration. */
  const pickLookFor = (look: PresetId, extra?: Partial<Settings>, after?: () => void) => {
    const own = traced && !card.look ? card.settings?.(look) : undefined
    if (!own) return pickLook(look, extra, after)
    const set = { ...own, ...extra }
    pickLook(look, set, () => {
      before.current = { ...before.current, set: own }
      after?.()
    })
  }

  // A sticker job's image opens with its sticker on, as its card says.
  useEffect(() => {
    if (image && traced && useCase?.sticker) setSticker(useCase.sticker)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per image opened
  }, [image])

  /** The header's Download: the card's file, counted once per image as a guided trace when you came from the site. */
  const counted = useRef<string | null>(null)
  const downloadCard = (x: ReturnType<typeof useExports>) => {
    if (guided && name && image && counted.current !== image) {
      counted.current = image
      track('guided', name)
    }
    return card.download.run(x)
  }

  return { card, chooseCard, pickLook: pickLookFor, downloadCard }
}
