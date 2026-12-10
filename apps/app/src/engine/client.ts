/**
 * Main-thread side of the tracing worker.
 *
 * Dragging a slider fires many requests a second, and a trace can take seconds.
 * Queuing them all would leave the preview minutes behind the slider. Instead
 * each channel (trace, optimize) holds at most one waiting request: a new one
 * replaces whatever was waiting, and the worker only ever starts the latest.
 * Superseded requests resolve with `null` so callers can simply ignore them.
 */
import type { StickerOptions } from 'inlaytrace'
import type { Settings, TraceOptions } from './presets'
import type { WorkerRequest, WorkerResponse } from './worker'

type Channel = 'trace' | 'optimize' | 'symmetry' | 'blur' | 'candidate' | 'sticker'
type Pending = { request: WorkerRequest; resolve: (r: WorkerResponse | null) => void }

export class TraceClient {
  private worker?: Worker
  private nextId = 1
  private busy = false
  private inFlight?: Pending
  private waiting = new Map<Channel, Pending>()

  /**
   * Created on first use, and again after dispose(): React StrictMode runs
   * effect cleanups once in development, which would otherwise leave the app
   * holding a terminated worker.
   */
  private ensureWorker() {
    if (this.worker) return this.worker
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      this.inFlight?.resolve(e.data)
      this.inFlight = undefined
      this.busy = false
      this.pump()
    }
    worker.onerror = (e) => {
      // A worker that failed (to start, or ran out of memory) may never answer again: the next request gets a new one.
      worker.terminate()
      if (this.worker === worker) this.worker = undefined
      this.inFlight?.resolve({ type: 'error', id: this.inFlight.request.id, message: e.message || 'The tracing worker failed to start.' })
      this.inFlight = undefined
      this.busy = false
      this.pump()
    }
    this.worker = worker
    return worker
  }

  trace(rgba: Uint8ClampedArray, width: number, height: number, options: TraceOptions) {
    // Copy rather than transfer: the caller keeps its pixels for the next trace.
    const buffer = rgba.slice().buffer
    return this.send('trace', { type: 'trace', id: this.nextId++, rgba: buffer, width, height, options })
  }

  /** Look for mirror and rotational symmetry in the pixels the trace uses. */
  symmetry(rgba: Uint8ClampedArray, width: number, height: number) {
    return this.send('symmetry', { type: 'symmetry', id: this.nextId++, rgba: rgba.slice().buffer, width, height })
  }

  /** How soft the image's edges are (`edgeBlur`), for the Remove blur hint. */
  blur(rgba: Uint8ClampedArray, width: number, height: number) {
    return this.send('blur', { type: 'blur', id: this.nextId++, rgba: rgba.slice().buffer, width, height })
  }

  /** Trace one target-size candidate and measure it: exported bytes, error, fills (see `TracePool.fitSize`). */
  candidate(rgba: Uint8ClampedArray, width: number, height: number, settings: Settings, scale = 1) {
    return this.send('candidate', { type: 'candidate', id: this.nextId++, rgba: rgba.slice().buffer, width, height, settings, scale })
  }

  /** A sticker's backing for the shapes as drawn (inlaytrace's `sticker`). */
  sticker(width: number, height: number, paths: { d: string; fill: string; stroke?: number }[], options: StickerOptions) {
    return this.send('sticker', { type: 'sticker', id: this.nextId++, width, height, paths: paths.map(({ d, fill, stroke }) => ({ d, fill, ...(stroke ? { stroke } : {}) })), options })
  }

  optimize(svg: string) {
    return this.send('optimize', { type: 'optimize', id: this.nextId++, svg })
  }

  dispose() {
    this.worker?.terminate()
    this.worker = undefined
    this.inFlight?.resolve(null)
    this.inFlight = undefined
    // Waiting requests would otherwise stay unresolved, then be posted to the next worker.
    for (const pending of this.waiting.values()) pending.resolve(null)
    this.waiting.clear()
    this.busy = false
  }

  private send(channel: Channel, request: WorkerRequest) {
    return new Promise<WorkerResponse | null>((resolve) => {
      this.waiting.get(channel)?.resolve(null)
      this.waiting.set(channel, { request, resolve })
      this.pump()
    })
  }

  private pump() {
    if (this.busy) return
    // Traces first: an optimize of a stale trace is wasted work; a sticker's
    // backing goes into the SVG, so before the optimize too. Symmetry and
    // blur last: one is only needed once the Mirror tool opens, the other is a hint.
    const channel = (['trace', 'sticker', 'optimize', 'symmetry', 'blur', 'candidate'] as const).find((c) => this.waiting.has(c))
    if (!channel) return
    const next = this.waiting.get(channel)!
    this.waiting.delete(channel)
    this.busy = true
    this.inFlight = next
    const transfer = 'rgba' in next.request ? [next.request.rgba] : []
    this.ensureWorker().postMessage(next.request, transfer)
  }
}
