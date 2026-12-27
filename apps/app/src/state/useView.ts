import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { usePersisted } from '../lib/persisted'
import type { Guide as RulerGuide } from '../lib/rulers'
import { SNAP_DEFAULT, type SnapSettings } from '../lib/snap'
import type { Zoom } from '../lib/zoom'
import type { Overlays, ViewMode } from '../components/Canvas'
import type { RulerUnit } from '../components/Studio'

/** How the canvas shows the drawing: the compare view, zoom, overlays, rulers and guides, and snapping. */
export function useView() {
  const [overlays, setOverlays] = usePersisted<Overlays>('img-to-svg:overlays', { // key predates the rename; kept so settings survive
    paths: false,
    pathColor: '#c4451f',
    nodes: false,
    nodeColor: '#2f6fd6',
  })
  const [mode, setMode] = useState<ViewMode>('split')
  /** Screen px per original px, or null to fit; see lib/zoom. */
  const [zoom, setZoom] = useState<Zoom>(null)
  const [fitScale, setFitScale] = useState(1)
  /**
   * A new image opens on Split, for comparing. The first time you start editing
   * it (Edit mode, or selecting a shape) the view switches to Vector, so the
   * original is out of the way. Once per image, and never over a view you
   * picked yourself.
   */
  const viewChosen = useRef(false)
  const startEditing = useCallback(() => {
    if (viewChosen.current) return
    viewChosen.current = true
    setMode('vector')
  }, [])
  /** Rulers on the canvas (remembered in this browser), and the guides dragged out of them (for the open image only). */
  const [rulerPref, setRulerPref] = usePersisted<{ on: boolean; guides: boolean; unit: RulerUnit }>('inlay:rulers', { on: false, guides: true, unit: 'px' })
  const [guides, setGuides] = useState<RulerGuide[]>([])
  /** Snapping (#213), remembered on this device. */
  const [snapping, setSnapping] = usePersisted<SnapSettings>('inlay:snap', SNAP_DEFAULT)

  return { overlays, setOverlays, mode, setMode, zoom, setZoom, fitScale, setFitScale, viewChosen, startEditing, rulerPref, setRulerPref, guides, setGuides, snapping, setSnapping }
}

/**
 * Guides are in the drawing's units: a retrace of the same image at another scale (Fine detail's 2x) keeps
 * them on the same spot of the drawing; a new image to trace (a crop or a rotation in Clean up), of another
 * original size `frameW` × `frameH`, clears them.
 */
export function useGuidesFollow(setGuides: Dispatch<SetStateAction<RulerGuide[]>>, doc: { width: number; height: number } | null, frameW: number, frameH: number) {
  const guideFrame = useRef<{ w: number; h: number; ow: number; oh: number } | null>(null)
  useEffect(() => {
    if (!doc || !frameW || !frameH) return
    const was = guideFrame.current
    guideFrame.current = { w: doc.width, h: doc.height, ow: frameW, oh: frameH }
    if (!was || (was.w === doc.width && was.h === doc.height && was.ow === frameW && was.oh === frameH)) return
    if (was.ow !== frameW || was.oh !== frameH) return setGuides([])
    const kx = doc.width / was.w
    const ky = doc.height / was.h
    setGuides((gs) => gs.map((g) => ({ ...g, at: Math.round(g.at * (g.axis === 'x' ? kx : ky) * 10) / 10 })))
  }, [doc?.width, doc?.height, frameW, frameH]) // eslint-disable-line react-hooks/exhaustive-deps
}
