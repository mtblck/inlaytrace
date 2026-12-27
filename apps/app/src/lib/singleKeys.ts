/**
 * Whether one-letter shortcuts (V for Select, B for Brush…) are on: WCAG 2.1.4
 * asks for a way to turn them off, for speech input and for keys pressed by
 * mistake. Shortcuts with Ctrl or ⌘, and Delete, Esc, Enter, Space and the
 * arrows, stay on either way. Remembered in this browser.
 */
import { useSyncExternalStore } from 'react'

const KEY = 'inlay:single-keys'
const listeners = new Set<() => void>()

export function singleKeysOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function setSingleKeys(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, 'off')
  } catch {
    // Storage refused (a private window): it lasts until the page closes.
  }
  listeners.forEach((l) => l())
}

/**
 * A key press that is a one-character shortcut: any printable character but a space (Shift isn't a modifier
 * here, so ? counts), or the physical [ ] keys Clean up sizes the brush with, whatever the layout types there.
 */
export const isSingleKey = (e: { key: string; code: string }) => (e.key.length === 1 && e.key !== ' ') || e.code === 'BracketLeft' || e.code === 'BracketRight'

export function useSingleKeys(): boolean {
  return useSyncExternalStore(
    (on) => {
      listeners.add(on)
      return () => listeners.delete(on)
    },
    singleKeysOn,
    () => true,
  )
}
