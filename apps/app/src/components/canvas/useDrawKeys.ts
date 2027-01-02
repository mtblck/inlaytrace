import { useEffect, useState, type Dispatch, type FocusEvent as RFocusEvent, type KeyboardEvent as RKeyboardEvent, type SetStateAction } from 'react'
import { arrowStep, clampTo } from '../../lib/crosshair'
import { pathSpot } from '../../lib/textPath'
import { penPath, shapePath, type PenNode } from '../../lib/draw'
import type { Pt } from '../../lib/pathdata'
import type { NodeEdit } from '../../lib/pathNodes'
import type { DrawLayerProps } from '../DrawLayer'
import { tracks } from './types'

/**
 * The Pen, Pencil, Shape, Eraser and Knife from the keyboard, like the Fill tool (#223):
 * with the drawing focused from the keyboard, arrow keys move a crosshair and Space
 * (or Enter, but for the Pen, whose Enter ends a line) acts where it is: a Pen node, a node
 * added to a path or taken out,
 * or a shape's, a cut's or a pencil or eraser stroke's start, then its end. Escape drops a start.
 * Keys do nothing until the crosshair shows, so a click that focused the drawing can't
 * draw where nobody can see.
 */
export function useDrawKeys(p: DrawLayerProps, edits: { reach: number; how: (shift: boolean, alt: boolean) => NodeEdit | null }, nodes: PenNode[], setNodes: Dispatch<SetStateAction<PenNode[]>>, closes: (at: Pt) => boolean) {
  /** The crosshair, shown while the sheet has keyboard focus, and a start it has set (with the track from it). */
  const [cross, setCross] = useState<Pt | null>(null)
  const [focused, setFocused] = useState(false)
  const [anchor, setAnchor] = useState<{ at: Pt; track: Pt[] } | null>(null)
  // A tool change drops a start.
  useEffect(() => setAnchor(null), [p.tool])

  const act = (at: Pt, e: { shiftKey: boolean; altKey: boolean }) => {
    // With the same keys held, the same as a click: on the Pen ⇧ draws, and ⌥ swaps Add node and Delete node.
    const how = edits.how(e.shiftKey, e.altKey)
    if (how && (p.onEditNode(at, edits.reach, how, p.shapes) || p.tool !== 'pen')) return
    if (p.tool === 'pen') {
      if (closes(at)) {
        p.onDrawn(penPath(nodes, true), false)
        setNodes([])
      } else setNodes([...nodes, { x: at.x, y: at.y, out: null }])
      return
    }
    if (p.tool === 'text') return p.onText(at)
    if (p.tool === 'textPath') return p.onTextPath(at, pathSpot(p.shapes, at, p.hit * p.unit, p))
    if (!anchor) return setAnchor({ at, track: [at] })
    if (p.tool === 'pencil' || p.tool === 'smooth') p.onPencil(anchor.track, p.unit, p.tool === 'smooth' ? p.hit * p.unit : edits.reach, p.shapes, p.tool === 'smooth')
    else if (p.tool === 'erase') p.onErase(anchor.track)
    else if (p.tool === 'knife') {
      if (Math.hypot(at.x - anchor.at.x, at.y - anchor.at.y) > 0) p.onKnife(anchor.at, at)
    } else {
      const d = shapePath(p.shape, anchor.at, at, { min: 2 * p.unit })
      if (d) p.onDrawn(d, p.shape.kind === 'line')
    }
    setAnchor(null)
  }
  const onKeyDown = (e: RKeyboardEvent<SVGRectElement>) => {
    // The Hand or Zoom is in hand: nothing draws, and Esc puts that down and keeps the start.
    if (p.paused) return
    const at = cross ?? { x: p.width / 2, y: p.height / 2 }
    const step = arrowStep(e)
    if (e.key === 'Escape' && anchor) setAnchor(null)
    else if (e.key === ' ' || e.code === 'Space' || (e.key === 'Enter' && p.tool !== 'pen')) {
      if (e.repeat || !focused) return e.preventDefault()
      act(at, e)
    } else if (step) {
      // An arrow shows the crosshair if a click focused the sheet, then moves it.
      setFocused(true)
      const to = { x: clampTo(at.x + step.dx * p.unit, p.width), y: clampTo(at.y + step.dy * p.unit, p.height) }
      setCross(to)
      if (anchor && tracks(p.tool)) setAnchor({ ...anchor, track: [...anchor.track, to] })
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const onFocus = (e: RFocusEvent<SVGRectElement>) => {
    if (!e.currentTarget.matches(':focus-visible')) return
    setFocused(true)
    setCross((c) => c ?? { x: p.width / 2, y: p.height / 2 })
  }
  return { cross: focused ? cross : null, anchor, keys: { onKeyDown, onFocus, onBlur: () => setFocused(false) } }
}
