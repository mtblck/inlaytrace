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
import { walkSize, type Candidate, type SizeSearch } from './targetSize'

/** At most this many workers: each holds an image (16 MB at 2048 × 2048), and the page needs a core too. */
export const MAX_WORKERS = 4

/** How many workers to run: one per core, less one for the page, between 1 and MAX_WORKERS. */
export function poolSize(cores = typeof navigator === 'undefined' ? 1 : navigator.hardwareConcurrency || 1) {
  return Math.max(1, Math.min(MAX_WORKERS, cores - 1))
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
    let failed: string | null = null
    const result = await walkSize(
      settings,
      target,
      async (list) => {
        const got = await inLanes(this.clients, list.length, (client, i) => client.candidate(rgba, width, height, list[i], scale), stopped)
        if (stopped()) return null
        const measured = []
        for (const r of got) {
          if (r?.type === 'candidate') measured.push(r.measured)
          else {
            failed = r?.type === 'error' ? r.message : 'The search stopped.'
            return null
          }
        }
        return measured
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
