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
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { Resvg } from '@resvg/resvg-js'
import { decode as decodePng } from 'fast-png'
import jpeg from 'jpeg-js'
import { optimize } from 'svgo'
import { createServer } from 'vite'
import { svgStats } from './lib/svg-stats.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = 'https://perfectvector.com/benchmarks/open-source-tracers'
const CACHE = join(root, '.cache/bench/perfectvector')
/** The figures file this was written against. Another hash means they re-ran the benchmark: the table is still right, the notes in docs may not be. */
const FIGURES_SHA256 = 'b353d7e4ee08c53a454033dd58d6fc00467e75e00c144740094f4a6cf5653fae'
/** Levels (of 255) a channel may differ by and still match: their tolerance. */
const TOLERANCE = 32

/**
 * The look for each image: what the guide picks for that kind of art (Logo for
 * logos and icons, Illustration for scenes, Line art for a black drawing).
 * PerfectVector takes no settings, so Inlay gets no per-image tuning either:
 * only the look a person would choose by looking at the image.
 */
const LOOKS = {
  'coffee-icon': 'logo',
  'bakery-badge': 'logo',
  wordmark: 'logo',
  'weather-icons': 'logo',
  'fox-mascot': 'logo',
  'lighthouse-scene': 'illustration',
  'still-life': 'illustration',
  'lemon-lineart': 'lineart',
}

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

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * A file of theirs, from the cache or downloaded into it. `expected` is its SHA-256 from their figures.
 * Names come from their figures file, so they are checked: plain relative paths only, nothing that could leave the cache.
 * A download is written only once its hash is right.
 */
async function fetchFile(name, expected) {
  if (!/^[\w-]+(?:\.[\w-]+)*(?:\/[\w-]+(?:\.[\w-]+)*)*$/.test(name)) throw new Error(`Their figures file names a file this won't fetch: ${JSON.stringify(name)}.`)
  const path = join(CACHE, name)
  const cached = existsSync(path) ? readFileSync(path) : null
  if (cached && (!expected || sha256(cached) === expected)) return cached
  const res = await fetch(`${BASE}/${name}`)
  if (!res.ok) throw new Error(`Couldn't download ${BASE}/${name}: HTTP ${res.status}. With no network, run once where there is one: the files are kept in .cache/.`)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (expected && sha256(bytes) !== expected) throw new Error(`${name} doesn't match the SHA-256 in their figures file, so it wasn't kept. If it still differs on another run, the benchmark changed upstream.`)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
  return bytes
}

/** The files in a zip, by name: enough of the format for a plain archive (stored or deflated, no zip64, no encryption). */
function unzip(zip) {
  let end = zip.length - 22
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('Not a zip file.')
  const files = new Map()
  let at = zip.readUInt32LE(end + 16)
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('Unreadable zip directory.')
    const method = zip.readUInt16LE(at + 10)
    const packed = zip.readUInt32LE(at + 20)
    const nameLength = zip.readUInt16LE(at + 28)
    const local = zip.readUInt32LE(at + 42)
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const body = zip.subarray(start, start + packed)
    if (method === 0) files.set(name, body)
    else if (method === 8) files.set(name, inflateRawSync(body))
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return files
}

/** RGBA bytes of a PNG with 8-bit grey, RGB or RGBA pixels. */
function pngRgba(bytes) {
  const png = decodePng(bytes)
  if (png.depth !== 8) throw new Error(`Expected an 8-bit PNG, got ${png.depth}-bit.`)
  const { width, height, channels, data } = png
  if (channels === 4) return { width, height, data }
  const out = new Uint8Array(width * height * 4)
  for (let p = 0, i = 0; p < width * height; p++, i += channels) {
    const grey = channels < 3
    out[p * 4] = data[i]
    out[p * 4 + 1] = data[grey ? i : i + 1]
    out[p * 4 + 2] = data[grey ? i : i + 2]
    out[p * 4 + 3] = channels === 2 ? data[i + 1] : 255
  }
  return { width, height, data: out }
}

/** The share (%) of pixels within TOLERANCE of the clean artwork in every channel, the SVG rendered at its size on white. */
function pixelMatch(svg, clean) {
  const render = new Resvg(svg, { fitTo: { mode: 'width', value: clean.width }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
  if (render.width !== clean.width || render.height !== clean.height) throw new Error(`The SVG renders at ${render.width} × ${render.height}, the artwork is ${clean.width} × ${clean.height}.`)
  const a = render.pixels
  const b = clean.data
  let ok = 0
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) <= TOLERANCE && Math.abs(a[i + 1] - b[i + 1]) <= TOLERANCE && Math.abs(a[i + 2] - b[i + 2]) <= TOLERANCE) ok++
  }
  return Number(((100 * ok) / (clean.width * clean.height)).toFixed(2))
}

const measure = (svg, clean) => ({ ...svgStats(svg), matchPercent: pixelMatch(svg, clean) })

// ---- Their files ----

const figuresBytes = await fetchFile('figures.json')
if (sha256(figuresBytes) !== FIGURES_SHA256) log(`Note: their figures file has changed since this script was written (SHA-256 ${sha256(figuresBytes).slice(0, 12)}…). The comparison below uses the new figures.\n`)
const figures = JSON.parse(figuresBytes.toString('utf8'))
// Every hash below is theirs: a file is trusted as far as their figures file is, and no further. It is only ever parsed, counted and rendered.
const samples = figures.samples.filter((s) => /^[a-z0-9-]+$/.test(s.id) && (!only || only.includes(s.id)))
if (!samples.length) throw new Error(`No such image. The benchmark has: ${figures.samples.map((s) => s.id).join(', ')}.`)

const originals = unzip(await fetchFile(figures.cleanOriginals.file, figures.cleanOriginals.sha256))
/** The tools whose SVGs they publish, by their key in the figures and the file's name. */
const THEIRS = { perfectvector: 'perfectvector.svg', 'vtracer-tuned': 'vtracer-tuned.svg', vtracer: 'vtracer.svg' }

const images = []
/** What their PerfectVector files are drawn with, from the recount (their figures don't list it). */
const theirSegments = {}
let disagree = 0
for (const sample of samples) {
  const cleanBytes = originals.get(`clean-originals/${sample.id}.png`)
  if (!cleanBytes || sha256(cleanBytes) !== sample.cleanSha256) throw new Error(`The clean artwork for ${sample.id} is missing or doesn't match its hash.`)
  const clean = pngRgba(cleanBytes)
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

// The package's own source through Vite, as scripts/score.mjs loads it, so this scores what ships.
const vite = await createServer({ root: join(root, 'apps/app'), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
const { trace, toSvg, presets } = await vite.ssrLoadModule('inlaytrace')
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
