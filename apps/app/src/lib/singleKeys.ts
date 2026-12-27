/**
 * Whether one-letter shortcuts (V for Select, B for Brush…) are on: WCAG 2.1.4
 * asks for a way to turn them off, for speech input and for keys pressed by
 * mistake. Shortcuts with Ctrl or ⌘, and Delete, Esc, Enter and the arrows,
 * stay on either way. Remembered in this browser.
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

/** A key that only works as a one-letter shortcut: a letter, a digit, or [ and ]. */
export const isSingleKey = (key: string) => /^[a-z0-9[\]]$/i.test(key)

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
