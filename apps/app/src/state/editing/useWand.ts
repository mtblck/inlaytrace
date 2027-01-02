/** The Magic wand: a click selects every shape in a color like the one clicked. */
import { useRef, useState } from 'react'
import type { SelectMode } from '../../components/Canvas'
import { similarShapes, TOLERANCE_DEFAULT } from '../../lib/wand'
import type { Selection } from './useSelection'

/** `art`: with a sticker on, the shapes still drawn. Its background isn't, so a click doesn't pick it unseen. */
export function useWand({ selectable, selectedIds, select, selectIds }: Selection, art: ReadonlySet<string> | null = null) {
  const similar = (id: string, tolerance: number) => similarShapes(art ? selectable.filter((p) => p.mask || art.has(p.id)) : selectable, id, tolerance)
  const [wandTolerance, setTolerance] = useState(TOLERANCE_DEFAULT)
  /** The last plain click's shape, and what it selected. */
  const last = useRef<{ id: string; picked: string[] } | null>(null)

  const pick = (id: string, tolerance: number) => {
    const picked = similar(id, tolerance)
    last.current = { id, picked }
    selectIds(picked)
  }
  const onWand = (id: string | null, how: SelectMode = 'set') => {
    if (id === null) return select(null, how)
    if (how === 'set') return pick(id, wandTolerance)
    last.current = null
    // ⇧ on a shape already selected takes its color out again, as it does with Select.
    selectIds(similar(id, wandTolerance), how === 'toggle' ? (selectedIds.includes(id) ? 'subtract' : 'add') : how)
  }
  /** A new tolerance picks again from the last shape clicked, while what that selected is still the selection. */
  const setWandTolerance = (tolerance: number) => {
    setTolerance(tolerance)
    const l = last.current
    if (l && l.picked.length === selectedIds.length && l.picked.every((x, i) => x === selectedIds[i])) pick(l.id, tolerance)
  }
  return { wandTolerance, setWandTolerance, onWand }
}
