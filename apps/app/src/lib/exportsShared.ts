/** What the page and the export worker (lib/exportsClient.ts, lib/exportsWorker.ts) say to each other. */

/** The formats made off the page. PNG draws on a canvas, so it stays on it. */
export const OFF_THREAD = ['pdfFile', 'epsFile', 'dxfFile', 'cutFile', 'swatchesFile', 'objectsZip', 'layersZip'] as const
export type Kind = (typeof OFF_THREAD)[number]

/** Page → worker: make a file; or the answer to an SVG it asked to have optimized (null: it couldn't be). */
export type ToWorker = { id: number; kind: Kind; args: unknown[] } | { svgId: number; svg: string | null }
/** Worker → page: started; a file or why not; or an SVG to optimize in the trace worker. */
export type FromWorker =
  | { ready: true }
  | { id: number; file: { blob: Blob; name: string } }
  | { id: number; error: string; exportError: boolean }
  | { optimize: string; svgId: number }
