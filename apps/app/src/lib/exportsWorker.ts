/**
 * Makes the heavy export files (PDF, EPS, DXF, the laser cut file, swatches and the zips) off the page,
 * so a large drawing doesn't freeze it while they're built (lib/exportsClient.ts asks; lib/exports.ts makes).
 */
import { ExportError } from './exportSvg'
import { setOptimizer } from './save'
import { OFF_THREAD, type FromWorker, type ToWorker } from './exportsShared'
import * as exports from './exports'

const post = (message: FromWorker) => (self as unknown as Worker).postMessage(message)

// SVGO runs in the trace worker: the page passes each SVG on to it (lib/save.ts) and the answer back.
// The page has already tried again, so an SVG it couldn't optimize fails the export at once.
let nextSvg = 1
const optimizing = new Map<number, (svg: string | null) => void>()
setOptimizer(
  (svg) =>
    new Promise((resolve, reject) => {
      const svgId = nextSvg++
      optimizing.set(svgId, (out) => (out == null ? reject(new ExportError('Couldn’t finish the SVG. Try again.')) : resolve(out)))
      post({ optimize: svg, svgId })
    }),
)

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  if ('svgId' in e.data) {
    optimizing.get(e.data.svgId)?.(e.data.svg)
    optimizing.delete(e.data.svgId)
    return
  }
  const { id, kind, args } = e.data
  try {
    if (!OFF_THREAD.includes(kind)) throw new Error(`not made here: ${kind}`)
    const make = exports[kind] as (...a: unknown[]) => unknown
    post({ id, file: (await make(...args)) as { blob: Blob; name: string } })
  } catch (error) {
    post({ id, error: error instanceof Error ? error.message : String(error), exportError: error instanceof ExportError })
  }
}
post({ ready: true })
