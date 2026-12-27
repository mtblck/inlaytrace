import { useState, type FocusEvent as RFocusEvent, type KeyboardEvent as RKeyboardEvent } from 'react'
import { arrowStep, clampTo } from '../../lib/crosshair'
import type { Pt } from '../../lib/pathdata'

/**
 * Clean up's Fill and magic wand from the keyboard, as in Edit (#223): with the
 * image focused, arrow keys move a crosshair (in the image's 0..1 coordinates) and
 * Enter acts under it. Space stays Clean up's pan. A click that focuses the image
 * shows no crosshair, and Enter does nothing until an arrow key has shown one.
 * `screen`: the image's size on screen now, in px.
 */
export function useCleanAim(screen: { w: number; h: number }, act: (at: Pt, shift: boolean) => void) {
  const [aim, setAim] = useState<Pt | null>(null)
  const [shown, setShown] = useState(false)
  const onKeyDown = (e: RKeyboardEvent<HTMLDivElement>) => {
    const at = aim ?? { x: 0.5, y: 0.5 }
    if (e.key === 'Enter') {
      if (!shown) return
      if (!e.repeat) act(at, e.shiftKey)
    } else {
      const step = arrowStep(e)
      if (!step) return
      setShown(true)
      setAim({ x: clampTo(at.x + step.dx / screen.w, 1), y: clampTo(at.y + step.dy / screen.h, 1) })
    }
    e.preventDefault()
    e.stopPropagation()
  }
  const onFocus = (e: RFocusEvent<HTMLDivElement>) => {
    // From the keyboard only: a click that focuses the image needs no crosshair.
    if (!e.currentTarget.matches(':focus-visible')) return
    setShown(true)
    setAim((a) => a ?? { x: 0.5, y: 0.5 })
  }
  return { aim: shown ? aim : null, onKeyDown, onFocus, onBlur: () => setShown(false) }
}
