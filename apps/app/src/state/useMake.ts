import { useEffect, useRef, useState } from 'react'
import { cardById, cardForUse, type MakeCard, type MakeCardId } from '../make/cards'
import { settingsFor, type PresetId, type Settings } from '../engine/presets'
import type { StickerSettings } from '../lib/sticker'
import type { Use } from '../lib/uses'
import { track } from '../lib/track'
import { whenSaved } from '../lib/save'

type Args = {
  settings: Settings
  stickerSettings: StickerSettings | null
  useCase: Use | null
  /** Arrived from the site (?guide, state/useEntry): the first download of each image counts as a guided trace. */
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
  /** The sticker an image opens with, laid in with no Undo step. */
  settleSticker: (next: StickerSettings) => void
  /** The image on screen is one of a set's (ADR 0019): the card is the set's, kept as you move between its images. */
  inSet?: boolean
  /** A card was picked: the set's other images take it too (state/useImageSet cardForAll), with the sticker it turns on. */
  onCard?: (from: MakeCard, to: MakeCard, sticker: StickerSettings | null) => void
}

/**
 * What the picked card changed, as it was before: put back when another card is picked, where nothing has
 * changed it since. `job`: the image opened set up for its job (lib/guide arrivalSettings), so leaving
 * the job's card puts back the look's own values for what the job set.
 */
type Before = { preset?: PresetId; set: Partial<Settings>; was: Partial<Settings>; job?: boolean; image?: string | null }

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
export function useMake({ settings, stickerSettings, useCase, guided, name, image, traced, changeSettings, pickLook, setSticker, settleSticker, inSet = false, onCard }: Args) {
  const [picked, setPicked] = useState<MakeCardId>(() => cardForUse(useCase?.id))
  const before = useRef<Before>({ set: {}, was: {}, job: !!useCase && traced })
  const lastSticker = useRef<StickerSettings | null>(null)
  // Each image starts on its job's card: `useCase` is the job only for an image opened set up for it (state/useEntry jobOn).
  const [forUse, setForUse] = useState(useCase?.id)
  const [forImage, setForImage] = useState(image)
  if (useCase?.id !== forUse || image !== forImage) {
    setForUse(useCase?.id)
    setForImage(image)
    // Another image of the set keeps the card, and its settings already have the card's (useImageSet).
    if (!(inSet && image !== forImage && useCase?.id === forUse)) {
      setPicked(cardForUse(useCase?.id))
      before.current = { set: {}, was: {}, job: !!useCase && traced }
    }
  }
  // The sticker as last set, for the Sticker card picked again and for the set's next image.
  if (stickerSettings) lastSticker.current = stickerSettings
  const chosen = cardById(picked)
  const id: MakeCardId = stickerSettings ? 'sticker' : picked === 'sticker' || (chosen.look && chosen.look !== settings.preset) ? 'print' : picked
  const card: MakeCard = cardById(id)

  const chooseCard = (next: MakeCardId) => {
    if (next === id) return
    const to = cardById(next)
    const done = () => {
      setPicked(next)
      if (to.sticker) setSticker(lastSticker.current ?? to.sticker)
      else if (stickerSettings) setSticker(null)
      onCard?.(card, to, to.sticker ? (lastSticker.current ?? to.sticker) : null)
    }
    if (!traced) return done()
    // Put back what the last card set, where it still holds what that card set. Another image of a set, which took the card
    // with the set (make/setCards), has the card's settings over its look's own, as the set's other images are moved back.
    const b: Before = before.current.job && useCase ? { set: useCase.settings(settings.preset), was: settingsFor(settings.preset) } : inSet && before.current.image !== image ? { set: card.settings?.(settings.preset) ?? {}, was: settingsFor(settings.preset) } : before.current
    const back: Partial<Settings> = {}
    for (const k of Object.keys(b.set) as (keyof Settings)[]) if (same(settings[k], b.set[k])) Object.assign(back, { [k]: b.was[k] })
    const from = b.preset && settings.preset === card.look ? b.preset : settings.preset
    const look = to.look ?? from
    const base = { ...settings, ...back }
    const extra = to.settings?.(look) ?? {}
    const after = () => {
      before.current = { preset: to.look && to.look !== from ? from : undefined, set: extra, was: Object.fromEntries(Object.keys(extra).map((k) => [k, base[k as keyof Settings]])), image }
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

  // A sticker job's image opens with its sticker on, as its card says, as part of how it opened (no Undo step).
  useEffect(() => {
    if (image && traced && useCase?.sticker) settleSticker(useCase.sticker)
    // An image of the set opened for the first time on the Sticker card gets the set's sticker.
    else if (image && traced && inSet && picked === 'sticker' && !stickerSettings) settleSticker(lastSticker.current ?? cardById('sticker').sticker!)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per image opened
  }, [image])

  // Arrived from the site: the first download of each image, by any button, counts once as a guided trace (ADR 0002).
  useEffect(() => {
    if (!guided || !image || !name) return
    let counted = false
    return whenSaved(() => {
      if (counted) return
      counted = true
      track('guided', name)
    })
  }, [guided, image, name])

  return { card, chooseCard, pickLook: pickLookFor }
}
