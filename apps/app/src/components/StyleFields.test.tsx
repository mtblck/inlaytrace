// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ShownPath } from '../lib/doc'
import { patchLine, type LineStyle } from '../lib/lineStyle'
import { LineStyleFields } from './LineStyleFields'
import { LineFields } from './NodeFields'
import { StyleFields } from './StyleFields'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const onCommand = vi.fn<() => Promise<string | null>>()
const show = (stroke?: number) => act(() => root.render(<StyleFields paths={[{ id: 'a', d: 'M0 0L9 0', fill: '#000000', stroke } as ShownPath]} defaultStroke={2} onStyle={() => {}} onCommand={onCommand} />))
const button = () => host.querySelector<HTMLButtonElement>('[data-outline-stroke]')

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('says why Outline stroke couldn’t be done', async () => {
  show(4)
  onCommand.mockResolvedValue('That didn’t work.')
  await act(async () => button()!.click())
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('That didn’t work.')
})

it('offers Outline stroke on a line only, and keeps the keyboard’s place once it is a shape', async () => {
  // As in the app: the drawing changes after a wait, in one render with the command's end.
  function Page() {
    const [stroke, setStroke] = useState<number | undefined>(4)
    const outline = async () => {
      await Promise.resolve()
      setStroke(undefined)
      return null
    }
    return <StyleFields paths={[{ id: 'a', d: 'M0 0L9 0', fill: '#000000', stroke } as ShownPath]} defaultStroke={2} onStyle={() => {}} onCommand={outline} />
  }
  act(() => root.render(<Page />))
  button()!.focus()
  await act(async () => button()!.click())
  expect(button()).toBeNull()
  expect(document.activeElement).toBe(host.querySelector('input[type="checkbox"]'))
})

it('keeps the keyboard’s place when joining lines makes a new selection, and so new fields', async () => {
  const two = [{ id: 'a', d: 'M0 0L9 0', fill: '#000000', stroke: 2 }, { id: 'b', d: 'M12 0L20 0', fill: '#000000', stroke: 2 }] as ShownPath[]
  function Page() {
    const [paths, setPaths] = useState(two)
    const join = async () => {
      await Promise.resolve()
      setPaths([two[1]])
      return null
    }
    return <StyleFields key={paths.map((p) => p.id).join(' ')} paths={paths} defaultStroke={2} onStyle={() => {}} onCommand={join} />
  }
  act(() => root.render(<Page />))
  const button = host.querySelector<HTMLButtonElement>('[data-join-lines]')!
  expect(button.textContent).toBe('Join ends')
  button.focus()
  await act(async () => button.click())
  await new Promise((r) => requestAnimationFrame(r))
  expect(document.activeElement?.hasAttribute('data-outline-only')).toBe(true)
})

it('joins the ends picked, and says why it can’t until others are', async () => {
  const at = (...index: number[]) => act(() => root.render(<LineFields nodes={index.map((i) => ({ sub: 0, index: i }))} onCommand={onCommand} />))
  at(0, 1)
  onCommand.mockClear()
  onCommand.mockResolvedValue('Pick the two loose ends to join.')
  await act(async () => host.querySelector<HTMLButtonElement>('[data-join-ends]')!.click())
  expect(onCommand).toHaveBeenCalledWith({ kind: 'join', nodes: [{ sub: 0, index: 0 }, { sub: 0, index: 1 }] })
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('two loose ends')
  at(0, 2)
  expect(host.querySelector('[role="alert"]')).toBeNull()
})

it('takes a dash length as typed on a thick line, where it is kept in widths', () => {
  function Page() {
    const [line, setLine] = useState<LineStyle | undefined>({ dash: [3, 3] })
    return <LineStyleFields paths={[{ id: 'a', d: 'M0 0L900 0', fill: '#000000', stroke: 30, line } as ShownPath]} onStyle={(p) => setLine((l) => patchLine(l, p.line!))} />
  }
  act(() => root.render(<Page />))
  const field = host.querySelector<HTMLInputElement>('[aria-label="Dash"]')!
  const type = (v: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, v)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
  for (const v of ['1', '15', '20']) {
    type(v)
    expect(field.value).toBe(v)
  }
})

it('says what a mixed selection of lines doesn’t share', () => {
  const line = (id: string, stroke: number, cap?: 'butt') => ({ id, d: 'M0 0L9 0', fill: '#000000', stroke, line: { dash: [3, 3], ...(cap ? { cap } : {}) } }) as ShownPath
  act(() => root.render(<LineStyleFields paths={[line('a', 4, 'butt'), line('b', 8)]} onStyle={() => {}} />))
  expect(host.querySelector('[aria-label="Ends, mixed"]')).not.toBeNull()
  expect(host.querySelector('[aria-label="Corners"]')).not.toBeNull()
  expect(host.textContent).toContain('Select lines of one width')
})
