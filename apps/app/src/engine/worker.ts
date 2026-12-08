/// <reference lib="webworker" />
/**
 * Tracing, symmetry detection and optimisation run here so a multi-second trace never blocks the
 * page. Both are synchronous inside the worker; the client is responsible for
 * making sure only the latest request is ever waiting (see client.ts).
 */
import { detectSymmetry, edgeBlur, sticker, type StickerOptions, type Symmetry } from 'inlaytrace'
import { runTraceFull } from './run'
import { SVGO } from './svgo'
import type { Settings, TraceOptions } from './presets'
import { searchSize, type Candidate, type SizeSearch } from './targetSize'

export type WorkerRequest =
  | { type: 'trace'; id: number; rgba: ArrayBuffer; width: number; height: number; options: TraceOptions }
  | { type: 'optimize'; id: number; svg: string }
  | { type: 'symmetry'; id: number; rgba: ArrayBuffer; width: number; height: number }
  | { type: 'blur'; id: number; rgba: ArrayBuffer; width: number; height: number }
  | { type: 'size'; id: number; rgba: ArrayBuffer; width: number; height: number; settings: Settings; target: number; scale: number }
  /** A sticker's backing (and cut line) for the shapes as drawn. */
  | { type: 'sticker'; id: number; width: number; height: number; paths: { d: string; fill: string; stroke?: number }[]; options: StickerOptions }

export type WorkerResponse =
  /** `smoothed`: the image's noise was smoothed away before tracing. `shaded`: soft shading was found, so Logo or Poster drew gradients unasked. */
  | { type: 'traced'; id: number; svg: string; ms: number; smoothed: boolean; shaded: boolean }
  | { type: 'optimized'; id: number; svg: string }
  | { type: 'symmetry'; id: number; found: Symmetry[] }
  /** How soft the image's edges are, in px (`edgeBlur`). */
  | { type: 'blur'; id: number; px: number }
  | { type: 'sized'; id: number; result: SizeSearch }
  | { type: 'sticker'; id: number; backing: string; fill: string; cut: string | null; box: { x: number; y: number; width: number; height: number } }
  /** Sent while a size search runs; the request isn't finished. */
  | { type: 'progress'; id: number; tried: number; best: Candidate }
  | { type: 'error'; id: number; message: string }

declare const self: DedicatedWorkerGlobalScope

// SVGO is ~200 KB gzipped and only needed once there is something to export,
// so it is fetched on first use rather than with the worker.
let svgo: Promise<typeof import('svgo/browser')> | undefined

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  try {
    if (req.type === 'trace') {
      const start = performance.now()
      const { svg, smoothed, shaded } = runTraceFull(new Uint8Array(req.rgba), req.width, req.height, req.options)
      post({ type: 'traced', id: req.id, svg, smoothed, shaded, ms: Math.round(performance.now() - start) })
    } else if (req.type === 'size') {
      svgo ??= import('svgo/browser')
      const { optimize } = await svgo
      const measure = (svg: string) => new TextEncoder().encode(optimize(svg, SVGO).data).length
      const result = searchSize(new Uint8Array(req.rgba), req.width, req.height, req.settings, req.target, measure, (tried, best) => post({ type: 'progress', id: req.id, tried, best }), req.scale)
      post({ type: 'sized', id: req.id, result })
    } else if (req.type === 'symmetry') {
      post({ type: 'symmetry', id: req.id, found: detectSymmetry(new Uint8Array(req.rgba), req.width, req.height) })
    } else if (req.type === 'sticker') {
      const s = sticker({ width: req.width, height: req.height, paths: req.paths }, req.options)
      post({ type: 'sticker', id: req.id, backing: s.backing.d, fill: s.backing.fill, cut: s.cutLine ?? null, box: s.box })
    } else if (req.type === 'blur') {
      post({ type: 'blur', id: req.id, px: edgeBlur(new Uint8Array(req.rgba), req.width, req.height) })
    } else {
      svgo ??= import('svgo/browser')
      const { optimize } = await svgo
      const { data } = optimize(req.svg, SVGO)
      post({ type: 'optimized', id: req.id, svg: data })
    }
  } catch (error) {
    post({ type: 'error', id: req.id, message: error instanceof Error ? error.message : String(error) })
  }
}

const post = (message: WorkerResponse) => self.postMessage(message)
