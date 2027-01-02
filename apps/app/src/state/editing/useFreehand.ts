/** The Pencil: what a stroke draws, or redraws of the selected path, once the hand lifts. */
import { useEffect, useState } from 'react'
import { addShape } from '../../lib/draw'
import { newId, type Doc, type ShownPath } from '../../lib/doc'
import type { Pt } from '../../lib/pathdata'
import type { Tool } from '../../components/Canvas'
import type { Selection } from './useSelection'

// Loaded with the tool, ahead of the first stroke: it brings the tracer's curve fitting.
const loadPencil = () => import('../../lib/pencil')

type Input = { tool: Tool | null; selection: Selection; editDoc: (f: (doc: Doc) => Doc) => void; shareEdges: boolean; colour: string; width: number; onEdit: () => void }

export function useFreehand({ tool, selection, editDoc, shareEdges, colour, width, onEdit }: Input) {
  const { docRef, lockedSet, selectedIds, setSelectedIds, setSelectedNodes } = selection
  /** 1 to 5 (lib/pencil.ts). */
  const [smoothness, setSmoothness] = useState(3)
  /** Drawing along the selected path changes it, as Illustrator's "Edit selected paths". */
  const [redraws, setRedraws] = useState(true)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setError(null)
    if (tool === 'pencil') loadPencil().catch(() => {})
  }, [tool])

  /** A finished stroke: its points, SVG units per screen pixel, and how near the selected path (`shapes`) it has to start to change it. */
  const onPencil = async (track: Pt[], unit: number, reach: number, shapes: readonly ShownPath[]) => {
    try {
      const { drawn, redrawn } = await loadPencil()
      const doc = docRef.current
      if (!doc) return
      setError(null)
      const changed = redraws && redrawn(doc, shapes, track, unit, smoothness, reach, { share: shareEdges, frozen: lockedSet })
      if (changed) return editDoc(() => changed.doc)
      const path = drawn(track, unit, smoothness)
      if (!path) return
      const id = newId()
      editDoc((d) => addShape(d, path.d, colour, path.open ? width : null, selectedIds, id).doc)
      setSelectedIds([id])
      setSelectedNodes([])
      onEdit()
    } catch {
      setError('The Pencil didn’t load. Check your connection and try again.')
    }
  }
  return { pencil: { smoothness, setSmoothness, redraws, setRedraws, error }, onPencil }
}
