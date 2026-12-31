/**
 * Main-thread side of the tracing worker.
 *
 * Dragging a slider fires many requests a second, and a trace can take seconds.
 * Queuing them all would leave the preview minutes behind the slider. Instead
 * each channel (trace, optimize) holds at most one waiting request: a new one
 * replaces whatever was waiting, and the worker only ever starts the latest.
 * Superseded requests resolve with `null` so callers can simply ignore them.
 *
 * A trace or a symmetry search already running when a newer one arrives (or,
 * for symmetry, a trace) is stopped, not waited out (#371): the worker runs
 * them with an abort signal and pauses often enough that a stop lands within
 * tens of milliseconds. One that hasn't stopped STOP_GRACE after it started
 * has its worker replaced, as an error would.
 */
import type { StickerOptions, TraceStage } from 'inlaytrace'
import type { Settings, TraceOptions } from './presets'
import type { WorkerRequest, WorkerResponse } from './worker'

type Channel = 'trace' | 'detail' | 'optimize' | 'export' | 'symmetry' | 'blur' | 'candidate' | 'sticker'
/**
 * A request not yet sent. Its message is made when it starts (`make`), so pixels
 * are copied only for the requests the worker actually runs, not for each one
 * a slider drag supersedes while it waits (#370).
 */
type Pending = { channel: Channel; id: number; make: () => WorkerRequest; resolve: (r: WorkerResponse | null) => void; stopped?: boolean; started?: boolean }

/**
 * How long a stopped request may keep its worker busy before the worker is replaced, in ms, counted from when the
 * worker said it started it (a fresh worker may still be loading before then). Its caches (smoothing, deblurring) go
 * with it, so this is well past the longest stretch a trace runs without a pause: a few tenths of a second here, and
 * a slower phone's two or three times that.
 */
export const STOP_GRACE = 1500

/** Which running requests a newer one on `channel` stops: its own kind, and for a trace, symmetry (only needed once Mirror opens) and an area's trace at 2× (made for the last trace). */
const stops = (running: Channel, channel: Channel) => (running === 'trace' || running === 'symmetry' || running === 'detail') && (running === channel || (running !== 'trace' && channel === 'trace'))

export class TraceClient {
  private worker?: Worker
  private nextId = 1
  private busy = false
  private inFlight?: Pending
  private waiting = new Map<Channel, Pending>()
  /** Hears each stage the running trace reaches (palette, label, … fit), and null when a trace starts. */
  onStage?: (stage: TraceStage | null) => void
  private grace?: ReturnType<typeof setTimeout>

  /**
   * Created on first use, and again after dispose(): React StrictMode runs
   * effect cleanups once in development, which would otherwise leave the app
   * holding a terminated worker.
   */
  private ensureWorker() {
    if (this.worker) return this.worker
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      if (this.worker !== worker) return
      if (e.data.type === 'started') this.started(e.data.id)
      else if (e.data.type === 'stage') this.staged(e.data.id, e.data.stage)
      else this.settle(e.data)
    }
    worker.onerror = (e) => {
      // A worker that failed (to start, or ran out of memory) may never answer again: the next request gets a new one.
      worker.terminate()
      if (this.worker !== worker) return
      this.worker = undefined
      this.settle({ type: 'error', id: this.inFlight?.id ?? 0, message: e.message || 'The tracing worker failed to start.' })
    }
    this.worker = worker
    return worker
  }

  /** The request running is done (answered, failed, or given up on): resolve it, unless it was stopped, and start the next. */
  private settle(response: WorkerResponse | null) {
    clearTimeout(this.grace)
    this.grace = undefined
    const done = this.inFlight
    this.inFlight = undefined
    this.busy = false
    if (done && !done.stopped) done.resolve(response)
    this.pump()
  }

  /** Copied when the trace starts: the caller keeps its pixels for the next trace, and mustn't change them meanwhile. */
  trace(rgba: Uint8ClampedArray, width: number, height: number, options: TraceOptions) {
    return this.send('trace', (id) => ({ type: 'trace', id, rgba: rgba.slice().buffer, width, height, options }))
  }

  /** Trace the painted area again at 2× (state/pipeline/useDetail), on a channel of its own so it never replaces a trace waiting to start. */
  detail(rgba: Uint8ClampedArray, width: number, height: number, options: TraceOptions) {
    return this.send('detail', (id) => ({ type: 'trace', id, rgba: rgba.slice().buffer, width, height, options }))
  }

  /** Look for mirror and rotational symmetry in the pixels the trace uses. */
  symmetry(rgba: Uint8ClampedArray, width: number, height: number) {
    return this.send('symmetry', (id) => ({ type: 'symmetry', id, rgba: rgba.slice().buffer, width, height }))
  }

  /** How soft the image's edges are (`edgeBlur`), for the Remove blur hint. */
  blur(rgba: Uint8ClampedArray, width: number, height: number) {
    return this.send('blur', (id) => ({ type: 'blur', id, rgba: rgba.slice().buffer, width, height }))
  }

  /** Trace one target-size candidate and measure it: exported bytes, error, fills (see `TracePool.fitSize`). */
  candidate(rgba: Uint8ClampedArray, width: number, height: number, settings: Settings, scale = 1) {
    return this.send('candidate', (id) => ({ type: 'candidate', id, rgba: rgba.slice().buffer, width, height, settings, scale }))
  }

  /** A sticker's backing for the shapes as drawn (inlaytrace's `sticker`). */
  sticker(width: number, height: number, paths: { d: string; fill: string; stroke?: number }[], options: StickerOptions) {
    const shapes = paths.map(({ d, fill, stroke }) => ({ d, fill, ...(stroke ? { stroke } : {}) }))
    return this.send('sticker', (id) => ({ type: 'sticker', id, width, height, paths: shapes, options }))
  }

  /**
   * `export`: for a file being made (Download, Copy, a zip's layers), on its own channel, first in line, so the
   * preview's optimize never supersedes it. An exporter waits for each before asking the next.
   */
  optimize(svg: string, channel: 'optimize' | 'export' = 'optimize') {
    return this.send(channel, (id) => ({ type: 'optimize', id, svg }))
  }

  dispose() {
    clearTimeout(this.grace)
    this.grace = undefined
    this.worker?.terminate()
    this.worker = undefined
    if (this.inFlight && !this.inFlight.stopped) this.inFlight.resolve(null)
    this.inFlight = undefined
    // Waiting requests would otherwise stay unresolved, then be posted to the next worker.
    for (const pending of this.waiting.values()) pending.resolve(null)
    this.waiting.clear()
    this.busy = false
  }

  private send(channel: Channel, make: (id: number) => WorkerRequest) {
    const id = this.nextId++
    return new Promise<WorkerResponse | null>((resolve) => {
      this.waiting.get(channel)?.resolve(null)
      this.waiting.set(channel, { channel, id, make: () => make(id), resolve })
      const running = this.inFlight
      if (running && !running.stopped && stops(running.channel, channel)) this.stop(running)
      // A trace that has to wait its turn must not open on the last trace's closing stage.
      if (channel === 'trace') this.onStage?.(null)
      this.pump()
    })
  }

  /** Drop `channel`'s request, waiting or running (a first trace stopped by hand): it resolves null, and the worker is asked to stop it. */
  cancel(channel: Channel) {
    this.waiting.get(channel)?.resolve(null)
    this.waiting.delete(channel)
    const running = this.inFlight
    if (running && !running.stopped && running.channel === channel) this.stop(running)
    if (channel === 'trace') this.onStage?.(null)
  }

  /**
   * Stop the running request: it resolves null now, and the worker is asked to
   * drop it. The next request starts once the worker says it has, or on a new
   * worker if it hasn't within STOP_GRACE of starting it (a stretch with no pause in it).
   */
  private stop(running: Pending) {
    running.stopped = true
    running.resolve(null)
    const worker = this.worker
    if (!worker) return
    worker.postMessage({ type: 'cancel', id: running.id } satisfies WorkerRequest)
    if (running.started) this.wait(running)
  }

  /** The worker has started request `id`: if it was stopped before then, the grace starts now. */
  private started(id: number) {
    const running = this.inFlight
    if (running?.id !== id) return
    running.started = true
    if (running.stopped) this.wait(running)
  }

  /** The trace running has reached `stage`: told to `onStage`, unless it was stopped. */
  private staged(id: number, stage: TraceStage) {
    const running = this.inFlight
    if (running?.id === id && !running.stopped) this.onStage?.(stage)
  }

  /** Give the worker STOP_GRACE to drop `running`, then replace it. */
  private wait(running: Pending) {
    const worker = this.worker
    if (!worker || this.grace) return
    this.grace = setTimeout(() => {
      if (this.worker !== worker || this.inFlight !== running) return
      worker.terminate()
      this.worker = undefined
      this.settle(null)
    }, STOP_GRACE)
  }

  private pump() {
    if (this.busy) return
    // An export first (someone is waiting on a file), then traces: an optimize of a stale trace is wasted work; a sticker's
    // backing goes into the SVG, so before the optimize too. Symmetry and
    // blur last: one is only needed once the Mirror tool opens, the other is a hint.
    const channel = (['export', 'trace', 'detail', 'sticker', 'optimize', 'symmetry', 'blur', 'candidate'] as const).find((c) => this.waiting.has(c))
    if (!channel) return
    const next = this.waiting.get(channel)!
    this.waiting.delete(channel)
    this.busy = true
    this.inFlight = next
    const request = next.make()
    const transfer = 'rgba' in request ? [request.rgba] : []
    this.ensureWorker().postMessage(request, transfer)
  }
}
