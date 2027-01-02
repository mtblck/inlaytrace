/** The eyedropper: what it is picking a color for. */
import { useEffect, useRef, useState } from 'react'
import type { Settings } from '../engine/presets'
import { addColors, DRAW_COLOUR, OWN_COLORS, SELECTION_COLOUR } from '../lib/colors'
import { colourAt, type Source } from '../lib/image'
import { normalizeHex } from '../lib/svg'
import { inksOf, recolorInk, type Doc } from '../lib/doc'
import type { Pt } from '../lib/pathdata'
import type { Session } from './useSession'
import type { ShapeEdits } from './editing/useShapeEdits'

/** What the eyedropper is armed for, or null. */
export function usePicking() {
  /** The eyedropper is armed for an ink (its traced hex) or the background. */
  const [picking, setPicking] = useState<{ target: string } | null>(null)
  // When the eyedropper is put away (a pick, Esc, Cancel), the canvas's
  // keyboard target unmounts and focus would fall to the page: hand it back to
  // whatever armed the eyedropper (#223).
  const pickOpener = useRef<HTMLElement | null>(null)
  const armed = !!picking
  useEffect(() => {
    if (armed) {
      pickOpener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
      return
    }
    const opener = pickOpener.current
    pickOpener.current = null
    const active = document.activeElement
    if (opener?.isConnected && (!active || active === document.body)) opener.focus()
  }, [armed])
  return [picking, setPicking] as const
}

type Input = {
  session: Session
  doc: Doc | null
  inks: ReturnType<typeof inksOf>
  /** The image colors are read from: as traced, where there is one. */
  image: Source | null
  picking: { target: string } | null
  setPicking: (picking: { target: string } | null) => void
  /** The Eyedropper tool is in hand, and stays there after a pick. */
  keep: boolean
  settingsRef: { current: Settings }
  changeSettings: (next: Settings) => void
  setFillColour: (hex: string) => void
  /** Gives the selected shapes the color, if there are any, as the undo step `key` names. */
  colorSelection: (hex: string, key: string) => void
  editInks: ShapeEdits['editInks']
}

/** Picking a color, from the image or the whole screen, and giving it to what asked. */
export function useEyedropper({ session: { commit }, doc, inks, image, picking, setPicking, keep, settingsRef, changeSettings, setFillColour, colorSelection, editInks }: Input) {
  /** Each pick is its own undo step, the same color twice too. */
  const picks = useRef(0)
  /** A picked colour lands on its target as one undo step. */
  const applyPicked = (target: string, hex: string) => {
    const v = normalizeHex(hex)
    if (!v) return
    if (target === 'background') commit((e) => ({ ...e, background: v }))
    else if (target === DRAW_COLOUR) setFillColour(v)
    else if (target === SELECTION_COLOUR) {
      setFillColour(v)
      colorSelection(v, `style-pick-${picks.current++}`)
    }
    else if (target === OWN_COLORS) {
      // The screen picker resolves later: build on the settings as they are then.
      const now = settingsRef.current
      const ownColors = addColors(now.ownColors, [v])
      if (ownColors.length !== now.ownColors.length) changeSettings({ ...now, ownColors })
    }
    else editInks((i) => recolorInk(i, target, v))
  }
  const onPick = (at: Pt) => {
    if (!picking || !image || !doc) return
    // An ink that a re-trace took away has nothing to recolour.
    if (!['background', OWN_COLORS, DRAW_COLOUR, SELECTION_COLOUR].includes(picking.target) && !inks.some((i) => i.hex === picking.target)) return setPicking(null)
    const hex = colourAt(image, at.x / doc.width, at.y / doc.height)
    // A transparent pixel has no colour: stay armed for another click.
    if (!hex) return
    applyPicked(picking.target, hex)
    // The Eyedropper tool stays in hand, as in most drawing programs; a one-off pick (a row's pipette) is done.
    if (!(keep && picking.target === DRAW_COLOUR)) setPicking(null)
  }
  type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> }
  const screenDropper = typeof window !== 'undefined' ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined
  /** Chromium's EyeDropper: any pixel on screen. Cancelled (Esc) leaves things as they were. */
  const pickFromScreen = async () => {
    if (!picking || !screenDropper) return
    const target = picking.target
    setPicking(null)
    try {
      const { sRGBHex } = await new screenDropper().open()
      applyPicked(target, sRGBHex)
    } catch {
      /* cancelled */
    }
  }

  return { onPick, screenDropper, pickFromScreen }
}
