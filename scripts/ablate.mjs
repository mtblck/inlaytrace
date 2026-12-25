#!/usr/bin/env node
/**
 * What each clean-up pass is worth: `node scripts/ablate.mjs`.
 *
 * Traces the held-out images (`score:heldout`) and the eight of PerfectVector's
 * benchmark (`score:bench`) with every pass of packages/inlay/src/passes.ts on,
 * then again with each one left out, and prints for each pass: the time it
 * takes, how many images it changes, and what leaving it out does to the match
 * and the nodes. A pass that changes nothing, or changes a picture no one
 * could tell apart, for a real share of the time is one to remove or merge.
 *
 *   node scripts/ablate.mjs
 *   node scripts/ablate.mjs --passes despur,seamLines    only these
 *   node scripts/ablate.mjs --skip fadedLines            leave this out of every run, the full one too
 *   node scripts/ablate.mjs --looks logo,illustration    every image in each of these looks, not its own
 *   node scripts/ablate.mjs --scale 2                    as the app's Fine detail (needs Chromium: CHROME_PATH)
 *   node scripts/ablate.mjs --jobs 4 --json out.json --markdown
 *
 * `INLAY_SKIP=<pass,…>` leaves passes out of `score:heldout`, `score:bench` and
 * `score:detail` too: look at the last before removing one, since these images
 * barely move when a small feature is lost. A pass on is never credited with
 * what another would have done in its place, so remove one at a time.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeJpeg } from '../packages/inlay/bin/jpeg.mjs'
import { cleanOf, fetchFile, loadBenchmark, LOOKS } from './lib/bench-files.mjs'
import { heldout, measure, pixelsOf } from './lib/heldout.mjs'
import { startTracer } from './lib/tracer.mjs'

const args = process.argv.slice(2)
const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const names = (name) => value(name)?.split(',').filter(Boolean)
const jobs = Math.max(1, Number(value('jobs') ?? 4) || 1)
const scale = Number(value('scale') ?? 1)
const shard = value('shard')?.split('/').map(Number)

/** Every image and look, as { id, set, entry, input, reference }. */
async function images() {
  const own = heldout().map((entry) => ({ id: entry.id, set: 'held out', entry, ...pixelsOf(entry) }))
  const { samples, originals } = await loadBenchmark()
  for (const sample of samples)
    own.push({ id: sample.id, set: 'benchmark', entry: { look: LOOKS[sample.id], clean: true }, input: decodeJpeg(await fetchFile(`${sample.id}/input.jpg`, sample.inputSha256)), reference: cleanOf(originals, sample) })
  const looks = names('looks')
  // An ink-only look is no fair match for a colored image: the looks asked for are for the color ones.
  return looks ? own.filter((x) => x.entry.look !== 'lineart').flatMap((x) => looks.map((look) => ({ ...x, id: `${x.id} (${look})`, entry: { ...x.entry, look } }))) : own
}

async function work() {
  const { vite, trace, toSvg, onPasses, PASS_NAMES } = await startTracer()
  const enlarging = scale > 1 ? await import('./lib/enlarge.mjs') : null
  const always = names('skip') ?? []
  const passes = names('passes') ?? PASS_NAMES.filter((p) => !always.includes(p))
  const unknown = [...always, ...passes].filter((p) => !PASS_NAMES.includes(p))
  if (unknown.length) throw new Error(`No pass named ${unknown.join(', ')}. There are: ${PASS_NAMES.join(', ')}.`)
  const rows = []
  const all = await images()
  for (const [i, { id, set, entry, input, reference }] of all.entries()) {
    if (shard && i % shard[1] !== shard[0]) continue
    const px = enlarging ? await enlarging.enlarge(pngOf(input), 'image/png', scale) : input
    const options = { preset: entry.look, ...(scale > 1 ? { scale } : {}) }
    const ran = new Map()
    const full = (() => {
      onPasses({ skip: new Set(always), took: (name, ms, changed) => ran.set(name, { ms, changed }) })
      const started = performance.now()
      const svg = toSvg(trace(px, options))
      return { svg, ms: performance.now() - started }
    })()
    const base = measure(entry, full.svg, reference)
    const without = {}
    for (const name of passes) {
      const its = ran.get(name)
      if (!its) continue
      without[name] = { ms: its.ms, same: true, match: 0, nodes: 0 }
      if (!its.changed) continue
      onPasses({ skip: new Set([...always, name]) })
      const svg = toSvg(trace(px, options))
      if (svg === full.svg) continue
      const m = measure(entry, svg, reference)
      Object.assign(without[name], { same: false, match: m.match - base.match, nodes: m.nodes - base.nodes })
    }
    rows.push({ id, set, look: entry.look, ms: full.ms, match: base.match, nodes: base.nodes, without })
  }
  onPasses(null)
  await enlarging?.closeBrowser()
  await vite.close()
  return { passes, rows }
}

const { encode } = await import('fast-png')
const pngOf = (px) => Buffer.from(encode({ data: px.data, width: px.width, height: px.height, channels: 4 }))

/** The images dealt out to `jobs` copies of this script. */
async function shared() {
  const dir = mkdtempSync(join(tmpdir(), 'ablate-'))
  try {
    const parts = await Promise.all(
      Array.from({ length: jobs }, async (_, k) => {
        const file = join(dir, `${k}.json`)
        const rest = args.filter((a, i) => !['--jobs', '--json'].includes(a) && !['--jobs', '--json'].includes(args[i - 1]) && a !== '--markdown')
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...rest, '--shard', `${k}/${jobs}`, '--json', file], { stdio: ['ignore', 'ignore', 'inherit'] })
        const code = await new Promise((done) => child.on('close', done))
        if (code !== 0) throw new Error(`A job stopped with code ${code}.`)
        return JSON.parse(readFileSync(file, 'utf8'))
      }),
    )
    return { passes: parts[0].passes, rows: parts.flatMap((p) => p.rows) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const { passes, rows } = shard || jobs === 1 ? await work() : await shared()
if (value('json')) writeFileSync(value('json'), JSON.stringify({ passes, rows }))
if (!shard) {
  const signed = (n, digits) => (Math.abs(n) < 0.5 * 10 ** -digits ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(digits)}`)
  const total = rows.reduce((n, r) => n + r.ms, 0)
  const head = ['Pass left out', 'Its time', 'Runs on', 'Changes', 'Held out', 'Benchmark', 'Nodes', 'Worst', 'Best']
  const table = passes.map((name) => {
    const ran = rows.filter((r) => r.without[name])
    const changed = ran.filter((r) => !r.without[name].same)
    const mean = (set) => {
      const all = rows.filter((r) => r.set === set)
      return all.reduce((n, r) => n + (r.without[name]?.match ?? 0), 0) / all.length
    }
    const by = changed.map((r) => [r.without[name].match, r.id]).sort((a, b) => a[0] - b[0])
    const tell = (x) => (x ? `${signed(x[0], 2)} ${x[1]}` : '')
    return [
      name,
      `${((100 * ran.reduce((n, r) => n + r.without[name].ms, 0)) / total).toFixed(1)}%`,
      `${ran.length}`,
      `${changed.length}`,
      signed(mean('held out'), 3),
      signed(mean('benchmark'), 3),
      `${signed((100 * changed.reduce((n, r) => n + r.without[name].nodes, 0)) / rows.reduce((n, r) => n + r.nodes, 0), 2)}%`,
      by[0]?.[0] < 0 ? tell(by[0]) : '',
      by.at(-1)?.[0] > 0 ? tell(by.at(-1)) : '',
    ]
  })
  if (args.includes('--markdown')) for (const r of [head, head.map(() => '---'), ...table]) console.log(`| ${r.join(' | ')} |`)
  else {
    const wide = head.map((h, i) => Math.max(h.length, ...table.map((r) => r[i].length)))
    for (const r of [head, ...table]) console.log(r.map((c, i) => (i === 0 || i > 6 ? c.padEnd(wide[i]) : c.padStart(wide[i]))).join('  '))
  }
  console.log(`\n${rows.length} traces. Match in points, averaged over each set (− means the pass helps); nodes over all of them.`)
}
