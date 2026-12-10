// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileName } from './FileName'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function show(name: string, original = name) {
  const onRename = vi.fn()
  act(() => root.render(<FileName name={name} original={original} onRename={onRename} />))
  return onRename
}
const input = () => host.querySelector('input')!
function open() {
  act(() => host.querySelector('button')!.click())
  expect(input()).not.toBeNull()
}
function type(text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    set.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const key = (k: string) => act(() => input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))
const blur = () => act(() => input().blur())

describe('renaming the image', () => {
  it('keeps a typed name on Enter, made safe', () => {
    const onRename = show('cardinal')
    open()
    type('Shop sign v2.png')
    key('Enter')
    expect(onRename).toHaveBeenCalledTimes(1)
    expect(onRename).toHaveBeenCalledWith('Shop-sign-v2')
    expect(host.querySelector('input')).toBeNull()
  })
  it('keeps it on leaving the field, too', () => {
    const onRename = show('cardinal')
    open()
    type('jay')
    blur()
    expect(onRename).toHaveBeenCalledWith('jay')
  })
  it('drops it on Escape', () => {
    const onRename = show('cardinal')
    open()
    type('nope')
    key('Escape')
    expect(onRename).not.toHaveBeenCalled()
    expect(host.querySelector('input')).toBeNull()
  })
  it('goes back to the file’s own name when cleared, or given it again', () => {
    const onRename = show('jay', 'cardinal')
    open()
    type('')
    key('Enter')
    expect(onRename).toHaveBeenLastCalledWith(null)
    open()
    type('cardinal')
    key('Enter')
    expect(onRename).toHaveBeenLastCalledWith(null)
  })
  it('leaves an untouched name alone, even one a typed name couldn’t be', () => {
    const onRename = show('-logo')
    open()
    blur()
    expect(onRename).not.toHaveBeenCalled()
  })
})
