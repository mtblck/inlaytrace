// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Pending } from '../../state/useOpening'
import { ConfirmDialog } from './ConfirmDialog'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const setPending = vi.fn()
beforeEach(() => {
  // jsdom has the element but not its methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  setPending.mockClear()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const show = (pending: Pending) => act(() => root.render(<ConfirmDialog pending={pending} setPending={setPending} />))
const press = (name: string) => act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click())

it('asks in an open dialog, and runs only on the confirm button', () => {
  const run = vi.fn()
  show({ title: 'Start over?', message: 'It can’t be undone.', confirm: 'Start over', run })
  expect(host.querySelector('dialog')!.open).toBe(true)
  expect(document.activeElement!.textContent).toBe('Keep editing')
  press('Keep editing')
  expect(setPending).toHaveBeenLastCalledWith(null)
  expect(run).not.toHaveBeenCalled()
  press('Start over')
  expect(run).toHaveBeenCalledOnce()
})

it('closes on a click outside it, without running', () => {
  const run = vi.fn()
  show({ title: 'Start over?', message: '', confirm: 'Start over', run })
  act(() => host.querySelector('dialog')!.click())
  expect(setPending).toHaveBeenLastCalledWith(null)
  expect(run).not.toHaveBeenCalled()
})
