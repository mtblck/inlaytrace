// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TEXT_DEFAULT, type TextInfo } from '../lib/textShape'
import type { TextDraft } from '../state/editing/useText'
import { TextFields } from './TextFields'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
vi.mock('../lib/textRender', () => ({
  fontFamilies: async () => [
    { family: 'Anton', kind: 'display', styles: [{ id: 'Anton-400', weight: 400 }] },
    { family: 'Montserrat', kind: 'sans', styles: [{ id: 'Montserrat-400', weight: 400 }, { id: 'Montserrat-700', weight: 700 }] },
  ],
}))

let host: HTMLDivElement
let root: Root
const start: TextInfo = { ...TEXT_DEFAULT, words: 'Text', at: [2, 0, 0, 2, 0, 0], of: 'x' }
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const sent: { t: TextDraft; key: string; land: () => void; drop: () => void }[] = []
let undo: () => void
/** The app around the fields: a change is drawn only when `land` is called, as when a font is still loading. */
function Page() {
  const [text, setText] = useState(start)
  const [typing, setTyping] = useState(true)
  undo = () => setText({ ...start })
  return <TextFields id="a" text={text} typing={typing} onTyped={() => setTyping(false)} note={null} onText={(_, t, key) => new Promise((done) => sent.push({ t, key, land: () => (setText({ ...t, of: 'y' }), done(true)), drop: () => done(false) }))} />
}
const words = () => host.querySelector<HTMLTextAreaElement>('[data-text-words]')!
const put = (el: HTMLElement, proto: typeof HTMLInputElement | typeof HTMLTextAreaElement | typeof HTMLSelectElement, v: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event(proto === HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
const show = async () => {
  sent.length = 0
  await act(async () => root.render(<Page />))
}

it('takes the keyboard, its words picked, and keeps up with typing while the drawing is behind', async () => {
  await show()
  expect(document.activeElement).toBe(words())
  expect([words().selectionStart, words().selectionEnd]).toEqual([0, 4])
  put(words(), HTMLTextAreaElement, 'H')
  put(words(), HTMLTextAreaElement, 'Hi')
  // The first change lands late: the field keeps what was typed since.
  await act(async () => sent[0].land())
  expect(words().value).toBe('Hi')
  await act(async () => sent[1].land())
  expect(words().value).toBe('Hi')
  // Typed in one go, undone in one go.
  expect(sent[0].key).toBe(sent[1].key)
  // An undo shows in the fields.
  act(() => undo())
  expect(words().value).toBe('Text')
})

it('goes back to the drawing when a change was undone before it was drawn', async () => {
  await show()
  put(words(), HTMLTextAreaElement, 'Hi')
  await act(async () => sent[0].drop())
  expect(words().value).toBe('Text')
})

it('starts a new undo step for a text picked again', async () => {
  await show()
  put(words(), HTMLTextAreaElement, 'Hi')
  // Deselected with the words still focused.
  await act(async () => root.render(null))
  const key = sent[0].key
  await show()
  put(words(), HTMLTextAreaElement, 'Ho')
  expect(sent[0].key).not.toBe(key)
})

it('sends nothing while the words are empty', async () => {
  await show()
  put(words(), HTMLTextAreaElement, '')
  expect(sent).toHaveLength(0)
  expect(host.textContent).toContain('Empty for now')
})

it('keeps the nearest weight in a new family, and types its size as it’s drawn', async () => {
  await show()
  const size = [...host.querySelectorAll('label')].find((l) => l.textContent === 'Size (px)')!.querySelector('input')!
  // Set at 48, scaled up to twice that.
  expect(size.value).toBe('96')
  put(size, HTMLInputElement, '100')
  expect(sent.at(-1)!.t.size).toBe(50)
  put(size, HTMLInputElement, '0')
  expect(sent).toHaveLength(1)
  put(host.querySelector<HTMLSelectElement>('[data-text-font]')!, HTMLSelectElement, 'Anton')
  expect(sent.at(-1)!.t.font).toBe('Anton-400')
  expect(host.querySelector<HTMLSelectElement>('[data-text-weight]')!.disabled).toBe(true)
  expect(host.querySelectorAll('[data-text-font] optgroup')).toHaveLength(5)
})

it('has where words are on their path, and flips them, only for words on one', async () => {
  await show()
  expect(host.querySelector('[data-text-along]')).toBeNull()
  const along = { d: 'M0 0L9 0', start: 0.25, off: 3, flip: false }
  await act(async () => root.render(<TextFields id="b" text={{ ...start, along }} typing={false} onTyped={() => {}} note={null} onText={async (_, t, key) => (sent.push({ t, key, land: () => {}, drop: () => {} }), true)} />))
  const [where, off] = host.querySelectorAll<HTMLInputElement>('[data-text-along] input')
  // Off it in the drawing's pixels: this text is scaled to twice its size.
  expect([where.value, off.value]).toEqual(['25', '6'])
  put(where, HTMLInputElement, '50')
  put(off, HTMLInputElement, '10')
  act(() => host.querySelector<HTMLButtonElement>('[data-text-along] button')!.click())
  expect(sent.at(-1)!.t.along).toEqual({ ...along, start: 0.5, off: 5, flip: true })
  // Along the words' own way, as the handle has it.
  put(where, HTMLInputElement, '20')
  expect(sent.at(-1)!.t.along!.start).toBeCloseTo(0.8)
})
