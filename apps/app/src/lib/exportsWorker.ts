/**
 * Makes the heavy export files (PDF, EPS, DXF, the laser cut file, swatches and the zips) off the page,
 * so a large drawing doesn't freeze it while they're built (lib/exportsClient.ts asks; lib/exports.ts makes).
 */
import { ExportError, type Drawing, type ExportedFile } from './exportSvg'
import { setOptimizer } from './save'
import type { FromWorker, Kind, ToWorker } from './exportsShared'
import { loadBands } from './alongGradient'
import { cutFile, dxfFile, epsFile, layersZip, objectsZip, pdfFile, swatchesFile } from './exports'

/** The file a message asks for, each format called by name, so a message can only ever pick one of these. */
function make(kind: Kind, args: unknown[]): ExportedFile | Promise<ExportedFile> {
  const [d, a, b, c] = args as [Drawing, never, never, never]
  switch (kind) {
    case 'pdfFile':
      return pdfFile(d)
    case 'epsFile':
      return epsFile(d)
    case 'dxfFile':
      return dxfFile(d, a)
    case 'cutFile':
      return cutFile(d, a, b, c)
    case 'swatchesFile':
      return swatchesFile(d, a)
    case 'objectsZip':
      return objectsZip(d)
    case 'layersZip':
      return layersZip(d)
    default:
      throw new Error(`not made here: ${String(kind)}`)
  }
}

const post = (message: FromWorker) => (self as unknown as Worker).postMessage(message)

// SVGO runs in the trace worker: the page passes each SVG on to it (lib/save.ts) and the answer back.
// The page has already tried again, so an SVG it couldn't optimize fails the export at once.
let nextSvg = 1
const optimizing = new Map<number, { answer: (svg: string | null) => void }>()
setOptimizer(
  (svg) =>
    new Promise((resolve, reject) => {
      const svgId = nextSvg++
      optimizing.set(svgId, { answer: (out) => (out == null ? reject(new ExportError('Couldn’t finish the SVG. Try again.')) : resolve(out)) })
      post({ optimize: svg, svgId })
    }),
)

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  if ('svgId' in e.data) {
    const asked = optimizing.get(e.data.svgId)
    optimizing.delete(e.data.svgId)
    asked?.answer(e.data.svg)
    return
  }
  const { id, kind, args } = e.data
  try {
    // This worker has its own copy of the gradient-along-a-line code: its bands load before any file is made (alongGradient.ts).
    await loadBands().catch(() => {
      throw new ExportError('Part of the app didn’t load. Check your connection, then try again.')
    })
    post({ id, file: await make(kind, args) })
  } catch (error) {
    post({ id, error: error instanceof Error ? error.message : String(error), exportError: error instanceof ExportError })
  }
}
post({ ready: true })
