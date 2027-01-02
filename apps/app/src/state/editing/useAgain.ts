/** Transform Again (⌘D): remembers the last transform of the selection, for the key, the panel and the right-click menu. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Doc } from '../../lib/doc'
import { againOn, type Last } from '../../lib/again'
import { IDENTITY, type Affine } from '../../lib/transform'
import type { Selection } from './useSelection'

export function useAgain(traced: Doc | null, { selectedIds, selectionBox }: Selection) {
  const [last, setLast] = useState<Last | null>(null)
  /** Notes what was just done; a transform that changed nothing leaves the one before it. */
  const remember = useCallback((next: Last | null) => {
    if (next && 'by' in next && (Object.keys(IDENTITY) as (keyof Affine)[]).every((k) => Math.abs(next.by[k] - IDENTITY[k]) < 1e-9)) return
    setLast(next)
  }, [])
  // Another drawing: nothing has been done to it.
  useEffect(() => setLast(null), [traced])
  /** What ⌘D does to the selection now; null before the first transform, when it duplicates. */
  const again = useMemo(() => last && againOn(last, selectedIds, selectionBox), [last, selectedIds, selectionBox])
  return { again, remember }
}
