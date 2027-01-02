// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Tool } from '../../components/Canvas'
import { docOf, NO_EDITS, visiblePaths, type Doc, type Edits } from '../../lib/doc'
import { textOf } from '../../lib/textShape'
import { useSelection } from './useSelection'
import { useShapeEdits } from './useShapeEdits'
import { useText, type TextDraft } from './useText'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The tool's own code: whether it can be had, and whether it can draw. */
const code = { gone: false, broken: false }
/** Fonts land when a test says so, and a text is a box as wide as its words are long. */
let fonts: { ok: () => void; fail: () => void }[] = []
vi.mock('../../lib/paper', () => ({ loadPaper: async () => {
  if (code.gone) throw new TypeError('Failed to fetch dynamically imported module')
  return {}
} }))
vi.mock('../../lib/textRender', () => ({
  loadFont: () => new Promise((ok, fail) => fonts.push({ ok: () => ok({}), fail: () => fail(new Error('offline')) })),
  renderText: (_: unknown, __: unknown, t: TextDraft) => {
    if (code.broken) throw new Error('no outline')
    const [x, y] = [t.at[4], t.at[5]]
    return { d: `M${x} ${y}L${x + 10 * t.words.length} ${y}L${x} ${y + 10}Z`, missing: t.words.includes('œ') ? ['œ'] : [], ...(t.words.length > 20 ? { left: t.words.length - 20 } : {}) }
  },
}))

const images: Record<string, Doc> = {
  a: { width: 100, height: 100, paths: [{ id: 'p1', fill: '#ff0000', d: 'M0 0L9 0L9 9Z' }] },
  b: { width: 777, height: 777, paths: [{ id: 'p1', fill: '#0000ff', d: 'M0 0L5 0L5 5Z' }] },
}
let root: Root
let host: HTMLDivElement
let text: ReturnType<typeof useText>
let edit: ReturnType<typeof useShapeEdits>['editDoc']
let doc: Doc
let commits = 0
/** The undo key of each. */
let committed: (string | null | undefined)[] = []
const setTool = vi.fn()
const showFields = vi.fn()

function Probe({ image, tool }: { image: string; tool: Tool }) {
  const [all, setAll] = useState<Record<string, Edits>>({ a: NO_EDITS, b: NO_EDITS })
  const traced = images[image]
  const edits = all[image]
  const commit = (f: (e: Edits) => Edits, key?: string | null) => (commits++, committed.push(key), setAll((s) => ({ ...s, [image]: f(s[image]) })))
  doc = docOf(edits, traced)
  const selection = useSelection({ doc, shown: visiblePaths(doc, edits.inks), edits, tool, onEdit: () => {} })
  edit = useShapeEdits({ doc, traced, edits, commit, tool, selection }).editDoc
  text = useText({ colour: '#123456', tool, image, setTool, onEdit: () => {}, showFields, selection, editDoc: edit })
  return null
}
const show = (image = 'a', tool: Tool = 'text') => act(() => root.render(<Probe image={image} tool={tool} />))
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
/** Every font asked for so far lands (or fails), and what was waiting for it is drawn. */
async function land(how: 'ok' | 'fail' = 'ok') {
  await vi.waitFor(() => expect(fonts.length).toBeGreaterThan(0))
  for (const f of fonts.splice(0)) f[how]()
  await wait(40)
}
const click = (x: number, y: number) => act(async () => text.onText({ x, y }))
const shape = () => doc.paths.at(-1)!
/** A text on the drawing, and how it's set. */
async function placed() {
  show()
  await click(20, 50)
  await land()
  const { of: _, ...t } = textOf(shape())!
  return t
}

beforeEach(() => {
  fonts = []
  commits = 0
  committed = []
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('adds a text where it’s clicked, named after its words, and brings up its fields', async () => {
  await placed()
  expect(doc.paths).toHaveLength(2)
  expect(shape()).toMatchObject({ name: 'Text', fill: '#123456', text: { words: 'Text', at: [1, 0, 0, 1, 20, 50] } })
  expect(text.typing).toBe(shape().id)
  expect(setTool).toHaveBeenCalledWith('select')
  expect(showFields).toHaveBeenCalledOnce()
  // Clicked again, it's the one to type in.
  await click(22, 52)
  expect(showFields).toHaveBeenCalledTimes(2)
  expect(doc.paths).toHaveLength(2)
})

it('adds one text for two clicks before the font is there, at the second', async () => {
  show()
  await click(20, 50)
  await click(30, 60)
  await land()
  expect(doc.paths).toHaveLength(2)
  expect(textOf(shape())!.at.slice(4)).toEqual([30, 60])
  expect(commits).toBe(1)
})

it('adds nothing once another tool is in hand', async () => {
  show()
  await click(20, 50)
  show('a', 'pen')
  await land()
  expect(doc.paths).toHaveLength(1)
  expect(setTool).not.toHaveBeenCalled()
})

it('leaves another image alone when a font lands after it was opened', async () => {
  const t = await placed()
  const id = shape().id
  await act(async () => void text.setText(id, { ...t, words: 'Hello' }, 'k'))
  show('b')
  const before = commits
  await land()
  expect(commits).toBe(before)
  expect(doc).toBe(images.b)
  // The same for one being added.
  await click(20, 50)
  show('a')
  await land()
  expect(commits).toBe(before)
  expect(textOf(shape())!.words).toBe('Text')
  // A note stays with its image too.
  await click(70, 90)
  await wait(300)
  expect(text.textNote(null)).toBe('Loading the font…')
  show('b')
  expect(text.textNote(null)).toBeNull()
})

it('lets an undo win over a change whose font is still loading', async () => {
  const t = await placed()
  const id = shape().id
  const placedDoc = doc
  await act(async () => void text.setText(id, { ...t, words: 'Bœuf' }, 'k'))
  await land()
  let drawn: boolean | null = null
  await act(async () => void text.setText(id, { ...t, words: 'Bœuf', font: 'Anton-400' }, 'f').then((ok) => (drawn = ok)))
  act(() => edit(() => placedDoc))
  const before = commits
  await land()
  expect(drawn).toBe(false)
  expect(commits).toBe(before)
  expect(textOf(shape())!.words).toBe('Text')
  // What was said of the words undone goes with them.
  expect(text.textNote(id)).toBeNull()
})

it('keeps its new place when it’s moved while a font loads, and renames its layer with its words', async () => {
  const t = await placed()
  const id = shape().id
  await act(async () => void text.setText(id, { ...t, words: 'Hello' }, 'k'))
  const { moveText } = await import('../../lib/textShape')
  act(() => edit((d) => ({ ...d, paths: d.paths.map((p) => (p.id === id ? { ...p, d: `${p.d} `, text: moveText(p, { a: 1, b: 0, c: 0, d: 1, e: 5, f: 7 }, `${p.d} `) } : p)) })))
  await land()
  await land()
  expect(textOf(shape())).toMatchObject({ words: 'Hello', at: [1, 0, 0, 1, 25, 57] })
  expect(shape().name).toBe('Hello')
})

it('changes nothing, not even the undo history, for a text that has gone or been reshaped', async () => {
  const t = await placed()
  const id = shape().id
  await act(async () => void text.setText(id, { ...t, words: 'Hello' }, 'k'))
  act(() => edit((d) => ({ ...d, paths: d.paths.map((p) => (p.id === id ? { ...p, d: 'M0 0L1 1L2 0Z' } : p)) })))
  const before = commits
  await land()
  expect(commits).toBe(before)
  expect(shape().d).toBe('M0 0L1 1L2 0Z')
})

it('says when a font is slow, lacks a character or didn’t load, by the text it’s about', async () => {
  show()
  await click(20, 50)
  await wait(300)
  expect(text.textNote(null)).toBe('Loading the font…')
  await land()
  expect(text.textNote(null)).toBeNull()
  const id = shape().id
  const { of: _, ...t } = textOf(shape())!
  await act(async () => void text.setText(id, { ...t, words: 'Bœuf' }, 'k'))
  await land()
  expect(text.textNote(id)).toBe('This font has no “œ”, so it’s left out.')
  expect(text.textNote('p1')).toBeNull()
  await act(async () => void text.setText(id, { ...t, font: 'Anton-400' }, 'k'))
  await land('fail')
  expect(text.textNote(id)).toMatch(/didn’t load/)
  expect(textOf(shape())!.words).toBe('Bœuf')
})

it('blames the font only when it’s the font that failed', async () => {
  show()
  try {
    code.gone = true // an update took the old version's files off the server
    await click(20, 50)
    await wait(10)
    expect(text.textNote(null)).toMatch(/^Part of the app didn’t load.*reload the page/)
    code.gone = false
    code.broken = true
    await click(20, 50)
    await land()
    expect(text.textNote(null)).toMatch(/couldn’t be drawn/)
  } finally {
    Object.assign(code, { gone: false, broken: false })
  }
  await click(20, 50)
  await land()
  expect(text.textNote(null)).toBeNull()
  expect(textOf(shape())!.words).toBe('Text')
})

const spot = { id: 'p1', at: { x: 50, y: 50 }, up: { x: 0, y: -1 }, along: { d: 'M0 50L90 50', start: 0.5, flip: false }, room: 90, closed: false, half: 2 }
const pathClick = (x: number, y: number, on: typeof spot | null) => act(async () => text.onTextPath({ x, y }, on))

it('sets words along the line clicked, on top, just off its stroke, in a size that fits', async () => {
  show('a', 'textPath')
  await pathClick(50, 50, { ...spot, room: 24 })
  await land()
  expect(doc.paths).toHaveLength(2)
  expect(shape().text).toMatchObject({ words: 'Text', size: 8, at: [1, 0, 0, 1, 0, 0], along: { ...spot.along, off: 2.8 } })
  // What was clicked is as it was.
  expect(doc.paths[0]).toEqual(images.a.paths[0])
  expect(text.typing).toBe(shape().id)
  // Its letters clicked again: that text.
  await pathClick(2, 2, spot)
  expect(doc.paths).toHaveLength(2)
  expect(showFields).toHaveBeenCalledTimes(2)
})

it('says so when there’s no line where it was clicked, until another tool is in hand', async () => {
  show('a', 'textPath')
  await pathClick(50, 50, null)
  expect(text.textNote(null)).toMatch(/^No line or edge there/)
  expect(doc.paths).toHaveLength(1)
  show('a', 'text')
  expect(text.textNote(null)).toBeNull()
})

it('slides words along their line with a change that’s still on its way, and minds its own last step', async () => {
  show('a', 'textPath')
  await pathClick(50, 50, spot)
  await land()
  const id = shape().id
  const before = textOf(shape())!
  const line = before.along!
  const { of: _, ...t } = before
  // A font is picked and is still loading.
  await act(async () => void text.setText(id, { ...t, font: 'Anton-400' }, 'k'))
  await act(async () => void text.slideText(id, { ...line, start: 0.6 }, 1))
  await land()
  expect(textOf(shape())).toMatchObject({ font: 'Anton-400', along: { start: 0.6 } })
  // The next step is asked for before the last is on screen.
  const { slideText } = text
  await act(async () => {
    void slideText(id, { ...line, start: 0.7 }, 1).then(() => slideText(id, { ...line, start: 0.8 }, 1))
    await vi.waitFor(() => expect(fonts.length).toBe(1))
    fonts.splice(0)[0].ok()
    await vi.waitFor(() => expect(fonts.length).toBe(1))
    fonts.splice(0)[0].ok()
    await new Promise((r) => setTimeout(r, 40))
  })
  expect(textOf(shape())!.along!.start).toBe(0.8)
  // A plain shape: nothing to slide.
  expect(await text.slideText('p1', line, 2)).toBe(false)
})

it('has an undo of its own for each drag and each change in the panel', async () => {
  show('a', 'textPath')
  await pathClick(50, 50, spot)
  await land()
  const id = shape().id
  const { of: _, ...t } = textOf(shape())!
  const keys = () => committed.slice(-3)
  await act(async () => void text.setText(id, { ...t, along: { ...t.along!, flip: true } }, `text-${id}-along-7`))
  await land()
  for (const drag of [7, 8]) {
    await act(async () => void text.slideText(id, { ...t.along!, start: drag / 10 }, drag))
    await land()
  }
  expect(new Set(keys()).size).toBe(3)
})

it('keeps a size that was only made to fit a small shape to that text', async () => {
  show('a', 'textPath')
  await pathClick(50, 50, { ...spot, room: 30, closed: true })
  await land()
  const { of: _, ...t } = textOf(shape())!
  expect(t.size).toBe(5)
  await act(async () => void text.setText(shape().id, { ...t, words: 'Hi' }, 'k'))
  await land()
  await pathClick(90, 90, { ...spot, room: 900 })
  await land()
  expect(textOf(shape())!.size).toBe(10)
})

it('leaves the space inside words on a path to the Text tool, and says what had no room', async () => {
  show('a', 'textPath')
  await pathClick(50, 50, { ...spot, room: 900 })
  await land()
  const id = shape().id
  // Inside the triangle's box, far from its outline.
  show('a', 'text')
  await click(39, 9.5)
  await land()
  expect(doc.paths).toHaveLength(3)
  const { of: _, ...t } = textOf(doc.paths.find((p) => p.id === id)!)!
  await act(async () => void text.setText(id, { ...t, words: 'x'.repeat(22) }, 'k'))
  await land()
  expect(text.textNote(id)).toBe('The shape’s edge is too short for the last 2 letters. Make the text smaller, or its letter spacing tighter, to fit them.')
})
