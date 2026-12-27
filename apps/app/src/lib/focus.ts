import { useEffect, useRef, type RefObject } from 'react'

/**
 * Keyboard focus that would otherwise fall to the page (WCAG 2.4.3): when the
 * control that had it unmounts (a sample card, a guide step's Next, a deleted
 * row), focus moves to the next sensible place instead of the top of the page.
 */

/** Nothing has focus, or only the page itself: the control that had it is gone. */
export const focusLost = () => !document.activeElement || document.activeElement === document.body

/** Focus `el` if focus was lost; leaves it alone when the person has already moved on. */
export function rescueFocus(el: HTMLElement | null | undefined) {
  if (el && el.isConnected && focusLost()) el.focus({ preventScroll: true })
}

/** The canvas column's region: where focus goes once an image opens or a window over it closes. */
export const stageRegion = () => document.querySelector<HTMLElement>('[data-stage-region]')

/**
 * For a modal that unmounts rather than closes: remember what had focus when it
 * mounted and hand focus back to that (or the drawing) once it's gone, and on
 * each `step` move focus to the step's heading, or the dialog's title.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, step: unknown, titleId: string) {
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    return () => {
      requestAnimationFrame(() => rescueFocus(opener?.isConnected ? opener : stageRegion()))
    }
  }, [])
  useEffect(() => {
    const body = ref.current?.querySelector<HTMLElement>('[data-guide-body]')
    const target = body?.querySelector<HTMLElement>('h3') ?? document.getElementById(titleId)
    if (!target) return
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1
    rescueFocus(target)
  }, [ref, step, titleId])
}

/**
 * A list whose focused row can be deleted: the row now in its place (or the
 * last) takes focus, not the page. `changed` is what changes when rows do.
 * Spread the returned handlers on the list.
 */
export function useRowFocusRescue(list: RefObject<HTMLElement | null>, rowSelector: string, changed: unknown) {
  const focused = useRef(-1)
  const rows = () => [...(list.current?.querySelectorAll<HTMLButtonElement>(rowSelector) ?? [])].filter((b) => b.offsetParent && !b.disabled)
  useEffect(() => {
    if (focused.current < 0) return
    const all = rows()
    rescueFocus(all[Math.min(focused.current, all.length - 1)])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rows() reads the DOM as it is now
  }, [changed])
  return {
    onFocus: (e: React.FocusEvent) => (focused.current = rows().indexOf(e.target as HTMLButtonElement)),
    // Kept only while the focused row itself is what went away: focus moving anywhere else, even to nothing, forgets it.
    onBlur: (e: React.FocusEvent) => {
      if (e.target.isConnected) focused.current = -1
    },
  }
}
