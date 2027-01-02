/**
 * The Text tool: a click puts a word in the drawing, selected and ready to
 * type over in the panel, and each change sets it again. The font and the
 * code that sets it load on first use, so a change is drawn when they arrive,
 * and only the last one asked for.
 */
import { useRef, useState } from 'react'
import { cleanName, newId, type Doc, type DocPath } from '../../lib/doc'
import { addShape } from '../../lib/draw'
import { loadPaper } from '../../lib/paper'
import type { Pt } from '../../lib/pathdata'
import { fingerprint, TEXT_DEFAULT, textOf, textScale, type TextInfo, type TextStyle } from '../../lib/textShape'
import { pathBounds } from '../../lib/transform'
import type { Tool } from '../../components/Canvas'
import type { Selection } from './useSelection'
import type { ShapeEdits } from './useShapeEdits'

type Input = { colour: string; setTool: (tool: Tool) => void; onEdit: () => void; selection: Selection; editDoc: ShapeEdits['editDoc'] }
/** A text as the panel has it: everything but the outlines' fingerprint. */
export type TextDraft = Omit<TextInfo, 'of'>

/** What a text is called in the Layers list: its own first line, until it's renamed. */
const nameOf = (words: string) => cleanName(words.trim().split('\n')[0].slice(0, 40))

export function useText({ colour, setTool, onEdit, selection, editDoc }: Input) {
  const { docRef, selectableIds, selectedIds, setSelectedIds, setSelectedNodes } = selection
  /** The text whose words to put the keyboard in, until the panel has done it (`typed`). */
  const [typing, setTyping] = useState<string | null>(null)
  const [textError, setTextError] = useState<string | null>(null)
  /** How the last text was set: the next one starts the same. */
  const style = useRef<TextStyle | null>(null)
  const asked = useRef(new Map<string, number>())

  const typeIn = (id: string) => {
    setTool('select')
    setSelectedIds([id])
    setSelectedNodes([])
    setTyping(id)
    onEdit()
  }

  /** Set `t`, then hand its outlines to `put`, unless the same shape has been asked for again meanwhile. Whether it did. */
  const draw = async (id: string, t: TextDraft, put: (d: string, text: TextInfo) => void): Promise<boolean> => {
    const n = (asked.current.get(id) ?? 0) + 1
    asked.current.set(id, n)
    setTextError(null)
    try {
      const [paper, { loadFont, renderText }] = await Promise.all([loadPaper(), import('../../lib/textRender')])
      const font = await loadFont(t.font)
      if (asked.current.get(id) !== n) return false
      const { d, missing } = renderText(paper, font, t)
      if (missing.length) setTextError(`This font has no ${missing.slice(0, 5).map((c) => `“${c}”`).join(', ')}${missing.length > 5 ? ' and more' : ''}, so ${missing.length === 1 ? 'it’s' : 'they’re'} left out.`)
      if (!d) return false
      put(d, { ...t, of: fingerprint(d) })
      return true
    } catch {
      if (asked.current.get(id) === n) setTextError('The font didn’t load: check your connection and try again. Your drawing is unchanged.')
      return false
    }
  }

  /** A change from the panel. `key`: changes that share one undo together. */
  const setText = (id: string, t: TextDraft, key: string): Promise<boolean> => {
    style.current = { font: t.font, size: t.size * textScale({ ...t, of: '' }), align: t.align, spacing: t.spacing, leading: t.leading }
    return draw(id, t, (d, text) => {
      // Moved while its font loaded: set it again where it is now.
      const now = docRef.current?.paths.find((p) => p.id === id)
      const at = now && textOf(now)?.at
      if (at && at.some((v, i) => v !== t.at[i])) return void setText(id, { ...t, at }, key)
      editDoc(
        (doc) => ({
          ...doc,
          paths: doc.paths.map((p): DocPath => {
            const was = p.id === id ? textOf(p) : null
            if (!was) return p
            const { name, ...rest } = p
            const next = name === nameOf(was.words) ? nameOf(t.words) : name
            return { ...rest, d, ...(next ? { name: next } : {}), text }
          }),
        }),
        key,
      )
    })
  }

  /** The Text tool's click: the text there to type in, or a new one. */
  const onText = (at: Pt) => {
    const doc = docRef.current
    if (!doc) return
    const there = doc.paths.findLast((p) => {
      if (!p.text || !selectableIds.has(p.id) || !textOf(p)) return false
      const b = pathBounds(p.d)
      return !!b && at.x >= b.x && at.x <= b.x + b.w && at.y >= b.y && at.y <= b.y + b.h
    })
    if (there) return typeIn(there.id)
    const id = newId()
    const above = selectedIds
    const set = style.current ?? { ...TEXT_DEFAULT, size: Math.max(1, Math.round(Math.max(doc.width, doc.height) / 10)) }
    const t: TextDraft = { ...set, words: 'Text', at: [1, 0, 0, 1, at.x, at.y] }
    void draw(id, t, (d, text) => {
      editDoc((current) => {
        const next: Doc = addShape(current, d, colour, null, above, id).doc
        return { ...next, paths: next.paths.map((p) => (p.id === id ? { ...p, name: nameOf(t.words), text } : p)) }
      })
      typeIn(id)
    })
  }

  return { onText, setText, typeIn, typing, typed: () => setTyping(null), textError }
}
