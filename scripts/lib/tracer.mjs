/**
 * The package's own source through Vite, as `npm run score` loads it, so the
 * scripts score what ships. `ssrLoadModule` takes a path in the app's Vite
 * root (apps/app) or an absolute one.
 */
import { join } from 'node:path'
import { createServer } from 'vite'
import { root } from './bench-files.mjs'

export async function startTracer() {
  const vite = await createServer({ root: join(root, 'apps/app'), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
  const { trace, toSvg, presets } = await vite.ssrLoadModule('inlaytrace')
  // The tracer's internal stage hook (packages/inlay/src/stages.ts), the same module the package loads.
  const { onStage } = await vite.ssrLoadModule(join(root, 'packages/inlay/src/stages.ts'))
  return { vite, trace, toSvg, presets, onStage }
}
