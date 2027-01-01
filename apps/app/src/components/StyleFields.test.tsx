// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ShownPath } from '../lib/doc'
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
