/**
 * The Text tool and Type on a path: a click puts a word in the drawing, or along
 * the line or edge clicked, selected and ready to type over in the panel, and each change sets it again. The font and the
 * code that sets it load on first use, so a change is drawn when they arrive,
 * and only the last one asked for.
 */
import { useRef, useState } from 'react'
import { cleanName, newId, type Doc, type DocPath } from '../../lib/doc'
import { addShape } from '../../lib/draw'
import { loadPaper } from '../../lib/paper'
import { boxOf, parse } from '../../lib/shared'
import type { PathSpot } from '../../lib/textPath'
import type { Pt, Subpath } from '../../lib/pathdata'
import { fingerprint, TEXT_DEFAULT, TEXT_LIMITS, textOf, textScale, type TextAlong, type TextInfo, type TextStyle } from '../../lib/textShape'
import type { Tool } from '../../components/Canvas'
import type { Selection } from './useSelection'
import type { ShapeEdits } from './useShapeEdits'

export type TextInput = {
  colour: string
  /** The tool in hand, or null outside Edit shapes. */
  tool: Tool | null
  /** Which image is open: a font that lands once another one is changes nothing. */
  image: string | null
  setTool: (tool: Tool) => void
  onEdit: () => void
  /** Bring up the panel's tool options, where the text's fields are. */
  showFields: () => void
  selection: Selection
  editDoc: ShapeEdits['editDoc']
}
/** A text as the panel has it: everything but the outlines' fingerprint. */
export type TextDraft = Omit<TextInfo, 'of'>

/** What a text is called in the Layers list: its own first line, until it's renamed. */
const nameOf = (words: string) => cleanName(words.trim().split('\n')[0].slice(0, 40))

/** What a text says and how it's set, wherever it is. */
const setting = (t: TextDraft) => JSON.stringify([t.words, t.font, t.size, t.align, t.spacing, t.leading, t.along])

const several = (n: number, one: string, many: string) => (n === 1 ? one : many)
/** What to say of a text that was drawn with something left out of it. */
function leftOut(missing: string[], left = 0): string {
  const chars = missing.length ? `This font has no ${missing.slice(0, 5).map((c) => `“${c}”`).join(', ')}${missing.length > 5 ? ' and more' : ''}, so ${several(missing.length, 'it’s', 'they’re')} left out. ` : ''
  return `${chars}${left ? `The shape’s edge is too short for ${several(left, 'the last letter', `the last ${left} letters`)}. Make the text smaller to fit ${several(left, 'it', 'them')}.` : ''}`.trim()
}

const inBox = (subs: Subpath[], at: Pt, near = 0) => ((b) => at.x >= b.x0 - near && at.x <= b.x1 + near && at.y >= b.y0 - near && at.y <= b.y1 + near)(boxOf(subs))

export function useText({ colour, tool, image, setTool, onEdit, showFields, selection, editDoc }: TextInput) {
  const { docRef, selectableIds, selectedIds, setSelectedIds, setSelectedNodes } = selection
  /** The text whose words to put the keyboard in, until the panel has done it (`typed`). */
  const [typing, setTyping] = useState<string | null>(null)
  /**
   * What the panel says of a text by its id (`null`: one being added): its font is on its way, lacks a character or
   * didn't load (`tool`: only with that tool in hand). `about`: how the text it's true of is set, where it's about one that was drawn.
   */
  const [note, setNote] = useState<{ id: string | null; image: string | null; text: string; about?: string; tool?: Tool } | null>(null)
  /** How the last text was set: the next one starts the same. */
  const style = useRef<TextStyle | null>(null)
  const asked = useRef(new Map<string, number>())
  /** The text being added while its font loads: another click moves it there instead of adding a second. */
  const placing = useRef<{ id: string; image: string | null } | null>(null)
  /** The latest render's, for when a font lands. */
  const now = useRef({ editDoc, image, tool })
  now.current = { editDoc, image, tool }

  const typeIn = (id: string) => {
    setTool('select')
    setSelectedIds([id])
    setSelectedNodes([])
    setTyping(id)
    showFields()
    onEdit()
  }

  /**
   * Set `t`, then hand its outlines to `put`, unless the same text has been asked for again or another image opened
   * meanwhile. Whether it did. `of`: the text its note is about.
   */
  const draw = async (id: string, of: string | null, t: TextDraft, put: (d: string, text: TextInfo) => void): Promise<boolean> => {
    const n = (asked.current.get(id) ?? 0) + 1
    asked.current.set(id, n)
    const current = () => asked.current.get(id) === n && now.current.image === image
    const say = (text: string, about?: string) => current() && setNote((was) => (text ? { id: of, image, text, about } : was?.id === of ? null : was))
    const slow = setTimeout(() => say('Loading the font…'), 250)
    /** What to say if the step it's on fails. */
    let failed = 'Part of the app didn’t load. Your work is saved in this browser: check your connection, then reload the page.'
    try {
      const [paper, { loadFont, renderText }] = await Promise.all([loadPaper(), import('../../lib/textRender')])
      failed = 'The font didn’t load: check your connection and try again. Your drawing is unchanged.'
      const font = await loadFont(t.font)
      failed = 'This text couldn’t be drawn. Try other words or another font.'
      // Letters typed faster than a long text is set are set together.
      await new Promise((done) => setTimeout(done, 20))
      if (!current()) return false
      const { d, missing, left } = renderText(paper, font, t)
      say(leftOut(missing, left), d ? setting(t) : undefined)
      if (!d) return false
      put(d, { ...t, of: fingerprint(d) })
      return true
    } catch {
      say(failed)
      return false
    } finally {
      clearTimeout(slow)
    }
  }

  /** A change from the panel. `key`: changes that share one undo together. False when the drawing was changed meanwhile (an undo), which wins. */
  const setText = (id: string, t: TextDraft, key: string): Promise<boolean> => {
    const size = Math.min(TEXT_LIMITS.size[1], Math.max(TEXT_LIMITS.size[0], t.size * textScale(t)))
    style.current = { font: t.font, size, align: t.align, spacing: t.spacing, leading: t.leading }
    const drawn = () => docRef.current?.paths.find((p) => p.id === id)
    const before = drawn()?.text
    let overtaken = false
    return draw(id, id, t, (d, text) => {
      // Gone, or a plain shape by now: there is nothing to set. Moved while its font loaded: set it again where it is.
      const shape = drawn()
      const was = shape && textOf(shape)
      if (!was) return
      if (before && setting(was) !== setting(before)) return void (overtaken = true)
      const { at } = was
      if (at.some((v, i) => v !== t.at[i])) return void setText(id, { ...t, at }, key)
      now.current.editDoc(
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
    }).then(() => !overtaken)
  }

  /**
   * The topmost text at `at`, to type in: on one of its letters, or (`loosely`) between two. Anywhere in its box counts
   * then, but for words round a shape, whose box is the whole shape.
   */
  const textAt = (at: Pt, loosely: boolean) =>
    docRef.current?.paths.findLast((p) => {
      const t = p.text && selectableIds.has(p.id) && textOf(p)
      if (!t) return false
      const near = loosely ? t.size * textScale(t) * 0.35 : 0
      return loosely && !t.along ? inBox(parse(p.d), at) : parse(p.d).some((s) => inBox([s], at, near))
    })

  /** Add a text, just above the shapes `above` (none: on top), and take its words. */
  const place = (t: TextDraft, above: string[]) => {
    const mine = (placing.current = { id: placing.current?.image === image ? placing.current.id : newId(), image })
    const { id } = mine
    void draw(id, null, t, (d, text) => {
      // Another tool by now: they've moved on.
      if (now.current.tool !== tool) return
      now.current.editDoc((current) => {
        const next: Doc = addShape(current, d, colour, null, above, id).doc
        return { ...next, paths: next.paths.map((p) => (p.id === id ? { ...p, name: nameOf(t.words), text } : p)) }
      })
      typeIn(id)
    }).finally(() => {
      if (placing.current === mine) placing.current = null
    })
  }
  /** How the next text is set. */
  const styleNow = (doc: Doc) => style.current ?? { ...TEXT_DEFAULT, size: Math.max(1, Math.round(Math.max(doc.width, doc.height) / 10)) }

  /** The Text tool's click: the text there to type in, or a new one. */
  const onText = (at: Pt) => {
    const doc = docRef.current
    if (!doc) return
    const there = textAt(at, true)
    if (there) return typeIn(there.id)
    place({ ...styleNow(doc), words: 'Text', at: [1, 0, 0, 1, at.x, at.y] }, selectedIds)
  }

  /** Type on a path's click: the text there to type in, or a new one along `spot`, the outline there. */
  const onTextPath = (at: Pt, spot: PathSpot | null) => {
    const doc = docRef.current
    if (!doc) return
    const there = textAt(at, false)
    if (there) return typeIn(there.id)
    if (!spot) return setNote({ id: null, image, tool: 'textPath', text: 'No line or edge there. Click right on a line, or on the edge of a shape.' })
    const set = styleNow(doc)
    // Small enough for a word to fit with room to spare: a shape's edge bends under it all the way round.
    const size = Math.max(TEXT_LIMITS.size[0], Math.min(set.size, Math.round((spot.room / (spot.closed ? 6 : 3)) * 10) / 10))
    // The shape stays, so the letters stand just off it. On top of everything: round the outside they're over what's beside it.
    const off = Math.round((spot.half + size * 0.1) * 100) / 100
    place({ ...set, size, words: 'Text', at: [1, 0, 0, 1, 0, 0], along: { ...spot.along, off } }, [])
  }

  /** The handle on the canvas: text `id`'s words slid along their line, or over to its other side. One `drag`, one undo. */
  const slideText = (id: string, along: TextAlong, drag: number) => {
    const p = docRef.current?.paths.find((q) => q.id === id)
    const t = p && textOf(p)
    return t ? setText(id, { ...t, along }, `text-${id}-along-${drag}`) : Promise.resolve(false)
  }

  /** What to say under the fields of text `id`, or with the Text tool (`null`). */
  const textNote = (id: string | null) => {
    if (!note || note.id !== id || note.image !== image || (note.tool && note.tool !== tool)) return null
    const t = note.about && docRef.current?.paths.find((p) => p.id === id)?.text
    return t && setting(t) !== note.about ? null : note.text
  }
  return { onText, onTextPath, slideText, setText, typeIn, typing, typed: () => setTyping(null), textNote }
}
