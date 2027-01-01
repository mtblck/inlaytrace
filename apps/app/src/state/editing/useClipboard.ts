/**
 * Copy, cut and paste of shapes in Edit mode, through the browser's own
 * clipboard events, so ⌘C, ⌘X and ⌘V (and the browser's Edit menu) work as
 * in any editor. A copy is written as SVG text too, so the shapes paste into
 * Figma, Illustrator, Inkscape or a code editor. SVG text copied elsewhere
 * pastes into the drawing as shapes, centered (useOpening opens it as a new
 * file only outside Edit mode).
 *
 * The shapes themselves are kept here as well: pasting what Inlay copied
 * gives back exactly those shapes (their ids' colors in the Colors list,
 * groups, gradients), not a re-import of the SVG.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { buildSvgOf, docFromTrace, type Doc, type InkEdits } from '../../lib/doc'
import type { Clip } from '../../lib/clipboard'
import { isSvgText } from '../../lib/svgText'
import { pathBounds, translate, union } from '../../lib/transform'

// The copying itself loads with the first paste: none of it is needed to open the app.
const loadClipboard = () => import('../../lib/clipboard')

/** What was copied last, in this tab: the drawing then and the shapes' ids (drawings never change in place). Kept across images, as a clipboard is. */
let last: { from: Doc; ids: string[]; text: string; pastes: number } | null = null

/** Whether an event is meant for a text field or text the person selected on the page, not the drawing. */
function forText(e: Event) {
  const el = e.target as HTMLElement | null
  const field = !!el && ((el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color'].includes(el.type)) || el.tagName === 'TEXTAREA' || el.isContentEditable)
  const picked = e.type !== 'paste' && !!window.getSelection()?.toString()
  return field || picked || !!document.querySelector('dialog[open]')
}

type Input = {
  /** Edit mode with a drawing: anywhere else these keys keep their usual meaning. */
  active: boolean
  docRef: RefObject<Doc | null>
  selectedIds: string[]
  setSelectedIds: (ids: string[]) => void
  setSelectedNodes: (refs: []) => void
  editDoc: (f: (doc: Doc) => Doc) => void
  inks: InkEdits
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
      const { active, docRef, selectedIds, inks, editDoc, setSelectedIds } = live.current
      const doc = docRef.current
      if (!active || !doc || !selectedIds.length || forText(e)) return
      const ids = new Set(selectedIds)
      const box = union(doc.paths.filter((p) => ids.has(p.id)).map((p) => pathBounds(p.d)))
      if (!box) return
      const text = buildSvgOf(doc, inks, ids, box)
      e.clipboardData?.setData('text/plain', text)
      e.preventDefault()
      last = { from: doc, ids: selectedIds, text, pastes: 0 }
      if (e.type === 'cut') {
        const gone = new Set(selectedIds)
        editDoc((d) => ({ ...d, paths: d.paths.filter((p) => !gone.has(p.id)) }))
        setSelectedIds([])
      }
    }
    const onPaste = (e: ClipboardEvent) => {
      const { active, docRef, editDoc, setSelectedIds, setSelectedNodes } = live.current
      const doc = docRef.current
      if (!active || !doc || forText(e)) return
      // An image pasted opens or joins the set, as before (useOpening).
      if ([...(e.clipboardData?.files ?? [])].some((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml')) return
      const text = (e.clipboardData?.getData('text/plain') ?? '').trim()
      const ours = last && (text === last.text || !text) ? last : null
      if (!ours && !isSvgText(text)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      // Worked out on the drawing as it is now, as a command is (useCommands), then applied as one step.
      const place = async (clip: (m: typeof import('../../lib/clipboard'), now: Doc) => Clip | null, step: (m: typeof import('../../lib/clipboard'), now: Doc) => number) => {
        const lib = await loadClipboard()
        const now = live.current.docRef.current
        const c = now && clip(lib, now)
        if (!now || !c) return
        const d = step(lib, now)
        const r = lib.pasteClip(now, c, translate(d, d))
        editDoc(() => r.doc)
        setSelectedIds(r.selected)
        setSelectedNodes([])
      }
      const still = inPlace
      if (ours) {
        // Each paste lands a step further on while its originals are there to see; a cut's paste lands where it was.
        const n = ++ours.pastes
        void place(
          (lib) => lib.clipOf(ours.from, ours.ids),
          (lib, now) => (still || !ours.ids.some((id) => now.paths.some((q) => q.id === id)) ? 0 : lib.copyStep(now) * n),
        ).catch(() => {})
        return
      }
      void import('../../lib/svgImport')
        .then(({ importSvg }) => {
          const imported = docFromTrace(importSvg(text, 'keep').trace)
          return place((lib, now) => lib.clipOfImported(now, imported, live.current.inks), () => 0)
        })
        // SVG code that doesn't parse pastes nothing, as a text that isn't SVG doesn't.
        .catch(() => {})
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
