/** Asks lib/exportsWorker.ts for an export file, with the same names and arguments as lib/exports.ts. */
import type * as Exports from './exports'
import { ExportError, type ExportedFile } from './exportSvg'
import { optimizeSvg } from './save'

/** The formats made off the page. PNG draws on a canvas, so it stays on it. */
export const OFF_THREAD = ['pdfFile', 'epsFile', 'dxfFile', 'cutFile', 'swatchesFile', 'objectsZip', 'layersZip'] as const
type Kind = (typeof OFF_THREAD)[number]
export type OffThreadAsk = { id: number; kind: Kind; args: unknown[] }
export type OffThread = { [K in Kind]: (...args: Parameters<(typeof Exports)[K]>) => Promise<ExportedFile> }

/** The worker never started: its script didn't load (offline, or a new version replaced it). */
export class NotLoaded extends Error {}

let started: Promise<Worker> | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (f: ExportedFile) => void; reject: (e: Error) => void }>()

function start(): Promise<Worker> {
  started ??= new Promise<Worker>((resolve, reject) => {
    const worker = new Worker(new URL('./exportsWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const m = e.data as { ready?: true; id?: number; file?: ExportedFile; error?: string; exportError?: boolean; optimize?: string; svgId?: number }
      if (m.ready) return resolve(worker)
      // An SVG to optimize; null (the export fails, saying so) if it can't be.
      if (m.optimize != null) {
        const reply = (svg: string | null) => worker.postMessage({ svgId: m.svgId, svg })
        return void optimizeSvg(m.optimize).then(reply, () => reply(null))
      }
      const ask = waiting.get(m.id!)
      waiting.delete(m.id!)
      if (!ask) return
      if (m.file) ask.resolve(m.file)
      else ask.reject(m.exportError ? new ExportError(m.error ?? '') : new Error(m.error))
    }
    worker.onerror = (e) => {
      e.preventDefault()
      // Before it said it was ready: it didn't load. After: it broke, and the files it was making with it.
      reject(new NotLoaded(e.message))
      for (const ask of waiting.values()) ask.reject(new Error('the export stopped unexpectedly'))
      waiting.clear()
      worker.terminate()
      started = null // the next click tries again
    }
  })
  return started
}

/** The export worker, started once it's asked for; rejects with NotLoaded when it can't start. */
export async function offThread(): Promise<OffThread> {
  const worker = await start()
  const ask =
    (kind: Kind) =>
    (...args: unknown[]) =>
      new Promise<ExportedFile>((resolve, reject) => {
        const id = nextId++
        waiting.set(id, { resolve, reject })
        worker.postMessage({ id, kind, args } satisfies OffThreadAsk)
      })
  return Object.fromEntries(OFF_THREAD.map((k) => [k, ask(k)])) as OffThread
}
