/** "Too thin to cut" (thinParts.ts) in its worker (thinWorker.ts), for the drawing on screen (state/useThinParts.ts) and each image of a set's cut files (lib/setFiles.ts). */
import type { ThinFound } from './thinParts'
import type { Drawable } from '../lib/vectorExport'
import type { MakeCardId } from './cards'

/** The cards whose pieces a blade or a beam cuts out. */
export const THIN_CARDS: ReadonlySet<MakeCardId> = new Set(['laser', 'cricut'])

/** The check's worker, started on first use and kept; each answer goes to the ask it is for (a stale one is dropped by the hook's key). */
let worker: Worker | null = null
let asked = 0
const answers = new Map<number, (found: ThinFound | null) => void>()
export function checkThin(drawing: Drawable, least: number): Promise<ThinFound> {
  if (!worker) {
    worker = new Worker(new URL('./thinWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; found?: ThinFound }>) => {
      answers.get(e.data.id)?.(e.data.found ?? null)
      answers.delete(e.data.id)
    }
    worker.onerror = () => {
      for (const done of answers.values()) done(null)
      answers.clear()
      worker = null
    }
  }
  const id = ++asked
  return new Promise((resolve, reject) => {
    answers.set(id, (found) => (found ? resolve(found) : reject(new Error('thin check failed'))))
    worker!.postMessage({ id, drawing, least })
  })
}
