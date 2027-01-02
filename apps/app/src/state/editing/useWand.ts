/** The Magic wand: a click selects every shape in a color like the one clicked. */
import { useRef, useState } from 'react'
import type { SelectMode } from '../../components/Canvas'
import { similarShapes, TOLERANCE_DEFAULT } from '../../lib/wand'
import type { Selection } from './useSelection'

export function useWand({ selectable, selectedIds, select, selectIds }: Selection) {
  const [wandTolerance, setTolerance] = useState(TOLERANCE_DEFAULT)
  /** The last plain click's shape, and what it selected. */
  const last = useRef<{ id: string; picked: string[] } | null>(null)

  const pick = (id: string, tolerance: number) => {
    const picked = similarShapes(selectable, id, tolerance)
    last.current = { id, picked }
    selectIds(picked)
  }
  const onWand = (id: string | null, how: SelectMode = 'set') => {
    if (id === null) return select(null, how)
    if (how === 'set') return pick(id, wandTolerance)
    last.current = null
    // ⇧ on a shape already selected takes its color out again, as it does with Select.
    selectIds(similarShapes(selectable, id, wandTolerance), how === 'toggle' ? (selectedIds.includes(id) ? 'subtract' : 'add') : how)
  }
  /** A new tolerance picks again from the last shape clicked, while what that selected is still the selection. */
  const setWandTolerance = (tolerance: number) => {
    setTolerance(tolerance)
    const l = last.current
    if (l && l.picked.length === selectedIds.length && l.picked.every((x, i) => x === selectedIds[i])) pick(l.id, tolerance)
  }
  return { wandTolerance, setWandTolerance, onWand }
}
