/** Asks lib/exportsWorker.ts for an export file, with the same names and arguments as lib/exports.ts. */
import type * as Exports from './exports'
import { ExportError, type Drawing, type ExportedFile } from './exportSvg'
import { flatDrawing } from './flat'
import { optimizeSvg } from './save'
import { OFF_THREAD, type FromWorker, type Kind, type ToWorker } from './exportsShared'

export type OffThread = { [K in Kind]: (...args: Parameters<(typeof Exports)[K]>) => Promise<ExportedFile> }

/** The worker never started: its script didn't load (offline, or a new version replaced it). Said beside the button. */
export class NotLoaded extends ExportError {
  constructor() {
    super('Couldn’t make that file: its part of the app didn’t load. Check the connection and try again.')
  }
}

let started: Promise<Worker> | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (f: ExportedFile) => void; reject: (e: Error) => void }>()

function start(): Promise<Worker> {
  started ??= new Promise<Worker>((resolve, reject) => {
    const worker = new Worker(new URL('./exportsWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const m = e.data as FromWorker
      if ('ready' in m) return resolve(worker)
      // An SVG to optimize; null (the export fails, saying so) if it can't be.
      if ('optimize' in m) {
        const reply = (svg: string | null) => worker.postMessage({ svgId: m.svgId, svg } satisfies ToWorker)
        return void optimizeSvg(m.optimize).then(reply, () => reply(null))
      }
      const ask = waiting.get(m.id)
      waiting.delete(m.id)
      if (!ask) return
      if ('file' in m) ask.resolve(m.file)
      else ask.reject(m.exportError ? new ExportError(m.error) : new Error(m.error))
    }
    worker.onerror = (e) => {
      e.preventDefault()
      // Before it said it was ready: it didn't load. After: it broke, and the files it was making with it.
      reject(new NotLoaded())
      for (const ask of waiting.values()) ask.reject(new ExportError('Couldn’t make that file: the export stopped unexpectedly. Try again.'))
      waiting.clear()
      worker.terminate()
      started = null // the next click tries again
    }
  })
  return started
}

/** The export worker, started once it's asked for; rejects with NotLoaded when it can't start. */
export async function offThread(): Promise<OffThread> {
  await start()
  const ask =
    (kind: Kind) =>
    async (...[drawing, ...options]: unknown[]) => {
      // Cropped to its masks here, where paper.js is: lines stay lines in the files that draw them with no width.
      const args = [await flatDrawing(drawing as Drawing, kind === 'dxfFile' || kind === 'cutFile'), ...options]
      // Asked for again: it may have broken and been replaced meanwhile.
      const worker = await start()
      return new Promise<ExportedFile>((resolve, reject) => {
        const id = nextId++
        waiting.set(id, { resolve, reject })
        worker.postMessage({ id, kind, args } satisfies ToWorker)
      })
    }
  return Object.fromEntries(OFF_THREAD.map((k) => [k, ask(k)])) as OffThread
}
