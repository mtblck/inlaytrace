#!/usr/bin/env node
/**
 * Inlay on someone else's benchmark: `npm run score:bench`.
 *
 * PerfectVector (a hosted AI vectorizer) publishes a benchmark of eight flat
 * drawings saved as JPEG quality 45, with every input, every output SVG, the
 * clean artwork and its figures (https://perfectvector.com/vtracer-alternative,
 * tested 2026-11-17). This traces the same eight JPEGs with Inlay and counts
 * the result their way, beside their published numbers:
 *
 *  - anchor points, fill colors and file size (scripts/lib/svg-stats.mjs);
 *  - pixel match: the share of pixels within 32 of 255 levels, in every
 *    channel, of the clean artwork before JPEG compression, with the SVG
 *    rendered by resvg at the input's size.
 *
 * First it recounts their own published SVGs and stops if any count differs
 * from their figures, so the numbers beside Inlay's are known to be measured
 * the same way.
 *
 * Their files are downloaded once into .cache/bench/perfectvector (ignored by
 * git; they are theirs, so they are never committed) and checked against the
 * SHA-256 hashes in their figures file. They are read as data only.
 *
 * Inlay is scored twice: as the package writes the SVG (`toSvg`), and as the
 * app exports it (the same SVGO pass, apps/app/src/engine/svgo.ts).
 *
 *   npm run score:bench
 *   npm run score:bench -- --set smoothShading=true,speckle=16   trace options, for every image
 *   npm run score:bench -- --look illustration                    one look for every image
 *   npm run score:bench -- --only fox-mascot,wordmark --out /tmp/traces
 *   npm run score:bench -- --clean                                trace the clean artwork instead of the JPEGs
 *   npm run score:bench -- --json
 *
 * What it can't see: gradients (none of the eight images has one) and how
 * editable the layers are. See docs/design-notes.md, "Someone else's benchmark".
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { optimize } from 'svgo'
import { cleanOf, fetchFile, loadBenchmark, LOOKS, matchMask, renderOnWhite, sha256 } from './lib/bench-files.mjs'
import { svgStats } from './lib/svg-stats.mjs'
import { startTracer } from './lib/tracer.mjs'

/** The figures file this was written against. Another hash means they re-ran the benchmark: the table is still right, the notes in docs may not be. */
const FIGURES_SHA256 = 'b353d7e4ee08c53a454033dd58d6fc00467e75e00c144740094f4a6cf5653fae'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const json = flag('json')
const log = (...a) => (json ? console.error(...a) : console.log(...a))

/** `--set a=1,b=true,c=auto`: trace options, on top of each look's own. */
function parseSet(text) {
  const out = {}
  for (const pair of (text ?? '').split(',').filter(Boolean)) {
    const [key, raw = 'true'] = pair.split('=')
    out[key] = raw === 'true' ? true : raw === 'false' ? false : raw === 'null' ? null : Number.isNaN(Number(raw)) ? raw : Number(raw)
  }
  return out
}
const set = parseSet(value('set'))
const forcedLook = value('look')
const only = value('only')?.split(',')
const outDir = value('out')
/** Trace the clean artwork, not the JPEG: how much of a result is the compression's doing. */
const fromClean = flag('clean')

/** The share (%) of pixels within the benchmark's tolerance of the clean artwork in every channel, the SVG rendered at its size on white. */
function pixelMatch(svg, clean) {
  const ok = matchMask(renderOnWhite(svg, clean.width), clean)
  let n = 0
  for (let p = 0; p < ok.length; p++) n += ok[p]
  return Number(((100 * n) / (clean.width * clean.height)).toFixed(2))
}

const measure = (svg, clean) => ({ ...svgStats(svg), matchPercent: pixelMatch(svg, clean) })

// ---- Their files ----

const { figuresBytes, figures, samples, originals } = await loadBenchmark(only)
if (sha256(figuresBytes) !== FIGURES_SHA256) log(`Note: their figures file has changed since this script was written (SHA-256 ${sha256(figuresBytes).slice(0, 12)}…). The comparison below uses the new figures.\n`)
/** The tools whose SVGs they publish, by their key in the figures and the file's name. */
const THEIRS = { perfectvector: 'perfectvector.svg', 'vtracer-tuned': 'vtracer-tuned.svg', vtracer: 'vtracer.svg' }

const images = []
/** What their PerfectVector files are drawn with, from the recount (their figures don't list it). */
const theirSegments = {}
let disagree = 0
for (const sample of samples) {
  const clean = cleanOf(originals, sample)
  const input = await fetchFile(`${sample.id}/input.jpg`, sample.inputSha256)
  // Recount what they published: if this script and their figures disagree, nothing below can be compared.
  for (const [tool, file] of Object.entries(THEIRS)) {
    const published = sample.results[tool]
    if (!published) continue
    const mine = measure((await fetchFile(`${sample.id}/${file}`, published.sha256)).toString('utf8'), clean)
    if (tool === 'perfectvector') for (const [kind, n] of Object.entries(mine.segments)) theirSegments[kind] = (theirSegments[kind] ?? 0) + n
    for (const key of ['anchors', 'fillColors', 'bytes', 'matchPercent']) {
      if (mine[key] === published[key]) continue
      disagree++
      log(`Recount differs: ${sample.id} ${tool} ${key}: ${mine[key]} here, ${published[key]} published.`)
    }
  }
  images.push({ sample, clean, input })
}
if (disagree) {
  console.error(`\n${disagree} of their published figures didn't recount. Fix the counting before trusting the table.`)
  process.exit(1)
}
log(`Recounted their ${samples.length * Object.keys(THEIRS).length} published SVGs: every figure matches.\n`)

// ---- Inlay ----

const { vite, trace, toSvg, presets } = await startTracer()
const { SVGO } = await vite.ssrLoadModule('/src/engine/svgo.ts')
if (forcedLook && !Object.hasOwn(presets, forcedLook)) throw new Error(`Unknown look "${forcedLook}". Use one of: ${Object.keys(presets).join(', ')}.`)

const rows = []
for (const { sample, clean, input } of images) {
  const look = forcedLook ?? LOOKS[sample.id] ?? 'logo'
  const image = fromClean ? clean : jpeg.decode(input, { useTArray: true, formatAsRGBA: true })
  const started = performance.now()
  const raw = toSvg(trace({ data: image.data, width: image.width, height: image.height }, { preset: look, ...set }))
  const ms = Math.round(performance.now() - started)
  const exported = optimize(raw, SVGO).data
  if (outDir) {
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, `${sample.id}.svg`), exported)
    writeFileSync(join(outDir, `${sample.id}.package.svg`), raw)
  }
  rows.push({ id: sample.id, look, ms, package: measure(raw, clean), app: measure(exported, clean), theirs: sample.results })
}
await vite.close()

// ---- The table ----

const total = (pick) => {
  const got = rows.map(pick)
  if (got.some((r) => !r)) return null
  const segments = {}
  for (const r of got) for (const [kind, n] of Object.entries(r.segments ?? {})) segments[kind] = (segments[kind] ?? 0) + n
  return {
    anchors: got.reduce((s, r) => s + r.anchors, 0),
    fillColors: got.reduce((s, r) => s + r.fillColors, 0),
    bytes: got.reduce((s, r) => s + r.bytes, 0),
    matchPercent: Math.round((got.reduce((s, r) => s + r.matchPercent, 0) / got.length) * 100) / 100,
    ...(Object.keys(segments).length ? { segments } : {}),
  }
}
const totals = {
  perfectvector: total((r) => r.theirs.perfectvector),
  'vtracer-tuned': total((r) => r.theirs['vtracer-tuned']),
  vtracer: total((r) => r.theirs.vtracer),
  'inlay-app': total((r) => r.app),
  'inlay-package': total((r) => r.package),
}

if (json) {
  console.log(JSON.stringify({ testedOn: figures.testedOn, set, look: forcedLook ?? 'per image', images: rows.map(({ theirs, ...r }) => ({ ...r, perfectvector: theirs.perfectvector })), totals, perfectvectorSegments: theirSegments }, null, 2))
} else {
  const kb = (bytes) => (bytes / 1024).toFixed(1)
  const cells = (r) => [String(r.anchors).padStart(7), String(r.fillColors).padStart(6), kb(r.bytes).padStart(8), r.matchPercent.toFixed(2).padStart(7)].join('')
  const head = `${'anchors'.padStart(7)}${'colors'.padStart(6)}${'KB'.padStart(8)}${'match%'.padStart(7)}`
  console.log(`${''.padEnd(30)}${'Inlay (as the app exports)'.padEnd(30)}PerfectVector`)
  console.log(`${'image'.padEnd(18)}${'look'.padEnd(12)}${head}  ${head}${'ms'.padStart(7)}`)
  for (const r of rows) console.log(`${r.id.padEnd(18)}${r.look.padEnd(12)}${cells(r.app)}  ${cells(r.theirs.perfectvector)}${String(r.ms).padStart(7)}`)
  console.log(`\n${`All ${rows.length} images`.padEnd(30)}${head}   (match is the average)`)
  const names = { perfectvector: 'PerfectVector', 'vtracer-tuned': 'VTracer, best of 174 settings', vtracer: 'VTracer, defaults', 'inlay-app': 'Inlay, as the app exports', 'inlay-package': 'Inlay, as the package writes' }
  for (const [key, t] of Object.entries(totals)) if (t) console.log(`${names[key].padEnd(30)}${cells(t)}`)
  const kinds = (segments) => Object.entries(segments).sort((a, b) => b[1] - a[1]).map(([kind, n]) => `${n} ${kind}`).join(', ')
  console.log(`\nDrawn with (path commands and shapes)\n  Inlay:         ${kinds(totals['inlay-app'].segments)}\n  PerfectVector: ${kinds(theirSegments)}`)
  if (Object.keys(set).length || forcedLook || fromClean) console.log(`\nWith ${fromClean ? '--clean ' : ''}${forcedLook ? `--look ${forcedLook} ` : ''}${Object.keys(set).length ? `--set ${value('set')}` : ''}: not the benchmark as published.`)
}
