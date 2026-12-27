import { useState, type KeyboardEvent } from 'react'
import { arrowStep, clampTo } from '../../lib/crosshair'
import type { Pt } from '../../lib/pathdata'
import { Crosshair } from './parts'

/**
 * The Fill tool and the eyedropper: a target over everything, so a click fills or
 * picks instead of selecting (#223).
 */
export function AimLayer(p: { picking: boolean; width: number; height: number; unit: number; toSvg: (e: { clientX: number; clientY: number }) => Pt | null; onPick: (at: Pt) => void; onFill: (at: Pt) => void }) {
  const { picking, width, height, unit, toSvg, onPick, onFill } = p
  // With the click target focused, arrow keys move a crosshair over the image
  // and Enter or Space fills (or picks) under it, so neither needs a pointer.
  const [cross, setCross] = useState<Pt | null>(null)
  const [crossShown, setCrossShown] = useState(false)
  const onAimKey = (e: KeyboardEvent) => {
    const at = cross ?? { x: width / 2, y: height / 2 }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) (picking ? onPick : onFill)(at)
      return
    }
    const step = arrowStep(e)
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    setCross({ x: clampTo(at.x + step.dx * unit, width), y: clampTo(at.y + step.dy * unit, height) })
  }
  return (
    <>
      <rect
        width={width}
        height={height}
        fill="transparent"
        data-picker={picking ? '' : undefined}
        data-fill-target={picking ? undefined : ''}
        style={{ cursor: picking ? 'crosshair' : 'cell', outline: 'none' }}
        tabIndex={0}
        role="application"
        aria-label={picking ? 'Pick a color. Arrow keys move the crosshair, Enter picks the color under it.' : 'Fill. Arrow keys move the crosshair, Enter fills under it.'}
        onKeyDown={onAimKey}
        onFocus={() => {
          setCrossShown(true)
          setCross((c) => c ?? { x: width / 2, y: height / 2 })
        }}
        onBlur={() => setCrossShown(false)}
        onPointerDown={(e) => {
          // Left button (or a touch or pen) only: a right-click is for the menu, a middle-drag pans.
          if (e.button !== 0) return
          e.stopPropagation()
          e.preventDefault()
          const p = toSvg(e)
          if (p) (picking ? onPick : onFill)(p)
        }}
      />
      {crossShown && cross && <Crosshair at={cross} unit={unit} />}
    </>
  )
}
