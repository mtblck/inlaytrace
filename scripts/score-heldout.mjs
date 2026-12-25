#!/usr/bin/env node
/**
 * Score the tracer on images nobody tunes on: `npm run score:heldout`.
 *
 * The other scores use images the rules were tuned on, so a better score there
 * doesn't show that a rule helps a picture it hasn't seen. These 45 (logos,
 * drawings, posters and prints, as PNG and JPEG; scripts/fixtures/heldout)
 * are only ever measured. Each is traced once in the look a person would pick
 * for it, and reported as:
 *
 *  - match: pixels within 32 of 255 levels, in every channel, of the clean
 *    artwork (drawn images) or of the photograph itself (posters and prints).
 *    A print traced as Line art is compared ink for ink instead;
 *  - nodes: anchor points, counted as `score:bench` counts them;
 *  - size, and the time to trace.
 *
 *   npm run score:heldout
 *   npm run score:heldout -- --json /tmp/before.json          keep the numbers…
 *   npm run score:heldout -- --against /tmp/before.json       …and show what a change did to them
 *   npm run score:heldout -- --kind poster                    logo, drawing, poster or scan
 *   npm run score:heldout -- --only great-wave,peacock --out /tmp/traces
 *   npm run score:heldout -- --jobs 4                         quicker, but the times then can't be compared
 *
 * If a change scores worse here and better on the images it was made for, it
 * was fitted to those. Don't fix it by tuning on these.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { heldout, measure, pixelsOf, summarize } from './lib/heldout.mjs'
import { startTracer } from './lib/tracer.mjs'

const args = process.argv.slice(2)
const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const jobs = Math.max(1, Math.round(Number(value('jobs') ?? 1)) || 1)
const entries = heldout({ only: value('only')?.split(','), kind: value('kind') })

async function traceAll(list) {
  const { vite, trace, toSvg } = await startTracer()
  const rows = []
  for (const entry of list) {
    const { input, reference } = pixelsOf(entry)
    const started = performance.now()
    const svg = toSvg(trace(input, { preset: entry.look }))
    const ms = performance.now() - started
    if (value('out')) {
      mkdirSync(value('out'), { recursive: true })
      writeFileSync(join(value('out'), `${entry.id}.svg`), svg)
    }
    rows.push({ id: entry.id, kind: entry.kind, ...measure(entry, svg, reference), ms })
  }
  await vite.close()
  return rows
}

/** The list dealt out to `jobs` copies of this script, one process each. */
async function traceShared() {
  const dir = mkdtempSync(join(tmpdir(), 'heldout-'))
  try {
    const parts = await Promise.all(
      Array.from({ length: Math.min(jobs, entries.length) }, async (_, k) => {
        const file = join(dir, `${k}.json`)
        const only = entries.filter((_, i) => i % jobs === k).map((x) => x.id)
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--only', only.join(','), '--json', file, ...(value('out') ? ['--out', value('out')] : [])], { stdio: ['ignore', 'ignore', 'inherit'] })
        const code = await new Promise((done) => child.on('close', done))
        if (code !== 0) throw new Error(`A job stopped with code ${code}.`)
        return JSON.parse(readFileSync(file, 'utf8'))
      }),
    )
    const byId = new Map(parts.flat().map((r) => [r.id, r]))
    return entries.map((x) => byId.get(x.id))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const rows = jobs > 1 ? await traceShared() : await traceAll(entries)
if (value('json')) writeFileSync(value('json'), JSON.stringify(rows, null, 1))

const before = value('against') ? new Map(JSON.parse(readFileSync(value('against'), 'utf8')).map((r) => [r.id, r])) : null
const signed = (n, digits = 0) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`
const line = (name, r, was) => {
  const cells = [`${r.match.toFixed(2)}%`, r.nodes.toLocaleString('en-US'), `${(r.bytes / 1024).toFixed(0)} KB`, `${(r.ms / 1000).toFixed(2)} s`]
  if (was) cells.push(signed(r.match - was.match, 2), `${signed((100 * (r.nodes - was.nodes)) / was.nodes, 1)}%`, `${signed((100 * (r.ms - was.ms)) / was.ms, 0)}%`)
  return `  ${name.padEnd(20)}${cells.map((c) => c.padStart(10)).join('')}`
}
console.log(`\n  ${'image'.padEnd(20)}${['match', 'nodes', 'size', 'time', ...(before ? ['match ±', 'nodes ±', 'time ±'] : [])].map((c) => c.padStart(10)).join('')}`)
for (const kind of [...new Set(rows.map((r) => r.kind)), null]) {
  const part = kind ? rows.filter((r) => r.kind === kind) : rows
  const was = before && part.map((r) => before.get(r.id))
  if (was?.some((r) => !r)) throw new Error('The file to compare against is missing some of these images. Make it with the same --only and --kind.')
  if (kind) for (const [i, r] of part.entries()) console.log(line(r.id, r, was?.[i]))
  console.log(line(kind ? `${kind}, all ${part.length}` : `all ${part.length}`, summarize(part), was && summarize(was)))
  console.log()
}
if (jobs > 1) console.log('  Traced side by side, so the times are longer than one at a time and vary more.')
