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
