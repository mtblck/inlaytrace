/**
 * An image dropped on the site's home page, handed to the app (/app/?guide&dropped):
 * the site keeps it in this browser's IndexedDB and opens the app, which takes
 * it out and opens it. Same origin, so it never leaves the device; nothing is
 * uploaded. The site's script (apps/site/src/scripts/drop.ts) imports this file,
 * so both sides agree on where it is kept.
 *
 * Its own database, apart from the session's (lib/session.ts), so neither's
 * version can block the other. Bytes, not the Blob: Safari's private windows
 * refuse a Blob in IndexedDB (WebKit bug 286561). A handoff is taken once, and
 * one older than HANDOFF_FRESH_MS is dropped unopened (a tab closed on the way).
 * The app drops any handoff left over whenever it starts without one to take,
 * and at Start over, so an image never waits on the device for a later visit.
 */

const DB = 'inlay-handoff'
const STORE = 'file'
const KEY = 'dropped'
/** How long a dropped image waits for the app to open it. */
export const HANDOFF_FRESH_MS = 5 * 60_000
/** The most the site hands over: larger images are opened in the app as usual. */
export const HANDOFF_MAX_BYTES = 50 * 1024 * 1024

type Stored = { bytes: ArrayBuffer; type: string; name: string; at: number }

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('blocked'))
  })
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = d.transaction(STORE, mode)
      const req = f(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    d.close()
  }
}

/** Keep `file` for the app. False when the browser refused (private windows, storage off) or it is too large. */
export async function giveHandoff(file: File): Promise<boolean> {
  if (file.size > HANDOFF_MAX_BYTES) return false
  try {
    const stored: Stored = { bytes: await file.arrayBuffer(), type: file.type, name: file.name, at: Date.now() }
    await run('readwrite', (s) => s.put(stored, KEY))
    return true
  } catch {
    return false
  }
}

/** Forget a handoff the app didn't take (its tab closed on the way): true once there is none. */
export async function dropHandoff(): Promise<boolean> {
  try {
    // Only where one was ever made: opening it would make an empty database for every visitor.
    if (typeof indexedDB !== 'undefined' && indexedDB.databases && !(await indexedDB.databases()).some((d) => d.name === DB)) return true
    await run('readwrite', (s) => s.delete(KEY))
    return true
  } catch {
    return false
  }
}

/** The image the site handed over, taken out so it opens once; null when there is none, it is stale, or storage refused. */
export async function takeHandoff(now = Date.now()): Promise<{ file: Blob; name: string } | null> {
  try {
    const stored = await run<Stored | undefined>('readonly', (s) => s.get(KEY))
    if (!stored) return null
    await run('readwrite', (s) => s.delete(KEY))
    // Checked as stored data, not trusted: another realm's ArrayBuffer fails instanceof.
    if (Object.prototype.toString.call(stored.bytes) !== '[object ArrayBuffer]' || typeof stored.name !== 'string' || !(now - stored.at <= HANDOFF_FRESH_MS)) return null
    return { file: new Blob([stored.bytes], { type: typeof stored.type === 'string' ? stored.type : '' }), name: stored.name }
  } catch {
    return null
  }
}
