/**
 * Focus that a click takes away. A button that removes itself or turns itself off (the panel's
 * Delete, a color's Remove or Merge, Ungroup, a prompt's answer) would leave focus on the page's
 * body, so the next Tab starts again from the top. After such a click, focus moves to the control
 * that now stands where the clicked one was: one put in its place, else the next one, else the one before.
 */
import { useEffect } from 'react'

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** A field that takes typing: never where focus is put back, since the app's shortcuts (⌘Z) would go to it. */
const typed = (el: HTMLElement) => el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color'].includes(el.type))
const usable = (el: HTMLElement) => !typed(el) && el.isConnected && !(el as HTMLButtonElement).disabled && !el.closest('[inert], [hidden]') && el.checkVisibility?.() !== false

/** Whether focus has been lost: on nothing, the body, or a control that has gone or been turned off. */
export const focusLost = (doc: Document) => {
  const a = doc.activeElement as HTMLElement | null
  return !a || a === doc.body || !a.isConnected || !!(a as HTMLButtonElement).disabled
}

/**
 * Where focus goes once `before[index]` (the page's controls at the click) is lost: the first usable control in `now`
 * after the last one before it that is still there (so a Restore that took a Remove's place), else the one before.
 */
export function standIn(before: HTMLElement[], index: number, now: HTMLElement[]): HTMLElement | null {
  let prev = -1
  for (let i = index - 1; i >= 0 && prev < 0; i--) prev = now.indexOf(before[i])
  for (let j = prev + 1; j < now.length; j++) if (usable(now[j])) return now[j]
  for (let j = prev; j >= 0; j--) if (usable(now[j])) return now[j]
  return null
}

let watching: MutationObserver | undefined
function comeBack(control: HTMLElement, to: HTMLElement | null) {
  watching?.disconnect()
  const watch = (watching = new MutationObserver(() => {
    if ((control as HTMLButtonElement).disabled) return
    watch.disconnect()
    if (control.isConnected && (document.activeElement === to || focusLost(document))) control.focus()
  }))
  watch.observe(control, { attributes: true, attributeFilter: ['disabled'] })
  setTimeout(() => watch.disconnect(), 10_000)
}

/** Watch the page's clicks on controls, and put focus back when one takes it away. */
export function useFocusRescue() {
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const onClick = (e: MouseEvent) => {
      const control = (e.target as Element | null)?.closest<HTMLElement>(FOCUSABLE)
      // Only in the side panel: the canvas and the empty screen put focus where it goes themselves,
      // and a modal dialog hands it back when it closes.
      if (!control?.closest('aside') || control.closest('dialog')) return
      // Only focus the click itself took: a later loss (the next key, a tool picked meanwhile) isn't this click's.
      if (document.activeElement !== control) return
      const before = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const index = before.indexOf(control)
      if (index < 0) return
      const t = setTimeout(() => {
        timers.delete(t)
        // Only a control the click took away.
        if (!focusLost(document) || (control.isConnected && !(control as HTMLButtonElement).disabled)) return
        const to = standIn(before, index, [...document.querySelectorAll<HTMLElement>(FOCUSABLE)])
        to?.focus()
        // Turned off only while it works (Mirror, Unite): when it comes back, so does focus, unless it has moved on since.
        if (control.isConnected) comeBack(control, to)
      })
      timers.add(t)
    }
    // Captured, so it sees the control before React's handler takes it away.
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      for (const t of timers) clearTimeout(t)
      watching?.disconnect()
    }
  }, [])
}
