import { useState } from 'react'
import { cardById, cardForUse, type MakeCard, type MakeCardId } from '../make/cards'
import type { PresetId, Settings } from '../engine/presets'
import type { StickerSettings } from '../lib/sticker'
import type { Use } from '../lib/uses'

type Args = {
  settings: Settings
  stickerSettings: StickerSettings | null
  useCase: Use | null
  changeSettings: (next: Settings) => void
  pickLook: (id: PresetId, extra?: Partial<Settings>) => void
  setSticker: (next: StickerSettings | null) => void
}

/**
 * The Make step's card (make/cards.ts). A sticker that is on is the Sticker
 * card wherever it was turned on (a phone's panel, a saved session), and the
 * Sticker card with the sticker turned off elsewhere is Print or web. A
 * use-case page's job starts on its card.
 */
export function useMake({ settings, stickerSettings, useCase, changeSettings, pickLook, setSticker }: Args) {
  const [picked, setPicked] = useState<MakeCardId>(() => cardForUse(useCase?.id))
  // The guide can pick a job after the page opened: its card follows.
  const [forUse, setForUse] = useState(useCase?.id)
  if (useCase?.id !== forUse) {
    setForUse(useCase?.id)
    if (useCase) setPicked(cardForUse(useCase.id))
  }
  const id: MakeCardId = stickerSettings ? 'sticker' : picked === 'sticker' ? 'print' : picked
  const card: MakeCard = cardById(id)

  const chooseCard = (next: MakeCardId) => {
    if (next === id) return
    const to = cardById(next)
    setPicked(next)
    if (to.sticker) setSticker(to.sticker)
    else if (stickerSettings) setSticker(null)
    const look = to.look ?? settings.preset
    const extra = to.settings?.(look)
    if (look !== settings.preset) pickLook(look, extra)
    else if (extra && Object.entries(extra).some(([k, v]) => settings[k as keyof Settings] !== v)) changeSettings({ ...settings, ...extra })
  }

  return { card, chooseCard }
}
