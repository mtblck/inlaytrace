/**
 * Pauses inside long loops (#371). A stage that takes seconds at 3200 px is
 * written as a generator that yields every row or so; `traceAsync` lets the
 * thread do other work at those yields, and stops there when its signal
 * aborts. The synchronous calls run the same generators straight through, so
 * the two give the same result: pausing changes no answer.
 */
import type { TraceStage, TraceStep } from './inlay'

/** A long loop's steps: it yields (nothing) at each pause and returns its answer. */
export type Pauses<T> = Generator<void, T, void>

/** Run steps straight through, ignoring their pauses. */
export function finish<T>(steps: Generator<unknown, T>): T {
  for (;;) {
    const r = steps.next()
    if (r.done) return r.value
  }
}

/** A long loop's pauses as a trace's own: each one a step of `stage`, `done` through it. */
export function* within<T>(stage: TraceStage, done: number, steps: Pauses<T>): Generator<TraceStep, T> {
  for (;;) {
    const r = steps.next()
    if (r.done) return r.value
    yield { stage, done }
  }
}

/** A loop over pixels pauses once each this many (a power of two minus one, for a mask): about a millisecond's work. */
export const EVERY = 0xffff

/*
 * Keep generators thin. V8 runs a long loop in a generator slower than the same loop in a plain function
 * (10–40% here), so the loops over pixels live in plain functions, and a generator only calls them a span or a
 * row at a time and pauses in between. `spans` and `rows` do that for a closure.
 */

/** `body(from, to)` over 0 to `n`, EVERY + 1 at a time, pausing after each. */
export function* spans(n: number, body: (from: number, to: number) => void): Pauses<void> {
  for (let from = 0; from < n; from += EVERY + 1) {
    body(from, Math.min(n, from + EVERY + 1))
    yield
  }
}

/** `body(y)` for each row from `from` up to `to`, pausing after each. */
export function* rows(from: number, to: number, body: (y: number) => void): Pauses<void> {
  for (let y = from; y < to; y++) {
    body(y)
    yield
  }
}

/** Anything shaped like an AbortSignal (an AbortController's `signal`). */
export type AbortSignalLike = { readonly aborted: boolean; readonly reason?: unknown }

/** How long, in ms, steps run before letting the thread do other work. */
const SLICE_MS = 12

type Timers = {
  setImmediate?: (f: () => void) => unknown
  setTimeout: (f: () => void, ms: number) => unknown
  MessageChannel?: new () => { port1: { onmessage: (() => void) | null; close(): void }; port2: { postMessage(m: unknown): void; close(): void } }
}

/**
 * A pause that lets the thread handle what is waiting (in a worker, its next message: a newer request, or one to
 * stop) and carries on at once. Not `setTimeout(0)`, which browsers hold back 4 ms once it has called itself a few
 * times: a third of each 12 ms slice. `setImmediate` where there is one (Node), else a message to itself.
 */
function later(): Promise<void> {
  const g = globalThis as unknown as Timers
  if (g.setImmediate) return new Promise((resolve) => g.setImmediate!(resolve))
  if (g.MessageChannel) {
    const { port1, port2 } = new g.MessageChannel()
    return new Promise((resolve) => {
      port1.onmessage = () => {
        port1.close()
        port2.close()
        resolve()
      }
      port2.postMessage(0)
    })
  }
  return new Promise((resolve) => g.setTimeout(resolve, 0))
}

function stop(signal: AbortSignalLike) {
  if (!signal.aborted) return
  if (signal.reason !== undefined) throw signal.reason
  throw Object.assign(new Error('The trace was aborted.'), { name: 'AbortError' })
}

/**
 * Run steps, letting the thread do other work every SLICE_MS, and stop at the first pause after `signal` aborts
 * (rejecting with its reason). `onStep` is called with each step.
 */
export async function drive<S, T>(steps: Generator<S, T>, signal?: AbortSignalLike, onStep?: (step: S) => void): Promise<T> {
  if (signal) stop(signal)
  let since = Date.now()
  for (;;) {
    const r = steps.next()
    if (r.done) return r.value
    onStep?.(r.value)
    if (Date.now() - since >= SLICE_MS) {
      await later()
      since = Date.now()
    }
    if (signal) stop(signal)
  }
}
