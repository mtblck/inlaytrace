/**
 * The Hand, Zoom and Eyedropper, picked by their keys (H, Z and I, as in Illustrator). Look and Make have no other
 * tools, so one is always in hand there; in Edit shapes the Hand or Zoom stands in for the tool on the rail until
 * another is picked or Esc, and the Eyedropper takes one color, for what's drawn next and for the selection.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Tool } from '../components/canvas/types'
import type { ViewTool, WorkMode } from '../components/Workspace'
import { DRAW_COLOUR, SELECTION_COLOUR } from '../lib/colors'

export function useViewTools(workMode: WorkMode, tool: Tool, picking: { target: string } | null, setPicking: (p: { target: string } | null) => void) {
  const [viewTool, setViewTool] = useState<ViewTool>('move')
  /** Edit shapes' Hand or Zoom; null while the rail's tool is in hand. */
  const [editView, setEditView] = useState<'move' | 'zoom' | null>(null)
  const viewMode = workMode === 'trace' || workMode === 'sticker'
  const chooseViewTool = (t: ViewTool) => {
    if (workMode === 'edit') {
      setEditView(t === 'pick' ? null : t)
      return setPicking(t === 'pick' ? { target: SELECTION_COLOUR } : null)
    }
    setViewTool(t)
    setPicking(t === 'pick' ? { target: DRAW_COLOUR } : null)
  }
  // The Eyedropper is put down when its pick is cancelled (Esc, Cancel) or another pick starts, and with the mode.
  useEffect(() => {
    if (viewTool === 'pick' && (!viewMode || picking?.target !== DRAW_COLOUR)) setViewTool('move')
  }, [viewTool, viewMode, picking])
  // However the tool or the mode changed (the menu's Edit nodes, a new image), the Hand and Zoom go with it.
  useEffect(() => setEditView(null), [workMode, tool])
  const putViewDown = useCallback(() => setEditView(null), [])
  return {
    viewTool,
    editView,
    viewPicking: viewMode && viewTool === 'pick',
    /** What a drag or click on the canvas does instead of the tool's own work, or null. */
    canvasView: workMode === 'edit' ? editView : viewMode && viewTool !== 'pick' ? viewTool : null,
    chooseViewTool,
    putViewDown,
  }
}
