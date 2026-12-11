/**
 * One image, file to SVG: what a batch's worker does for each file, and the
 * single-file command line in its own thread.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { guessPreset, toSvg, trace, traceWarnings } from '../dist/index.js'
import { decodeImage, isSvg } from './decode.mjs'
import { loadOptimizer } from './svgo.mjs'

/** An error whose message names the step that failed: `can't decode photo.jpg: …`. File errors give their code (ENOENT), others their message. */
const step = (what, name, e) => new Error(`can't ${what} ${name}: ${(what === 'read' || what === 'write' ? e.code : null) ?? e.message}`)

/**
 * Trace an image file's bytes. `options` are trace options, with `preset`
 * 'auto' for `guessPreset`'s pick. Returns the SVG and what to report on it.
 */
export async function traceBytes(bytes, name, options, optimize) {
  let image
  try {
    image = await decodeImage(bytes, name)
  } catch (e) {
    throw step('decode', name, e)
  }
  const auto = options.preset === 'auto'
  const preset = auto ? guessPreset(image) : (options.preset ?? 'logo')
  let result
  try {
    result = trace(image, { ...options, preset })
  } catch (e) {
    throw step('trace', name, e)
  }
  let svg = toSvg(result)
  const warnings = traceWarnings(result, image, preset)
  if (optimize) svg = optimize(svg)
  return { svg, preset, auto, width: image.width, height: image.height, shapes: result.paths.length, warnings }
}

let optimizer

/**
 * A batch's file: read `input`, trace it, write `output` (making its folder).
 * Never throws: a failure comes back as `{ status: 'failed', error }`.
 */
export async function runTask({ id, input, output, options, optimize }) {
  const start = performance.now()
  const done = (record) => ({ id, input, output, ...record, ms: Math.round(performance.now() - start) })
  try {
    let bytes
    try {
      bytes = await readFile(input)
    } catch (e) {
      throw step('read', input, e)
    }
    if (isSvg(bytes)) return done({ output: null, status: 'skipped', reason: 'an SVG already' })
    if (optimize) optimizer ??= await loadOptimizer()
    const t = await traceBytes(bytes, input, options, optimize ? optimizer : null)
    try {
      await mkdir(dirname(output), { recursive: true })
      await writeFile(output, t.svg)
    } catch (e) {
      throw step('write', output, e)
    }
    const { svg, ...rest } = t
    return done({ status: 'traced', ...rest, bytes: Buffer.byteLength(svg) })
  } catch (e) {
    return done({ status: 'failed', error: e.message })
  }
}
