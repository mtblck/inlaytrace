/** The Pencil and Smooth: what a stroke draws, redraws of the selected path or evens out, once the hand lifts. */
import { useEffect, useRef, useState } from 'react'
import { addShape } from '../../lib/draw'
import { newId, type Doc, type ShownPath } from '../../lib/doc'
import { nodeHit, showing } from '../../lib/pathNodes'
import type { Pt } from '../../lib/pathdata'
import type { Tool } from '../../components/Canvas'
import type { Selection } from './useSelection'

// Loaded with the tool, ahead of the first stroke: it brings the tracer's curve fitting.
const loadPencil = () => import('../../lib/pencil')
const loadSmooth = () => import('../../lib/smooth')

type Input = { tool: Tool | null; /** The image being edited: a stroke that waited for the Pencil to load isn't another's. */ image: string | null; selection: Selection; editDoc: (f: (doc: Doc) => Doc) => void; shareEdges: boolean; colour: string; width: number; onEdit: () => void }

export function useFreehand({ tool, image, selection, editDoc, shareEdges, colour, width, onEdit }: Input) {
  const { docRef, lockedSet, selectedIds, setSelectedIds, setSelectedNodes } = selection
  const imageRef = useRef(image)
  imageRef.current = image
  /** 1 to 5 (lib/pencil.ts). */
  const [smoothness, setSmoothness] = useState(3)
  /** Drawing along the selected path changes it, as Illustrator's "Edit selected paths". */
  const [redraws, setRedraws] = useState(true)
  /** Smooth's, 1 to 5 (lib/smooth.ts), and what its last stroke did. */
  const [strength, setStrength] = useState(3)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setError(null)
    setNote(null)
    if (tool === 'pencil') loadPencil().catch(() => {})
    if (tool === 'smooth') loadSmooth().catch(() => {})
  }, [tool])

  /** The outline under the stroke's start evened out along it: a selected shape's, or else the one that shows there. */
  const smooth = ({ smoothed }: Awaited<ReturnType<typeof loadSmooth>>, doc: Doc, track: Pt[], unit: number, reach: number, shapes: readonly ShownPath[]) => {
    const near = (from: readonly ShownPath[], seen?: (s: ShownPath, at: Pt) => boolean) => (nodeHit(from, track[0], reach, 'add', seen) ?? nodeHit(from, track[0], reach, 'remove', seen))?.id
    const id = near(shapes.filter((p) => selectedIds.includes(p.id))) ?? near(shapes, showing(shapes, reach / 8).seen)
    const even = (d: Doc) => (id ? smoothed(d, id, track, unit, strength, reach, { share: shareEdges, frozen: lockedSet }) : null)
    const next = even(doc)
    // The same words twice running are told apart, or a screen reader would say them once.
    const say = (text: string) => setNote((was) => (was === text ? `${text}\u00a0` : text))
    if (next === 'held') return say('Its neighbor there is locked.')
    if (!next || !id) return say(id ? 'Nothing to smooth there.' : 'Start on an outline.')
    editDoc((d) => {
      const on = d === doc ? next : even(d)
      return on && on !== 'held' ? on : d
    })
    if (!selectedIds.includes(id)) {
      setSelectedIds([id])
      setSelectedNodes([])
    }
    say('Smoothed.')
  }

  /** A finished stroke: its points, SVG units per screen pixel, how near an outline of `shapes` it has to start to change it, and whether it's Smooth's. */
  const onPencil = async (track: Pt[], unit: number, reach: number, shapes: readonly ShownPath[], smooths = false) => {
    const on = image
    const fail = (why: string) => {
      setNote(null)
      setError(why)
    }
    setError(null)
    // Smooth's last words stay until its next, which it tells apart from them.
    if (!smooths) setNote(null)
    const [pencil, smoother] = await Promise.all([smooths ? null : loadPencil(), smooths ? loadSmooth() : null]).catch(() => [null, null])
    if (!pencil && !smoother) return fail(`${smooths ? 'Smooth' : 'The Pencil'} didn’t load. Check your connection and try again.`)
    try {
      const doc = docRef.current
      if (!doc || on !== imageRef.current) return
      // Strokes that waited for the tool to load run one after another before the drawing renders: each works on what the last one left.
      if (smoother) return smooth(smoother, doc, track, unit, reach, shapes)
      const { drawn, redrawn } = pencil!
      const picked = new Set(shapes.filter((p) => selectedIds.includes(p.id)).map((p) => p.id))
      const redraw = (d: Doc) => redrawn(d, d.paths.filter((p) => picked.has(p.id)), track, unit, smoothness, reach, { share: shareEdges, frozen: lockedSet })
      const changed = redraws && redraw(doc)
      if (changed) return editDoc((d) => (d === doc ? changed.doc : (redraw(d)?.doc ?? d)))
      const path = drawn(track, unit, smoothness)
      if (!path) return
      const id = newId()
      editDoc((d) => addShape(d, path.d, colour, path.open ? width : null, selectedIds, id).doc)
      setSelectedIds([id])
      setSelectedNodes([])
      onEdit()
    } catch (cause) {
      fail(`That didn’t work: ${cause instanceof Error ? cause.message : String(cause)}. Your drawing is unchanged.`)
    }
  }
  return { pencil: { smoothness, setSmoothness, redraws, setRedraws, strength, setStrength, note, error }, onPencil }
}
