import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSingleKey, setSingleKeys, singleKeysOn } from './singleKeys'

const press = (key: string, code = '') => ({ key, code })

describe('one-letter shortcuts', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('are on until turned off, and the choice is kept', () => {
    expect(singleKeysOn()).toBe(true)
    setSingleKeys(false)
    expect(localStorage.getItem('inlay:single-keys')).toBe('off')
    expect(singleKeysOn()).toBe(false)
    setSingleKeys(true)
    expect(singleKeysOn()).toBe(true)
    expect(localStorage.getItem('inlay:single-keys')).toBeNull()
  })

  it('stay on where storage refuses', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => setSingleKeys(false)).not.toThrow()
    expect(singleKeysOn()).toBe(true)
  })

  it('are every printable key but Space, and the physical [ ] keys on any layout', () => {
    for (const k of ['v', 'B', '3', '?', '/', '[', ']', 'ü']) expect(isSingleKey(press(k)), k).toBe(true)
    // A German keyboard's [ key types ü, its ] key +: still the brush-size keys.
    expect(isSingleKey(press('+', 'BracketRight'))).toBe(true)
    for (const k of [' ', 'Enter', 'Escape', 'Delete', 'ArrowLeft', 'Shift']) expect(isSingleKey(press(k)), k).toBe(false)
  })
})
