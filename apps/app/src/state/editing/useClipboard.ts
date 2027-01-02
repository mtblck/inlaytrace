/**
 * Copy, cut and paste of shapes in Edit mode, through the browser's own
 * clipboard events, so ⌘C, ⌘X and ⌘V (and the browser's Edit menu) work as
 * in any editor. A copy is written as SVG text too, so the shapes paste into
 * Figma, Illustrator, Inkscape or a code editor. SVG text copied elsewhere
 * pastes into the drawing as shapes, centered (useOpening opens it as a new
 * file only outside Edit mode).
 *
 * The shapes themselves are kept here as well: pasting what Inlay copied
 * gives back exactly those shapes (groups, gradients, colors), not a
 * re-import of the SVG.
 */
import { useEffect, useRef } from 'react'
import { buildSvgOf, docFromTrace, type Doc, type InkEdits } from '../../lib/doc'
import type { Clip } from '../../lib/clipboard'
import { boxOfShapes, hasMask, loneMasks } from '../../lib/mask'
import { isTextField } from '../../lib/keys'
import { isSvgText } from '../../lib/svgText'
import { translate } from '../../lib/transform'
import type { Selection } from './useSelection'
import type { ShapeEdits } from './useShapeEdits'

// The copying itself loads with the first paste: none of it is needed to open the app.
const loadClipboard = () => import('../../lib/clipboard')
type Lib = Awaited<ReturnType<typeof loadClipboard>>

/**
 * What was copied last, in this tab: the drawing and its color edits then, and
 * the shapes' ids (drawings never change in place). Kept across images, as a
 * clipboard is; used only while the clipboard still holds `text`.
 */
let last: { from: Doc; inks: InkEdits; ids: string[]; unpicked: Set<string>; text: string; pastes: number } | null = null

/** Whether an event is meant for a text field or text the person selected on the page, not the drawing. */
const forText = (e: Event) => isTextField(e.target) || (e.type !== 'paste' && !!window.getSelection()?.toString()) || !!document.querySelector('dialog[open]')

type Input = {
  /** Edit mode with a drawing: anywhere else these keys keep their usual meaning. */
  active: boolean
  selection: Selection
  editDoc: ShapeEdits['editDoc']
  inks: InkEdits
  onError: (message: string) => void
}

export function useClipboard(input: Input) {
  const live = useRef(input)
  live.current = input
  useEffect(() => {
    // ⇧⌘V pastes in place: the paste event doesn't say which keys were down, so the keydown is noted.
    let inPlace = false
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') inPlace = e.shiftKey
    }
    const onCopy = (e: ClipboardEvent) => {
      const { active, selection, inks, editDoc } = live.current
      const { selectedIds } = selection
      const doc = selection.docRef.current
      if (!active || !doc || !selectedIds.length || forText(e)) return
      // With nodes selected, Delete takes the nodes: a cut taking the whole shape instead would be a surprise.
      if (e.type === 'cut' && selection.selectedNodes.length) return
      const ids = new Set(selectedIds)
      const copied = loneMasks(doc, ids)
      const shows = boxOfShapes(copied, copied.paths.filter((p) => ids.has(p.id)))
      if (!shows) return
      // A pixel round a masked group: a clip as big as its whole page reads as no clip (svgClip.ts).
      const edge = hasMask(copied) ? 1 : 0
      const box = { x: shows.x - edge, y: shows.y - edge, w: shows.w + 2 * edge, h: shows.h + 2 * edge }
      const text = buildSvgOf(copied, inks, ids, box).trim()
      e.clipboardData?.setData('text/plain', text)
      e.preventDefault()
      last = { from: doc, inks, ids: selectedIds, unpicked: selection.unpicked(), text, pastes: 0 }
      if (e.type === 'cut') {
        editDoc((d) => ({ ...d, paths: d.paths.filter((p) => !ids.has(p.id)) }))
        selection.setSelectedIds([])
      }
    }
    /** Paste what `make` gives for the drawing as it is once everything has loaded, as one step; false if it gives nothing. */
    const place = (lib: Lib, make: (now: Doc) => { clip: Clip | null; step: number }) => {
      const { active, selection, editDoc } = live.current
      const now = selection.docRef.current
      // Left Edit mode, or closed the image, while it loaded.
      if (!active || !now) return true
      const { clip, step } = make(now)
      if (!clip) return false
      const r = lib.pasteClip(now, clip, translate(step, step))
      editDoc(() => r.doc)
      selection.setSelectedIds(r.selected)
      selection.setSelectedNodes([])
      return true
    }
    const onPaste = (e: ClipboardEvent) => {
      const still = inPlace
      inPlace = false
      const { active, selection, onError } = live.current
      if (!active || !selection.docRef.current || forText(e)) return
      // A file pasted opens or joins the set, as before (useOpening).
      if (e.clipboardData?.files.length) return
      const text = (e.clipboardData?.getData('text/plain') ?? '').trim()
      const ours = last?.text === text ? last : null
      if (!ours && !isSvgText(text)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const failed = (error: unknown) => onError(`That didn’t paste: ${error instanceof Error ? error.message : String(error)}`)
      if (ours) {
        // Each paste lands a step further on while its originals are there to see; a cut's paste lands where it was.
        const n = ++ours.pastes
        loadClipboard()
          .then((lib) =>
            place(lib, (now) => {
              const clip = lib.clipOf(ours.from, ours.ids, ours.unpicked)
              const shown = now.paths.some((p) => ours.ids.includes(p.id))
              return { clip: clip && lib.inColors(clip, ours.inks, live.current.inks), step: still || !shown ? 0 : lib.copyStep(now) * n }
            }),
          )
          .catch(failed)
        return
      }
      Promise.all([loadClipboard(), import('../../lib/svgImport')])
        .then(([lib, { importSvg }]) => {
          const imported = docFromTrace(importSvg(text, 'keep').trace)
          if (!place(lib, (now) => ({ clip: lib.clipOfImported(now, imported, live.current.inks), step: 0 }))) onError('That SVG has no shapes to paste.')
        })
        .catch(failed)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('copy', onCopy, true)
    window.addEventListener('cut', onCopy, true)
    window.addEventListener('paste', onPaste, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('copy', onCopy, true)
      window.removeEventListener('cut', onCopy, true)
      window.removeEventListener('paste', onPaste, true)
    }
  }, [])
}
