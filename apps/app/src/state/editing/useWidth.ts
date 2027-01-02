/** The Width tool: the width point in hand, and a line drawn again with its widths changed. Each change is one undo step. */
import { useEffect, useRef, useState } from 'react'
import type { Doc, DocPath } from '../../lib/doc'
import { loadPaper } from '../../lib/paper'
import { fingerprint } from '../../lib/textShape'
import { drawnAs, variedOf, type Varied } from '../../lib/width'
import type { Tool } from '../../components/Canvas'
import type { Selection } from './useSelection'

// Loaded with the tool, ahead of the first drag.
const loadOutline = () => import('../../lib/outline')

/** A width point of line `id`, by its place in the line's list. */
export type WidthPick = { id: string; index: number }
type Input = { tool: Tool | null; selection: Selection; editDoc: (f: (doc: Doc) => Doc, key?: string | null) => void }

export function useWidth({ tool, selection, editDoc }: Input) {
  const { docRef, selectedIds, setSelectedIds, setSelectedNodes } = selection
  const [picked, setPicked] = useState<WidthPick | null>(null)
  const [note, setNote] = useState<string | null>(null)
  /** Is the note more than a word on what was just seen to happen? A phone's bar has little room, and shows it then. */
  const [loud, setLoud] = useState(false)
  const busy = useRef(false)
  /** A number typed while the last was still being drawn: the newest is drawn next. */
  const waiting = useRef<(() => void) | null>(null)
  /** The left side's share of the point's width, for when it's typed back up from 0. */
  const share = useRef<{ of: string; l: number } | null>(null)
  useEffect(() => {
    setPicked(null)
    setNote(null)
    if (tool === 'width') void Promise.all([loadPaper(), loadOutline()]).catch(() => {})
  }, [tool])
  // The same words twice running are told apart, or a screen reader would say them once.
  const say = (text: string, loud = false) => {
    setNote((was) => (was === text ? `${text}\u00a0` : text))
    setLoud(loud)
  }

  const shape = selectedIds.length === 1 && tool === 'width' ? docRef.current?.paths.find((p) => p.id === selectedIds[0]) : undefined
  const varied = (shape && variedOf(shape)) || null
  // An undo may have taken the point with it.
  const point = picked && picked.id === shape?.id ? varied?.points[picked.index] : undefined

  const pick = (id: string | null, index: number | null = null, why?: string, loud = false) => {
    if (id && (selectedIds.length !== 1 || selectedIds[0] !== id)) {
      setSelectedIds([id])
      setSelectedNodes([])
    }
    setPicked(id && index !== null ? { id, index } : null)
    if (why) say(why, loud)
    else setNote(null)
  }

  /** Line `id` drawn as `v`, or as a plain line where `v` has no points; `index` is the point in hand then. `key`: changes that share one undo. */
  const draw = async (id: string, v: Varied, index: number | null, done: string, { key = null, from }: { key?: string | null; from?: string } = {}) => {
    if (busy.current) return say('Still working on the last change. Try again in a moment.', true)
    const before = docRef.current?.paths.find((p) => p.id === id)
    if (!before) return
    if (from !== undefined && drawnAs(before) !== from) return say('The line changed during that drag. Try it again.', true)
    busy.current = true
    try {
      let next: DocPath
      const { stroke: _, line, varied: __, ...rest } = before
      if (!v.points.length) next = { ...rest, d: v.line, stroke: v.stroke, ...(v.style ? { line: v.style } : {}) }
      else {
        const loaded = await Promise.all([loadPaper(), loadOutline()]).catch(() => null)
        if (!loaded) return say('The Width tool didn’t load. Check your connection and try again.', true)
        const d = loaded[1].outlineVaried(loaded[0], v)
        if (!d) return say('That would leave nothing of the line.', true)
        next = { ...rest, d, varied: { ...v, of: fingerprint(d) } }
      }
      // Undone, or another drawing, while it loaded: the drag was for the line as it was.
      if (docRef.current?.paths.find((p) => p.id === id) !== before) return
      editDoc((doc) => ({ ...doc, paths: doc.paths.map((p) => (p.id === id ? next : p)) }), key)
      const undashed = !!line?.dash && !before.varied
      pick(id, index, undashed ? `${done} A line of varying width has no dashes, so they’re gone.` : done, undashed)
    } catch (cause) {
      say(`That didn’t work: ${cause instanceof Error ? cause.message : String(cause)}. Your drawing is unchanged.`, true)
    } finally {
      busy.current = false
      const next = waiting.current
      waiting.current = null
      // Once this change has rendered, which it starts from.
      if (next) setTimeout(next)
    }
  }

  /** The panel's number for one side of the point in hand, or both (`side` null: the whole width, its sides kept in proportion). */
  const setWidthOf = (side: 'l' | 'r' | null, w: number) => {
    if (!picked) return
    const { id, index } = picked
    const set = () => {
      const now = docRef.current?.paths.find((p) => p.id === id)
      const v = now && variedOf(now)
      const at = v?.points[index]
      if (!v || !at) return
      const all = at.l + at.r
      const of = `${id} ${index}`
      if (all > 0) share.current = { of, l: at.l / all }
      const l = share.current?.of === of ? share.current.l : 0.5
      const next = side ? { ...at, [side]: w } : { ...at, l: l * w, r: (1 - l) * w }
      void draw(id, { ...v, points: v.points.map((p, i) => (i === index ? next : p)) }, index, 'Width set.', { key: `width-${id}-${index}-${side}` })
    }
    if (busy.current) waiting.current = set
    else set()
  }
  const removePoint = () => {
    if (!picked || !varied || !point) return
    void draw(picked.id, { ...varied, points: varied.points.filter((_, i) => i !== picked.index) }, null, 'Width point removed.')
  }
  /** Back to the plain line, as wide as it was. */
  const evenOut = () => {
    if (shape && varied) void draw(shape.id, { ...varied, points: [] }, null, 'The line is one width again.')
  }
  return {
    width: { point, points: varied?.points.length ?? 0, note, loud, set: setWidthOf, removePoint, evenOut, drop: () => pick(selectedIds[0] ?? null) },
    onWidth: { picked: point ? picked : null, pick, draw: (id: string, v: Varied, index: number, from?: string) => void draw(id, v, index, 'Width changed.', { from }) },
  }
}
export type WidthState = ReturnType<typeof useWidth>
