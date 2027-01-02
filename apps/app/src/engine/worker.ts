/// <reference lib="webworker" />
/**
 * Tracing, symmetry detection and optimisation run here so a multi-second trace never blocks the
 * page. The client makes sure only the latest request is ever waiting (see client.ts), and stops a
 * trace or symmetry search that a newer request has made stale with a `cancel` message: those two
 * run with an abort signal, pausing every few milliseconds, so the message is read and they stop
 * at the next pause (#371). The rest run straight through.
 */
import { sticker, type StickerOptions, type TraceStage } from 'inlaytrace'
import { detectSymmetryAsync, edgeBlur, type Symmetry } from 'inlaytrace/experimental'
import { runTraceAsync } from './run'
import { SVGO } from './svgo'
import type { Settings, TraceOptions } from './presets'
import { lineArea } from '../lib/dashes'
import type { LineStyle } from '../lib/lineStyle'
import { measureCandidate, type Measured } from './targetSize'

/** A shape for a sticker: `line` is how its stroke is drawn. */
export type StickerPath = { d: string; fill: string; stroke?: number; line?: LineStyle }

export type WorkerRequest =
  | { type: 'trace'; id: number; rgba: ArrayBuffer; width: number; height: number; options: TraceOptions }
  | { type: 'optimize'; id: number; svg: string }
  | { type: 'symmetry'; id: number; rgba: ArrayBuffer; width: number; height: number }
  | { type: 'blur'; id: number; rgba: ArrayBuffer; width: number; height: number }
  /** One target-size candidate: traced, optimised and measured (`TracePool.fitSize` runs the search). */
  | { type: 'candidate'; id: number; rgba: ArrayBuffer; width: number; height: number; settings: Settings; scale: number }
  /** A sticker's backing (and cut line) for the shapes as drawn. */
  | { type: 'sticker'; id: number; width: number; height: number; paths: StickerPath[]; options: StickerOptions }
  /** Stop the trace or symmetry search `id`, if it is still running: it answers `cancelled`. */
  | { type: 'cancel'; id: number }

export type WorkerResponse =
  /** `smoothed`: the image's noise was smoothed away before tracing. `shaded`: soft shading was found, so Logo or Poster drew gradients unasked. */
  | { type: 'traced'; id: number; svg: string; ms: number; smoothed: boolean; shaded: boolean }
  | { type: 'optimized'; id: number; svg: string }
  | { type: 'symmetry'; id: number; found: Symmetry[] }
  /** How soft the image's edges are, in px (`edgeBlur`). */
  | { type: 'blur'; id: number; px: number }
  | { type: 'candidate'; id: number; measured: Measured }
  | { type: 'sticker'; id: number; backing: string; fill: string; cut: string | null; box: { x: number; y: number; width: number; height: number } }
  | { type: 'error'; id: number; message: string }
  /** Stopped by a `cancel` before it finished. */
  | { type: 'cancelled'; id: number }
  /** A trace or symmetry search has started (the client counts its grace for a `cancel` from here). Not an answer. */
  | { type: 'started'; id: number }
  /** The trace running has reached this stage of its work. */
  | { type: 'stage'; id: number; stage: TraceStage }

declare const self: DedicatedWorkerGlobalScope

// SVGO is ~200 KB gzipped and only needed once there is something to export,
// so it is fetched on first use rather than with the worker.
let svgo: Promise<typeof import('svgo/browser')> | undefined

/** The trace or symmetry search running, to stop on a `cancel`. */
const running = new Map<number, AbortController>()

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  if (req.type === 'cancel') return void running.get(req.id)?.abort()
  const controller = new AbortController()
  try {
    if (req.type === 'trace') {
      const start = performance.now()
      running.set(req.id, controller)
      post({ type: 'started', id: req.id })
      const { svg, smoothed, shaded } = await runTraceAsync(new Uint8Array(req.rgba), req.width, req.height, req.options, controller.signal, (stage) => post({ type: 'stage', id: req.id, stage }))
      post({ type: 'traced', id: req.id, svg, smoothed, shaded, ms: Math.round(performance.now() - start) })
    } else if (req.type === 'candidate') {
      svgo ??= import('svgo/browser')
      const { optimize } = await svgo
      const measure = (svg: string) => new TextEncoder().encode(optimize(svg, SVGO).data).length
      post({ type: 'candidate', id: req.id, measured: measureCandidate(new Uint8Array(req.rgba), req.width, req.height, req.settings, measure, req.scale) })
    } else if (req.type === 'symmetry') {
      running.set(req.id, controller)
      post({ type: 'started', id: req.id })
      post({ type: 'symmetry', id: req.id, found: await detectSymmetryAsync(new Uint8Array(req.rgba), req.width, req.height, { signal: controller.signal }) })
    } else if (req.type === 'sticker') {
      // The package draws lines round and whole: one with its own corners or ends goes as the area it covers, less its gaps (a backing is under those too).
      const paths = req.paths.map(({ line, ...p }) => {
        const d = lineArea({ ...p, line: line && { ...line, dash: undefined } })
        return d ? { d, fill: p.fill } : p
      })
      const s = sticker({ width: req.width, height: req.height, paths }, req.options)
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
    if (controller.signal.aborted) post({ type: 'cancelled', id: req.id })
    else post({ type: 'error', id: req.id, message: error instanceof Error ? error.message : String(error) })
  } finally {
    running.delete(req.id)
  }
}

const post = (message: WorkerResponse) => self.postMessage(message)
