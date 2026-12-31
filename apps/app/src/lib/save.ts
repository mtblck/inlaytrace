/** Handing files to the browser, and optimizing what goes in them, in the trace worker. */
import { track } from './track'

/** Safari's canvas limit, the smallest of the browsers': anything larger fails to draw. */
export const MAX_PNG_PIXELS = 16_777_216

const onSave = new Set<() => void>()
/** Call `f` on every download from now on, until the returned function is called (state/useMake's guided count). */
export function whenSaved(f: () => void) {
  onSave.add(f)
  return () => void onSave.delete(f)
}

/** Download a file, and count it. */
export function save(blob: Blob, name: string) {
  track('downloaded')
  for (const f of onSave) f()
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Optimizes one SVG off the page; null if it was cut short (the worker restarted). */
export type Optimizer = (svg: string) => Promise<string | null>
let optimizer: Optimizer | null = null
/** The workspace hands over its trace worker (state/pipeline); tests hand over SVGO itself. */
export function setOptimizer(o: Optimizer | null) {
  optimizer = o
}

/**
 * An SVG as exported, optimized in the worker: SVGO took about a second on the page for a
 * layers zip, and the page no longer carries a copy of it. A request cut short is asked again.
 */
export function optimizeSvg(svg: string): Promise<string> {
  // One at a time: the worker keeps a single waiting export, and a second would push the first out.
  const run = queue.then(() => optimizeNow(svg))
  queue = run.catch(() => {})
  return run
}
let queue: Promise<unknown> = Promise.resolve()
async function optimizeNow(svg: string): Promise<string> {
  for (let tries = 0; tries < 3; tries++) {
    const out = optimizer && (await optimizer(svg))
    if (out != null) return out
    if (!optimizer) await new Promise((r) => setTimeout(r, 200))
  }
  throw new ExportError('Couldn’t finish the SVG. Try again.')
}
/** An export that can't be made, in words for the person who asked for it. */
export class ExportError extends Error {}
