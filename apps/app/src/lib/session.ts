/**
 * Each tab's session, kept in this browser's IndexedDB so a reload or a
 * closed tab doesn't lose work: the original image file, the trace settings
 * and the edits. It never leaves the device. Each tab has its own slot
 * (lib/tabSlot.ts); "Start over" deletes this tab's and those of closed tabs.
 *
 * Two records per slot: the image (written once per opened image, and only after it
 * has traced, so an image that can't be traced is never brought back) and
 * the state (settings and edits, rewritten as you work). They share an id, so
 * a state is only restored onto the image it belongs to.
 *
 * Every call is best-effort. IndexedDB can be missing or refuse (private
 * windows, storage full, blocked site data); the app then works as before.
 */
import type { Settings } from '../engine/presets'
import type { Edits } from './doc'
import type { OutsideChoice } from './svgImport'
import { chooseRestore, heldSlots, newSessionId, ownSlot } from './tabSlot'

const VERSION = 1
/** `outside`: an SVG's shapes outside its artboard, deleted or kept (asked once it opened). */
export type SavedImage = { v: number; id: string; file: Blob; name: string; outside?: OutsideChoice }
/**
 * The image as stored: its bytes, not the file. Safari's private windows refuse
 * a Blob in IndexedDB (WebKit bug 286561), so nothing was kept there. Sessions
 * saved before that have the file itself.
 */
type StoredImage = Omit<SavedImage, 'file'> & ({ bytes: ArrayBuffer; type: string } | { file: Blob })
/** `title`: the name you gave the image (downloads are named after it); null keeps the file's own. */
export type SavedState = { v: number; id: string; settings: Settings; edits: Edits; title?: string | null }

// Named before the rename to Inlay; kept so existing sessions still restore.
const DB = 'img-to-svg'
const STORE = 'session'

/**
 * One connection, opened on first use and kept: a save made as the page
 * unloads (a reload straight after a change) has to start its transaction in
 * that moment, and opening the database first took too long, so the save was
 * lost. A connection that closes (storage cleared, another version) is reopened.
 */
let connection: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => {
      const db = req.result
      db.onclose = () => (connection = null)
      db.onversionchange = () => {
        db.close()
        connection = null
      }
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('blocked'))
  }).catch((e) => {
    connection = null
    throw e
  })
  return connection
}

/** Run one request; undefined if storage refused. `ok` is true when the transaction committed. */
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<{ ok: boolean; result?: T }> {
  try {
    const db = await open()
    const result = await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = f(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
      // Commit now rather than when the event loop is next idle, which an unloading page may not reach.
      tx.commit?.()
    })
    return { ok: true, result }
  } catch {
    return { ok: false }
  }
}

export { newSessionId }
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** Slots kept for closed tabs, newest first; older ones are deleted. */
const KEEP = 2
/** '' is the slot saved before each tab had its own. */
const imageKey = (slot: string) => (slot ? `image:${slot}` : 'image')
const stateKey = (slot: string) => (slot ? `state:${slot}` : 'state')

/** Every slot in storage (a state can be there without its image), newest first by when its work last changed. */
async function slots(): Promise<string[]> {
  const keys = (await run('readonly', (s) => s.getAllKeys())).result ?? []
  // The states only: getAll() would read every image's bytes as well.
  const states = (await run('readonly', (s) => s.getAll(IDBKeyRange.bound('state:', 'state:\uffff')) as IDBRequest<unknown[]>)).result ?? []
  const at = new Map<string, number>()
  for (const st of states) if (isObj(st) && typeof st.slot === 'string' && typeof st.at === 'number') at.set(st.slot, st.at)
  const slot = (k: IDBValidKey) => (k === 'image' || k === 'state' ? '' : typeof k === 'string' && /^(image|state):/.test(k) ? k.slice(6) : null)
  return [...new Set(keys.map(slot).filter((x) => x !== null))].sort((a, b) => (at.get(b) ?? 0) - (at.get(a) ?? 0))
}
/** Images with their states, in one transaction, so there's never a moment with only one gone. */
const deleteSlots = (gone: [string, ...string[]]) =>
  run('readwrite', (s) => {
    let last!: IDBRequest<undefined>
    for (const slot of gone) {
      s.delete(imageKey(slot))
      last = s.delete(stateKey(slot))
    }
    return last
  })
/** The session saved before each tab had its own, moved into this tab's slot in one transaction. */
async function moveOld(slot: string) {
  try {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      // Not through run(), which commits at once: the puts are made once the reads are back.
      const tx = db.transaction(STORE, 'readwrite')
      const s = tx.objectStore(STORE)
      const image = s.get('image')
      const state = s.get('state')
      image.onsuccess = () => {
        if (image.result !== undefined) s.put(image.result, imageKey(slot))
        s.delete('image')
      }
      state.onsuccess = () => {
        if (isObj(state.result)) s.put({ ...state.result, slot, at: Date.now() }, stateKey(slot))
        s.delete('state')
      }
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } catch {
    // Left where it was: it's still restored, just not moved.
  }
}

export async function saveImage(image: Omit<SavedImage, 'v'>) {
  try {
    const stored = await toStored(image) // read before the transaction, which wouldn't wait for it
    const slot = await ownSlot()
    const ok = (await run('readwrite', (s) => s.put(stored, imageKey(slot)))).ok
    if (ok) {
      // Closed tabs' sessions past the newest few.
      const held = await heldSlots()
      const old = (await slots()).filter((x) => x !== slot && !held.has(x)).slice(KEEP)
      if (old.length) await deleteSlots(old as [string, ...string[]])
    }
    return ok
  } catch {
    return false // the file changed or went away since it was opened
  }
}
/**
 * The state is written as the page unloads, so it mustn't wait for anything
 * that isn't ready: once the slot is known (it is from the first image save),
 * awaiting it takes no time.
 */
export async function saveState(state: Omit<SavedState, 'v'>) {
  const slot = await ownSlot()
  return (await run('readwrite', (s) => s.put({ v: VERSION, ...state, slot, at: Date.now() }, stateKey(slot)))).ok
}
export const toStored = async ({ file, ...rest }: Omit<SavedImage, 'v'>): Promise<StoredImage> => ({ v: VERSION, ...rest, bytes: await file.arrayBuffer(), type: file.type })
// By its tag, not instanceof: a structured clone can come back from another realm's ArrayBuffer (as in tests).
const isBuffer = (x: unknown): x is ArrayBuffer => Object.prototype.toString.call(x) === '[object ArrayBuffer]'
/** The stored image with its file again; null for anything that isn't one. */
export function fromStored(x: unknown): SavedImage | null {
  if (!isObj(x) || x.v !== VERSION || typeof x.name !== 'string' || typeof x.id !== 'string') return null
  const file = x.file instanceof Blob ? x.file : isBuffer(x.bytes) ? new Blob([x.bytes], { type: typeof x.type === 'string' ? x.type : '' }) : null
  return file && { v: VERSION, id: x.id, name: x.name, file, ...(x.outside === 'keep' || x.outside === 'delete' ? { outside: x.outside } : {}) }
}
/** This tab's session only: what another open tab shows stays theirs. */
export const forgetImage = async () => (await deleteSlots([await ownSlot()])).ok
/**
 * This tab's session and those of closed tabs (a new tab would bring those
 * back). Other open tabs keep theirs.
 */
export async function clearSession() {
  const slot = await ownSlot()
  const held = await heldSlots()
  const gone: [string, ...string[]] = [slot, ...(await slots()).filter((x) => x !== slot && !held.has(x))]
  return (await deleteSlots(gone)).ok
}

/** One slot's image and state, checked and filled in; null if there's nothing usable. */
async function loadSlot(slot: string) {
  const img = fromStored((await run('readonly', (s) => s.get(imageKey(slot)) as IDBRequest<unknown>)).result)
  if (!img) return null
  const st = (await run('readonly', (s) => s.get(stateKey(slot)) as IDBRequest<unknown>)).result as SavedState | undefined
  const usable = st && st.v === VERSION && st.id === img.id
  // The checks load with a saved session, not with the page.
  const { checkEdits, checkSettings, checkTitle } = await import('./sessionCheck')
  return { image: img, settings: checkSettings(usable ? st.settings : null), edits: checkEdits(usable ? st.edits : null), title: usable ? checkTitle(st.title) : null }
}

/**
 * This tab's saved session, choosing its slot (lib/tabSlot.ts). `copy` is true
 * when it came from another tab's slot and isn't in this tab's own yet, so its
 * image has to be saved again.
 */
export async function loadSession(): Promise<{ image: SavedImage; settings: Settings; edits: Edits; title: string | null; copy: boolean } | null> {
  const choosing = chooseRestore(slots)
  if (!choosing) return null // this tab saved before anything was restored
  const { slot, from } = await choosing
  if (from === null) return null
  if (from === '') {
    await moveOld(slot)
    const moved = await loadSlot(slot)
    if (moved) return { ...moved, copy: false }
    const saved = await loadSlot('') // the move failed
    return saved && { ...saved, copy: true }
  }
  const saved = await loadSlot(from)
  return saved && { ...saved, copy: from !== slot }
}
