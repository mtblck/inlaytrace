/**
 * Tracing the images of a set (state/useImageSet.ts) that aren't on screen:
 * each is decoded here (a canvas, as for one image), given its settings,
 * traced and optimised in a worker of the set's own (a `TracePool`, several
 * images at once), so the page and the image on screen carry on as normal.
 * Loads when a set first has an image to trace.
 */
import { loadSource, manyColored, pixelsOf, type Source } from '../lib/image'
import { checkOf, shapesIn } from '../lib/setCheck'
import type { CleanupOp } from '../lib/cleanup'
import type { TraceClient } from './client'
import type { TracePool } from './pool'
import type { SetItem } from '../lib/imageSet'
import { finerFor, maxTraceEdge, toTraceOptions, type Settings } from './presets'

/** What an image of a set is traced with: its own settings, or (null) the ones `pick` gives it from its pixels. */
export type TraceJob = { settings: Settings | null; cleanup?: CleanupOp[] }

/**
 * Trace one file and optimize the SVG, as a download would be. `pick` gives
 * an image that has no settings yet its own (the look guessed for it). Null
 * when the client was stopped; a failure throws, with the reason.
 */
export async function traceFile(file: File, job: TraceJob, client: TraceClient, pick: (source: Source) => Settings): Promise<{ svg: string; trace: string; settings: Settings; check: string | null } | null> {
  const opened = await loadSource(file, file.name)
  let source = opened
  let settings: Settings
  let pixels
  let kind: ReturnType<typeof manyColored> = null
  try {
    // Clean up's changes are part of the image: a set image you cleaned up is traced cleaned.
    if (job.cleanup?.length) source = await import('../lib/cleanupRun').then((m) => m.cleanedSource(opened, job.cleanup!))
    settings = job.settings ?? pick(opened)
    pixels = pixelsOf(source, maxTraceEdge(settings.preset), settings.preset !== 'pixel', finerFor(settings))
    // Measured once per image (lib/image caches it): a photo in a flat look gets a "Check this" mark.
    kind = manyColored(opened)
  } finally {
    for (const s of new Set([opened, source])) {
      s.bitmap.close()
      URL.revokeObjectURL(s.url)
    }
  }
  const { rgba, width, height } = pixels
  const traced = await client.trace(rgba, width, height, toTraceOptions(settings, pixels.upscale))
  if (!traced) return null
  if (traced.type !== 'traced') throw new Error(traced.type === 'error' ? traced.message : 'The trace stopped.')
  const optimised = await client.optimize(traced.svg)
  if (!optimised) return null
  const svg = optimised.type === 'optimized' ? optimised.svg : traced.svg
  return { svg, trace: traced.svg, settings, check: checkOf(shapesIn(svg), kind, settings.preset) }
}

/**
 * A set's background traces (state/useSetTraces.ts): every image `wanted`,
 * a few at once on the set's pool, each result laid into its image by `land`
 * (which drops it if the image has changed since). The pool is put away once
 * there's nothing left, or when the set ends meanwhile (`pool` emptied).
 */
export async function traceSet(o: {
  pool: { current: TracePool | null }
  items: () => SetItem[]
  wanted: (i: SetItem) => boolean
  land: (key: string, gen: number, change: Partial<SetItem> & { svg?: string }) => boolean
  pick: (source: Source) => Settings
  start: () => TracePool
}) {
  const { pool, items, wanted, land, pick } = o
  const claimed = new Set<string>()
  const workers = (pool.current ??= o.start())
  await Promise.all(
    workers.clients.map(async (client) => {
      for (;;) {
        const next = items().find((i) => wanted(i) && !claimed.has(i.key))
        if (!next || pool.current !== workers) return
        claimed.add(next.key)
        land(next.key, next.gen, { state: 'tracing' })
        try {
          const got = await traceFile(next.file, { settings: next.settings, cleanup: next.edits?.cleanup }, client, pick)
          // The set ended while this traced: the client started a worker again for it, so it goes too.
          if (pool.current !== workers) return client.dispose()
          if (!got) return
          land(next.key, next.gen, { state: 'done', svg: got.svg, trace: got.trace, settings: got.settings, check: got.check })
        } catch (e) {
          land(next.key, next.gen, { state: 'failed', message: e instanceof Error ? e.message : String(e) })
        } finally {
          claimed.delete(next.key)
        }
      }
    }),
  )
  // Workers hold memory: put away until there's more to trace.
  if (pool.current === workers) {
    workers.dispose()
    pool.current = null
  }
}
