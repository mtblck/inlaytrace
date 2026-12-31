/**
 * A few tracing workers side by side, for the jobs that run many traces:
 * batch tracing (one image each) and the target-size search (one candidate
 * each). A trace is synchronous inside its worker, so one worker uses one
 * core; spread over several, a batch or a size search finishes in a
 * fraction of the time. The page's own trace keeps its worker (App's
 * `client`), so the image on screen stays responsive meanwhile.
 *
 * Each worker holds a copy of one image's pixels while it traces, so the
 * pool stays small: memory grows with it, and past four the gains fade.
 */
import { TraceClient } from './client'
import type { Settings } from './presets'
import type { Candidate, Measured, SizeSearch } from './targetSize'

/**
 * At most this many workers, and the page needs a core too. Each holds an image (16 MB at 2048 × 2048, up to 41 MB at
 * fine detail's 3200 px), and tracing it takes far more: at 3200 px, about half a gigabyte for Poster or Illustration on a
 * photo and a gigabyte for Pixel (peak RSS in Node, docs/design-notes.md, #370).
 */
export const MAX_WORKERS = 4

/**
 * How many workers to run: one per core, less one for the page, between 1 and
 * MAX_WORKERS, and one per 2 GB of memory where the browser says how much
 * there is (`navigator.deviceMemory`, Chrome): a phone with eight cores and
 * 4 GB gets two, not four big traces at once.
 */
export function poolSize(cores = typeof navigator === 'undefined' ? 1 : navigator.hardwareConcurrency || 1, memoryGb = typeof navigator === 'undefined' ? undefined : (navigator as { deviceMemory?: number }).deviceMemory) {
  const byMemory = memoryGb ? Math.floor(memoryGb / 2) : MAX_WORKERS
  return Math.max(1, Math.min(MAX_WORKERS, cores - 1, byMemory))
}

/**
 * Run `task` on each of `count` items, at most `lanes.length` at once, each on
 * a lane of its own. Results come back in the items' order, whatever order
 * they finish in. Stops handing out items once `stopped()` is true.
 */
export async function inLanes<L, T>(lanes: L[], count: number, task: (lane: L, index: number) => Promise<T>, stopped: () => boolean = () => false): Promise<T[]> {
  const out = new Array<T>(count)
  let next = 0
  await Promise.all(
    lanes.map(async (lane) => {
      while (next < count && !stopped()) {
        const i = next++
        out[i] = await task(lane, i)
      }
    }),
  )
  return out
}

export class TracePool {
  readonly clients: TraceClient[]
  /** Bumped by dispose, so a search that was running notices and stops. */
  private generation = 0

  constructor(size = poolSize()) {
    this.clients = Array.from({ length: size }, () => new TraceClient())
  }

  /**
   * Search trace settings for a file under `target` bytes, tracing each step's
   * candidates side by side. The same walk as one worker would take
   * (`walkSize`), so the same answer. Null if dispose stopped it.
   */
  async fitSize(rgba: Uint8ClampedArray, width: number, height: number, settings: Settings, target: number, progress: (tried: number, best: Candidate) => void, scale = 1): Promise<{ type: 'sized'; result: SizeSearch } | { type: 'error'; message: string } | null> {
    const generation = this.generation
    const stopped = () => generation !== this.generation
    let failed = null as string | null
    // The search loads when a size is asked for, not with the page.
    const { walkSize } = await import('./targetSize')
    const result = await walkSize(
      settings,
      target,
      async (list) => {
        // One candidate failing ends the search: the other workers take no more.
        const got = await inLanes(
          this.clients,
          list.length,
          async (client, i) => {
            const r = await client.candidate(rgba, width, height, list[i], scale)
            if (r?.type !== 'candidate') failed ??= r?.type === 'error' ? r.message : 'The search stopped.'
            return r?.type === 'candidate' ? r.measured : null
          },
          () => stopped() || failed !== null,
        )
        if (stopped() || failed !== null) return null
        return got as Measured[]
      },
      (tried, best) => !stopped() && progress(tried, best),
    )
    if (stopped()) return null
    if (failed !== null) return { type: 'error', message: failed }
    return result && { type: 'sized', result }
  }

  /** Stop whatever is running: each worker is terminated, and made again on next use. */
  dispose() {
    this.generation++
    for (const c of this.clients) c.dispose()
  }
}
