/**
 * Which saved session is this tab's (lib/session.ts keeps one per tab, so two
 * open tabs never write over each other).
 *
 * A tab's slot is named in sessionStorage, which a reload keeps and a new tab
 * doesn't, and the tab holds a Web Lock on it while it's open. A new tab (or
 * one reopened after it was closed) takes over the newest slot no open tab
 * holds; a duplicated tab, whose sessionStorage names a slot its original still
 * holds, gets a copy in a slot of its own. Without Web Locks or sessionStorage
 * each page load is a new tab, and other open tabs look closed: each load
 * restores the newest slot, and Start over or pruning can delete another tab's,
 * as when there was one session per browser.
 *
 * The slot '' is the one saved before each tab had its own: it is never held.
 */
const TAB = 'inlay-tab'
const LOCK = 'inlay-tab:'

export const newSessionId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

const locks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks)

/** Hold the slot's lock while the page is open. False when another tab holds it (after `wait` ms, for a reload whose old page is still letting go). */
function claim(slot: string, wait = 0): Promise<boolean> {
  const manager = locks()
  if (!manager || !slot) return Promise.resolve(true)
  return new Promise((resolve) => {
    const held = (lock: Lock | null) => {
      resolve(!!lock)
      return lock ? new Promise<void>(() => {}) : undefined
    }
    const request = wait ? manager.request(LOCK + slot, { signal: AbortSignal.timeout(wait) }, held) : manager.request(LOCK + slot, { ifAvailable: true }, held)
    request.catch(() => resolve(false))
  })
}

/** Slots other open tabs hold. */
export async function heldSlots(): Promise<Set<string>> {
  try {
    const held = (await locks()?.query())?.held ?? []
    return new Set(held.flatMap((l) => (l.name?.startsWith(LOCK) ? [l.name.slice(LOCK.length)] : [])))
  } catch {
    return new Set()
  }
}

function remembered(): string | null {
  try {
    return sessionStorage.getItem(TAB)
  } catch {
    return null
  }
}
function remember(slot: string) {
  try {
    sessionStorage.setItem(TAB, slot)
  } catch {
    // Nothing to keep it in: the next load is a new tab.
  }
}

/** `slot` is this tab's own; `from` the slot to restore from (its own, another's to copy, or '' to move), or null for nothing. */
export type Choice = { slot: string; from: string | null }

/** Chosen once per page load, by whichever asks first. */
let choice: Promise<Choice> | null = null

async function choose(candidates: (() => Promise<string[]>) | null): Promise<Choice> {
  const before = remembered()
  if (before && (await claim(before, 1000))) return { slot: before, from: candidates ? before : null }
  let from: string | null = null
  if (candidates) {
    if (before) from = before // a duplicated tab: its original holds the slot, so it gets a copy
    else {
      // A new tab: the newest slot no open tab holds.
      const held = await heldSlots()
      for (const s of await candidates())
        if (!held.has(s) && (await claim(s))) {
          from = s
          break
        }
    }
  }
  // Its own slot is the one it took over, unless that's a duplicate's or the one from before tabs had their own.
  const slot = from && from !== before ? from : newSessionId()
  if (slot !== from) await claim(slot)
  remember(slot)
  return { slot, from }
}

/**
 * The slot to restore from, at the start: `candidates` lists the slots in
 * storage, newest first. Null when the slot was already chosen without
 * restoring (something was saved first).
 */
export function chooseRestore(candidates: () => Promise<string[]>): Promise<Choice> | null {
  if (choice) return null
  choice = choose(candidates)
  return choice
}

/** This tab's slot, for saving: the one chosen at the start, or a fresh choice that restores nothing. */
export const ownSlot = async () => (await (choice ??= choose(null))).slot
