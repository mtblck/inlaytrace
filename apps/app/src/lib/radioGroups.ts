/**
 * The keyboard for every `role="radiogroup"` of `role="radio"` buttons (the
 * looks, the tool rail, segmented choices), as the ARIA radio pattern has it:
 * one Tab stop per group, on the chosen option, and the arrow keys move to the
 * next option and choose it. Done once for the page rather than in each of
 * the sixteen groups, so a new one gets it too.
 */

const GROUP = '[role="radiogroup"]'
const RADIO = '[role="radio"]'

const radiosOf = (group: Element) => [...group.querySelectorAll<HTMLElement>(RADIO)].filter((r) => r.closest(GROUP) === group)
const usable = (r: HTMLElement) => !(r as HTMLButtonElement).disabled && r.getAttribute('aria-disabled') !== 'true'

/** Only the chosen option (or the first usable one, with none chosen) is a Tab stop. */
function rove(group: Element) {
  const radios = radiosOf(group)
  const stop = radios.find((r) => r.getAttribute('aria-checked') === 'true' && usable(r)) ?? radios.find(usable)
  for (const r of radios) {
    const want = r === stop ? '0' : '-1'
    if (r.getAttribute('tabindex') !== want) r.setAttribute('tabindex', want)
  }
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

function onKey(e: KeyboardEvent) {
  const radio = (e.target as Element | null)?.closest?.(RADIO) as HTMLElement | null
  const group = radio?.closest(GROUP)
  if (!radio || !group || e.metaKey || e.ctrlKey || e.altKey) return
  const radios = radiosOf(group).filter(usable)
  const at = radios.indexOf(radio)
  let next: HTMLElement | undefined
  if (e.key in STEP) next = radios[(at + STEP[e.key] + radios.length) % radios.length]
  else if (e.key === 'Home') next = radios[0]
  else if (e.key === 'End') next = radios[radios.length - 1]
  if (!next) return
  // The arrows are the group's here, not the canvas's nudge.
  e.preventDefault()
  e.stopPropagation()
  next.focus()
  if (next.getAttribute('aria-checked') !== 'true') next.click()
}

/** Start it for the page: call once. Returns a stop, for tests. */
export function installRadioGroups(root: Document = document) {
  let queued = false
  const update = () => {
    queued = false
    root.querySelectorAll(GROUP).forEach(rove)
  }
  const schedule = () => {
    if (!queued) (queued = true), queueMicrotask(update)
  }
  const observer = new MutationObserver(schedule)
  observer.observe(root.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'disabled'] })
  root.addEventListener('keydown', onKey, true)
  update()
  return () => {
    observer.disconnect()
    root.removeEventListener('keydown', onKey, true)
  }
}
