/**
 * Tracing the images of a set (state/useImageSet.ts) that aren't on screen:
 * each is decoded here (a canvas, as for one image), given its settings,
 * traced and optimised in a worker of the set's own (a `TracePool`, several
 * images at once), so the page and the image on screen carry on as normal.
 * Loads when a set first has an image to trace.
 */
import { zipSync, strToU8 } from 'fflate'
import { loadSource, pixelsOf, type Source } from '../lib/image'
import type { CleanupOp } from '../lib/cleanup'
import type { TraceClient } from './client'
import { finerFor, maxTraceEdge, toTraceOptions, type Settings } from './presets'

/** The name an image's SVG gets in the zip: its own, with -2, -3… for repeats. */
export function zipName(file: string, index: number, used: Set<string>) {
  const base = file.replace(/\.[^.]+$/, '') || `image-${index + 1}`
  let name = `${base}.svg`
  for (let k = 2; used.has(name); k++) name = `${base}-${k}.svg`
  used.add(name)
  return name
}

/** SVGs are already vectors: a set leaves them out. */
export const isSvgFile = (file: { name: string; type: string }) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)

/** What an image of a set is traced with: its own settings, or (null) the ones `pick` gives it from its pixels. */
export type TraceJob = { settings: Settings | null; cleanup?: CleanupOp[] }

/**
 * Trace one file and optimize the SVG, as a download would be. `pick` gives
 * an image that has no settings yet its own (the look guessed for it). Null
 * when the client was stopped; a failure throws, with the reason.
 */
export async function traceFile(file: File, job: TraceJob, client: TraceClient, pick: (source: Source) => Settings): Promise<{ svg: string; settings: Settings } | null> {
  const opened = await loadSource(file, file.name)
  // Clean up's changes are part of the image: a set image you cleaned up is traced cleaned.
  const source = job.cleanup?.length ? await import('../lib/cleanupRun').then((m) => m.cleanedSource(opened, job.cleanup!)) : opened
  let settings: Settings
  let pixels
  try {
    settings = job.settings ?? pick(opened)
    pixels = pixelsOf(source, maxTraceEdge(settings.preset), settings.preset !== 'pixel', finerFor(settings))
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
  return { svg: optimised.type === 'optimized' ? optimised.svg : traced.svg, settings }
}

/** One zip of SVGs, in the order given, each named after its image (repeats kept apart). */
export function zipSvgs(entries: { name: string; svg: string }[]): Uint8Array {
  const out: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  entries.forEach((e, i) => {
    out[zipName(e.name, i, used)] = strToU8(e.svg)
  })
  return zipSync(out, { level: 6 })
}
