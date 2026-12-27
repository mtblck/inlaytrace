/**
 * Makes the heavy export files (PDF, EPS, DXF, the laser cut file, swatches and the zips) off the page,
 * so a large drawing doesn't freeze it while they're built (lib/exportsClient.ts asks; lib/exports.ts makes).
 */
import { ExportError } from './exportSvg'
import { setOptimizer } from './save'
import type { FromWorker, Kind, ToWorker } from './exportsShared'
import { cutFile, dxfFile, epsFile, layersZip, objectsZip, pdfFile, swatchesFile } from './exports'

/** What it makes, by name: a plain lookup, so a message can only ever pick one of these. */
const makers = new Map<Kind, (...args: never[]) => unknown>([
  ['pdfFile', pdfFile],
  ['epsFile', epsFile],
  ['dxfFile', dxfFile],
  ['cutFile', cutFile],
  ['swatchesFile', swatchesFile],
  ['objectsZip', objectsZip],
  ['layersZip', layersZip],
])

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
    const make = makers.get(kind) as ((...a: unknown[]) => unknown) | undefined
    if (!make) throw new Error(`not made here: ${kind}`)
    post({ id, file: (await make(...args)) as { blob: Blob; name: string } })
  } catch (error) {
    post({ id, error: error instanceof Error ? error.message : String(error), exportError: error instanceof ExportError })
  }
}
post({ ready: true })
