/**
 * The current session, kept in this browser's IndexedDB so a reload or a
 * closed tab doesn't lose work: the original image file, the trace settings
 * and the edits. It never leaves the device, and "Start over" deletes it.
 *
 * Two records: the image (written once per opened image, and only after it
 * has traced, so an image that can't be traced is never brought back) and
 * the state (settings and edits, rewritten as you work). They share an id, so
 * a state is only restored onto the image it belongs to.
 *
 * Every call is best-effort. IndexedDB can be missing or refuse (private
 * windows, storage full, blocked site data); the app then works as before.
 */
import { PRESETS, settingsFor, type Settings } from '../engine/presets'
import { PATH_DATA, checkGradient, normalizeHex } from './svg'
import { addColors } from './colors'
import { checkGroups, cleanName, validOpacity, type Doc, type Edits } from './doc'
import { checkCleanup } from './cleanup'
import { checkSticker } from './sticker'
import { fileTitle } from './image'
import type { OutsideChoice } from './svgImport'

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

export const newSessionId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/*
 * Each tab keeps its own session, under its own slot, so two open tabs never
 * write over each other. The slot's name is kept in sessionStorage, which a
 * reload keeps and a new tab doesn't, and each tab holds a Web Lock on it while
 * it's open. A new tab (or one reopened after it was closed) takes over the
 * newest slot no open tab holds; a duplicated tab, whose sessionStorage names a
 * slot its original still holds, gets a copy in a slot of its own.
 */
const TAB = 'inlay-tab'
/** Slots kept for closed tabs, newest first; older ones are deleted. */
const KEEP = 2
/** '' is the slot saved before each tab had its own. */
const imageKey = (slot: string) => (slot ? `image:${slot}` : 'image')
const stateKey = (slot: string) => (slot ? `state:${slot}` : 'state')
const lockName = (slot: string) => `inlay-tab:${slot}`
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
    const request = wait ? manager.request(lockName(slot), { signal: AbortSignal.timeout(wait) }, held) : manager.request(lockName(slot), { ifAvailable: true }, held)
    request.catch(() => resolve(false))
  })
}
/** Slots other open tabs hold. */
async function heldSlots(): Promise<Set<string>> {
  try {
    const held = (await locks()?.query())?.held ?? []
    return new Set(held.flatMap((l) => (l.name?.startsWith('inlay-tab:') ? [l.name.slice('inlay-tab:'.length)] : [])))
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
    // Without sessionStorage a reload is a new tab: it takes the newest slot no tab holds, which is still its own.
  }
}

/** This tab's slot, chosen by loadSession or, if nothing was restored, on the first save. */
let tab: Promise<string> | null = null
function ownSlot(): Promise<string> {
  tab ??= (async () => {
    const before = remembered()
    const slot = before && (await claim(before, 1000)) ? before : newSessionId()
    if (slot !== before) await claim(slot)
    remember(slot)
    return slot
  })()
  return tab
}

/** Every slot in storage (a state can be there without its image), newest first, with when its work last changed. */
async function slots(): Promise<{ slot: string; at: number }[]> {
  const keys = (await run('readonly', (s) => s.getAllKeys())).result ?? []
  const states = (await run('readonly', (s) => s.getAll() as IDBRequest<unknown[]>)).result ?? []
  const at = new Map<string, number>()
  for (const st of states) if (isObj(st) && typeof st.slot === 'string' && typeof st.at === 'number') at.set(st.slot, st.at)
  const slot = (k: IDBValidKey) => (k === 'image' || k === 'state' ? '' : typeof k === 'string' && /^(image|state):/.test(k) ? k.slice(6) : null)
  return [...new Set(keys.map(slot).filter((x) => x !== null))].map((slot) => ({ slot, at: at.get(slot) ?? 0 })).sort((a, b) => b.at - a.at)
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

export async function saveImage(image: Omit<SavedImage, 'v'>) {
  try {
    const stored = await toStored(image) // read before the transaction, which wouldn't wait for it
    const slot = await ownSlot()
    const ok = (await run('readwrite', (s) => s.put(stored, imageKey(slot)))).ok
    if (ok) {
      // Closed tabs' sessions past the newest few.
      const held = await heldSlots()
      const old = (await slots()).filter((x) => x.slot !== slot && !held.has(x.slot)).slice(KEEP)
      if (old.length) await deleteSlots(old.map((x) => x.slot) as [string, ...string[]])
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
  const gone: [string, ...string[]] = [slot, ...(await slots()).map((x) => x.slot).filter((x) => x !== slot && !held.has(x))]
  return (await deleteSlots(gone)).ok
}

/** One slot's image and state, checked and filled in; null if there's nothing usable. */
async function loadSlot(slot: string) {
  const img = fromStored((await run('readonly', (s) => s.get(imageKey(slot)) as IDBRequest<unknown>)).result)
  if (!img) return null
  const st = (await run('readonly', (s) => s.get(stateKey(slot)) as IDBRequest<unknown>)).result as SavedState | undefined
  const usable = st && st.v === VERSION && st.id === img.id
  return { image: img, settings: checkSettings(usable ? st.settings : null), edits: checkEdits(usable ? st.edits : null), title: usable ? checkTitle(st.title) : null }
}

/**
 * This tab's saved session, choosing its slot (above). `copy` is true when it
 * came from another slot and isn't in this tab's own yet, so its image has to
 * be saved again.
 */
export async function loadSession(): Promise<{ image: SavedImage; settings: Settings; edits: Edits; title: string | null; copy: boolean } | null> {
  if (tab) return null // already chosen: this tab started without restoring
  const before = remembered()
  let from: string | null = null
  let slot: string
  if (before && (await claim(before, 1000))) slot = from = before
  else {
    if (before) from = before // a duplicated tab: its original holds the slot, so it gets a copy
    else {
      // A new tab: the newest slot no open tab holds.
      const held = await heldSlots()
      for (const x of await slots())
        if (!held.has(x.slot) && (await claim(x.slot))) {
          from = x.slot
          break
        }
    }
    // Its own slot is the one it took over, unless that's a duplicate's or the one from before tabs had their own.
    slot = from && from !== before ? from : newSessionId()
    if (slot !== from) await claim(slot)
  }
  remember(slot)
  tab = Promise.resolve(slot)
  if (from === null) return null
  const saved = await loadSlot(from)
  return saved && { ...saved, copy: from !== slot }
}

/** A saved name for the image, made safe again (it becomes file names); null for anything else. */
export const checkTitle = (x: unknown): string | null => (typeof x === 'string' ? fileTitle(x) : null)

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** A saved preset's defaults, overlaid with whatever saved fields have the right type. */
export function checkSettings(x: unknown): Settings {
  const preset = isObj(x) && PRESETS.some((p) => p.id === x.preset) ? (x.preset as Settings['preset']) : 'logo'
  const out = settingsFor(preset)
  if (!isObj(x)) return out
  for (const k of ['colors', 'speckle', 'smoothing', 'corners'] as const) if (typeof x[k] === 'number' && Number.isFinite(x[k])) out[k] = x[k] as number
  if (x.threshold === null || x.threshold === 'auto' || typeof x.threshold === 'number') out.threshold = x.threshold as Settings['threshold']
  if (typeof x.lightInk === 'boolean') out.lightInk = x.lightInk
  if (typeof x.linesOnly === 'boolean') out.linesOnly = x.linesOnly
  if (typeof x.closeGaps === 'boolean') out.closeGaps = x.closeGaps
  if (typeof x.exact === 'boolean') out.exact = x.exact
  if (typeof x.removeBackground === 'boolean') out.removeBackground = x.removeBackground
  if (typeof x.ignoreHoles === 'boolean') out.ignoreHoles = x.ignoreHoles
  if (typeof x.aiUpscale === 'boolean') out.aiUpscale = x.aiUpscale
  if (typeof x.fineDetail === 'boolean') out.fineDetail = x.fineDetail
  // Saved before the guide's 2× followed the look: as set, by hand.
  if (typeof x.autoFine === 'boolean') out.autoFine = x.autoFine
  if (typeof x.deblur === 'boolean') out.deblur = x.deblur
  if (typeof x.smoothShading === 'boolean') out.smoothShading = x.smoothShading
  // Saved before noisy images were smoothed by themselves: left on, as a new image has it.
  if (typeof x.autoSmooth === 'boolean') out.autoSmooth = x.autoSmooth
  if (typeof x.keepOutlines === 'boolean') out.keepOutlines = x.keepOutlines
  if (typeof x.grayscale === 'boolean') out.grayscale = x.grayscale
  if (typeof x.recogniseText === 'boolean') out.recogniseText = x.recogniseText
  if (typeof x.strokeWidth === 'number' && Number.isFinite(x.strokeWidth) && x.strokeWidth >= 0) out.strokeWidth = x.strokeWidth
  if (x.shapes === 'stacked' || x.shapes === 'cutout' || (x.shapes === 'tiled' && (preset === 'logo' || preset === 'illustration' || preset === 'outline'))) out.shapes = x.shapes
  // Saved before Logo and Poster drew gradients by themselves: left on, as a new image has it.
  if (typeof x.autoGradients === 'boolean') out.autoGradients = x.autoGradients
  if (typeof x.gradients === 'boolean') out.gradients = x.gradients
  // Saved before Gradients was its own setting: they came with Stacked and went with Cut out.
  else if (x.shapes === 'cutout') out.gradients = false
  if (Array.isArray(x.ownColors)) out.ownColors = addColors([], x.ownColors.filter((c): c is string => typeof c === 'string'))
  if (typeof x.useOwnColors === 'boolean') out.useOwnColors = x.useOwnColors
  if (isObj(x.merge)) out.merge = Object.fromEntries(Object.entries(x.merge).filter(([a, b]) => normalizeHex(a) && typeof b === 'string' && normalizeHex(b)) as [string, string][])
  return out
}

const PATH_ID = /^[\w-]{1,64}$/

/** Saved edits with anything malformed dropped (it would become markup or file contents). */
export function checkEdits(x: unknown): Edits {
  const empty: Edits = { inks: { recolor: {}, removed: [] }, doc: null, background: null }
  if (!isObj(x)) return empty
  const inks = isObj(x.inks) ? x.inks : {}
  const recolor = isObj(inks.recolor) ? Object.fromEntries(Object.entries(inks.recolor).filter(([a, b]) => normalizeHex(a) && typeof b === 'string' && normalizeHex(b)) as [string, string][]) : {}
  const removed = Array.isArray(inks.removed) ? inks.removed.filter((h): h is string => typeof h === 'string' && !!normalizeHex(h)) : []
  const background = typeof x.background === 'string' ? normalizeHex(x.background) : null
  let doc: Doc | null = null
  const d = x.doc
  if (isObj(d) && typeof d.width === 'number' && typeof d.height === 'number' && Array.isArray(d.paths)) {
    const paths = d.paths
      // Checked as a fresh trace is (parseTrace), since they go into markup as they are.
      .filter((p): p is Doc['paths'][number] => isObj(p) && typeof p.id === 'string' && PATH_ID.test(p.id) && typeof p.d === 'string' && PATH_DATA.test(p.d) && typeof p.fill === 'string' && !!normalizeHex(p.fill))
      .map(({ id, d, fill, stroke, group, gradient, opacity, name }) => {
        const g = gradient === undefined ? null : checkGradient(gradient)
        return {
          id,
          d,
          fill: normalizeHex(fill) as string,
          ...(typeof stroke === 'number' && Number.isFinite(stroke) && stroke > 0 ? { stroke } : {}),
          ...(typeof group === 'string' && /^g\d+$/.test(group) ? { group } : {}),
          ...(g ? { gradient: g } : {}),
          ...(validOpacity(opacity) ? { opacity } : {}),
          ...(cleanName(name) ? { name: cleanName(name) } : {}),
        }
      })
    const groups = checkGroups(d.groups, paths)
    doc = { width: d.width, height: d.height, paths, ...(groups ? { groups } : {}) }
  }
  const cleanup = checkCleanup(x.cleanup)
  // Path ids only, as the doc uses them.
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((i): i is string => typeof i === 'string' && PATH_ID.test(i)))] : [])
  // Only shapes of the saved doc (they're kept with it, as setting one detaches it).
  const inDoc = new Set(doc?.paths.map((p) => p.id) ?? [])
  const hidden = ids(x.hidden).filter((i) => inDoc.has(i))
  const locked = ids(x.locked).filter((i) => inDoc.has(i))
  const sticker = checkSticker(x.sticker)
  return { inks: { recolor, removed }, doc, background, ...(cleanup?.length ? { cleanup } : {}), ...(hidden.length ? { hidden } : {}), ...(locked.length ? { locked } : {}), ...(sticker ? { sticker } : {}) }
}
