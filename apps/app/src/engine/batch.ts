/**
 * Batch tracing: many images, one preset, one zip. Each image is decoded here
 * (a canvas, as for one image), traced and optimised in workers of the
 * batch's own (a `TracePool`, several images at once), so the page and the
 * image on screen carry on as normal.
 */
import { zipSync, strToU8 } from 'fflate'
import { loadSource, pixelsOf } from '../lib/image'
import type { TraceClient } from './client'
import { inLanes } from './pool'
import { finerFor, maxTraceEdge, toTraceOptions, type Settings } from './presets'

/** The name an image's SVG gets in the zip: its own, with -2, -3… for repeats. */
export function zipName(file: string, index: number, used: Set<string>) {
  const base = file.replace(/\.[^.]+$/, '') || `image-${index + 1}`
  let name = `${base}.svg`
  for (let k = 2; used.has(name); k++) name = `${base}-${k}.svg`
  used.add(name)
  return name
}

/** SVGs are already vectors: a batch skips them. */
export const isSvgFile = (file: { name: string; type: string }) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)

export type BatchItem = { name: string; state: 'waiting' | 'tracing' | 'done' | 'skipped' | 'failed'; bytes?: number; message?: string }

/**
 * Trace every file with `settings` and return the zip (null if cancelled).
 * Several at once, one on each client (`TracePool`), each image decoded only
 * when a client is free for it, so only that many images' pixels are held at
 * a time. The zip lists the SVGs in the files' order, whatever order they
 * finish in. `update` hears each item's state as it changes; `cancelled` is
 * checked between images.
 */
export async function runBatch(files: File[], settings: Settings, clients: TraceClient[], update: (index: number, item: BatchItem) => void, cancelled: () => boolean): Promise<Uint8Array | null> {
  let stopped = false
  const done = await inLanes(
    clients,
    files.length,
    async (client, i): Promise<Uint8Array | null> => {
      const file = files[i]
      if (isSvgFile(file)) {
        update(i, { name: file.name, state: 'skipped', message: 'already an SVG' })
        return null
      }
      update(i, { name: file.name, state: 'tracing' })
      try {
        const source = await loadSource(file, file.name)
        let pixels
        try {
          pixels = pixelsOf(source, maxTraceEdge(settings.preset), settings.preset !== 'pixel', finerFor(settings))
        } finally {
          source.bitmap.close()
          URL.revokeObjectURL(source.url)
        }
        const { rgba, width, height } = pixels
        const traced = await client.trace(rgba, width, height, toTraceOptions(settings, pixels.upscale))
        if (!traced) {
          stopped = true
          return null
        }
        if (traced.type !== 'traced') throw new Error(traced.type === 'error' ? traced.message : 'The trace stopped.')
        const optimised = await client.optimize(traced.svg)
        if (!optimised) {
          stopped = true
          return null
        }
        const svg = strToU8(optimised.type === 'optimized' ? optimised.svg : traced.svg)
        update(i, { name: file.name, state: 'done', bytes: svg.length })
        return svg
      } catch (error) {
        update(i, { name: file.name, state: 'failed', message: error instanceof Error ? error.message : String(error) })
        return null
      }
    },
    () => stopped || cancelled(),
  )
  if (stopped || cancelled()) return null
  // Named in the files' order: two files with the same name keep both, "logo.svg", "logo-2.svg".
  const out: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  done.forEach((svg, i) => {
    if (svg) out[zipName(files[i].name, i, used)] = svg
  })
  return Object.keys(out).length ? zipSync(out, { level: 6 }) : new Uint8Array(0)
}
