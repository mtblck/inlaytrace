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
  const { onStage, onPasses } = await vite.ssrLoadModule(join(root, 'packages/inlay/src/stages.ts'))
  // `INLAY_SKIP=despur,settleEdges npm run score:detail`: any score with those clean-up passes left out.
  const { PASS_NAMES } = await vite.ssrLoadModule(join(root, 'packages/inlay/src/passes.ts'))
  const skip = (process.env.INLAY_SKIP ?? '').split(',').filter(Boolean)
  const unknown = skip.filter((name) => !PASS_NAMES.includes(name))
  if (unknown.length) throw new Error(`INLAY_SKIP: no pass named ${unknown.join(', ')}. There are: ${PASS_NAMES.join(', ')}.`)
  if (skip.length) onPasses({ skip: new Set(skip) })
  return { vite, trace, toSvg, presets, onStage, onPasses, PASS_NAMES }
}
