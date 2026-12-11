/**
 * Many images at once: files, folders and globs in, a folder of SVGs out,
 * traced on worker threads (one image at a time each, so memory holds one
 * image's pixels per worker). One line per file as it finishes, then totals,
 * and with `--report` the same as JSON.
 */
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, extname, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import { expandInputs, outputFor } from './inputs.mjs'
import { runTask } from './job.mjs'

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`
const size = (bytes) => `${(bytes / 1024).toFixed(1)} KB`

/** The summary line for one file (and its warnings, a line each). */
function line(r) {
  if (r.status === 'traced') {
    const head = `traced   ${r.input} → ${r.output}  ${r.width} × ${r.height}, ${r.preset}${r.auto ? ' (auto)' : ''}, ${r.shapes} shapes, ${size(r.bytes)}, ${seconds(r.ms)}`
    return [head, ...r.warnings.map((w) => `         warning (${w.code}): ${w.message}`)].join('\n')
  }
  if (r.status === 'skipped') return `skipped  ${r.input}: ${r.reason}`
  return `failed   ${r.error.includes(r.input) ? r.error : `${r.input}: ${r.error}`}`
}

/** Runs `tasks` on up to `jobs` workers, calling `done` with each record as it finishes. */
function runPool(tasks, jobs, done) {
  return new Promise((resolveAll) => {
    let next = 0
    let left = tasks.length
    if (!left) return resolveAll()
    const finish = (record) => {
      done(record)
      if (--left === 0) resolveAll()
    }
    const spawn = () => {
      const worker = new Worker(new URL('./worker.mjs', import.meta.url))
      let current = null
      let error = null
      const feed = () => {
        if (next >= tasks.length) return void worker.terminate()
        current = tasks[next++]
        worker.postMessage(current)
      }
      worker.on('message', (record) => {
        current = null
        finish(record)
        feed()
      })
      worker.on('error', (e) => (error = e))
      // A worker that dies (out of memory, say) fails its file, and a fresh one takes the rest.
      worker.on('exit', () => {
        if (!current) return
        const { id, input, output } = current
        current = null
        finish({ id, input, output, status: 'failed', error: `the worker stopped: ${error?.message ?? 'no reason given'}`, ms: 0 })
        if (next < tasks.length) spawn()
      })
      feed()
    }
    for (let i = 0; i < Math.min(jobs, tasks.length); i++) spawn()
  })
}

/**
 * Trace `args` (files, folders, globs). Returns the exit code: 0 when every
 * file traced or was skipped, 1 when any failed (or, with `strict`, warned).
 */
export async function batch(args, { outDir, recursive, overwrite, jobs, options, optimize, report, quiet, strict, version }) {
  const startTime = performance.now()
  const say = (text) => quiet || console.error(text)
  const records = []
  const tasks = []
  const claimed = new Map()
  for (const found of await expandInputs(args, recursive)) {
    if (found.error) {
      records.push({ input: found.input, output: null, status: 'failed', error: found.error, ms: 0 })
      continue
    }
    const output = outputFor(found, outDir, recursive)
    const record = { input: found.input, output }
    records.push(record)
    const key = resolve(output)
    if (/^\.svg$/i.test(extname(found.input))) Object.assign(record, { output: null, status: 'skipped', reason: 'an SVG already', ms: 0 })
    else if (claimed.has(key)) Object.assign(record, { status: 'failed', error: `its SVG would be ${output}, as ${claimed.get(key)}'s is${outDir && !recursive ? ' (--recursive keeps the folders apart)' : ''}`, ms: 0 })
    else {
      claimed.set(key, found.input)
      if (!overwrite && existsSync(output)) Object.assign(record, { status: 'skipped', reason: `${output} is there already (--overwrite traces it again)`, ms: 0 })
      else tasks.push({ id: records.length - 1, input: found.input, output, options, optimize })
    }
  }
  for (const r of records) if (r.status === 'skipped') say(line(r))
  for (const r of records) if (r.status === 'failed') console.error(line(r))

  const finish = (r) => {
    Object.assign(records[r.id], r)
    if (r.status === 'failed') console.error(line(r))
    else say(line(r))
  }
  if (jobs <= 1) for (const t of tasks) finish(await runTask(t))
  else await runPool(tasks, jobs, finish)

  const count = (s) => records.filter((r) => r.status === s).length
  const warned = records.filter((r) => r.warnings?.length).length
  const totals = { files: records.length, traced: count('traced'), skipped: count('skipped'), failed: count('failed'), warned, ms: Math.round(performance.now() - startTime) }
  say(
    `inlaytrace: ${totals.traced} traced${warned ? ` (${warned} with warnings)` : ''}, ${totals.skipped} skipped, ${totals.failed} failed, in ${seconds(totals.ms)}, ${Math.min(jobs, Math.max(1, tasks.length))} at a time`,
  )
  if (report) {
    const json = { inlaytrace: version, jobs, files: records.map(reportEntry), totals }
    await mkdir(dirname(resolve(report)), { recursive: true })
    await writeFile(report, JSON.stringify(json, null, 2) + '\n')
  }
  return totals.failed || (strict && warned) ? 1 : 0
}

/** A record as the report has it: every key always there, null where it doesn't apply. */
export function reportEntry(r) {
  return {
    input: r.input,
    output: r.output,
    status: r.status,
    preset: r.preset ?? null,
    auto: r.auto ?? false,
    width: r.width ?? null,
    height: r.height ?? null,
    shapes: r.shapes ?? null,
    bytes: r.bytes ?? null,
    ms: r.ms,
    warnings: r.warnings ?? [],
    reason: r.reason ?? r.error ?? null,
  }
}
