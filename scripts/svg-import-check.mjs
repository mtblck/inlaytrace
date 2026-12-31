#!/usr/bin/env node
/**
 * How faithfully Inlay opens real SVGs: `npm run check:svg-import`.
 *
 * After Vezeria's check of its SVG reader against 1,536 real files: each file
 * is drawn by resvg as it is, then opened the way the app opens an SVG to edit
 * (apps/app/src/lib/svgImport.ts), written back out the way the app draws and
 * exports it (lib/doc.ts buildSvg) and drawn again. A file matches when under
 * 1% of its pixels differ (any channel by more than 32 of 255, on white).
 *
 * The files are icon and emoji sets published on npm, chosen for range: flat
 * multi-color art (Twemoji), flags with clip paths, gradients and transforms
 * (flag-icons), single-path logos (Simple Icons), filled icons (Material
 * Design) and stroked icons (Tabler). Each package is downloaded once into
 * .cache/svg-import (ignored by git; never committed), checked against the
 * SHA-512 pinned below, and read as data only: nothing in a file is run.
 *
 *   npm run check:svg-import                      300 files from each set
 *   npm run check:svg-import -- --per 50          fewer, for a quick look
 *   npm run check:svg-import -- --all             every file
 *   npm run check:svg-import -- --only flag-icons --worst 30 --out /tmp/svg-import
 *
 * `--out` writes report.json and, for the worst files, the SVGs as the app opened them. `--min 0.9`
 * fails (exit 1) when fewer than that share of the files match, so CI can hold a line.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { Resvg } from '@resvg/resvg-js'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
import { root } from './lib/bench-files.mjs'

/** The sets, pinned by version and the SHA-512 of their npm tarball; `dir` is where their SVGs are inside it. */
const SETS = {
  twemoji: { pkg: '@twemoji/svg', version: '15.0.0', dir: 'package/', sha512: 'ZSPef2B6nBaYnfgdTbAy4jgW95o7pi2xPGwGCU+WMTxo7J6B1lMPTWwSq/wTuiMq+N0khQ90CcvYp1wFoQpo/w==' },
  'flag-icons': { pkg: 'flag-icons', version: '7.10.0', dir: 'package/flags/4x3/', sha512: 'U/L79AtPhg4xHqHJT/wdqk/IZ946opcWxmEjH1c6qLuDxKy5ki8MUp13aR0Ue9rRe/t4sqR+wcnzdTrPftJmJg==' },
  'simple-icons': { pkg: 'simple-icons', version: '16.42.0', dir: 'package/icons/', sha512: 'GhPr3w9sJV0Wi8zf/AKqy3or4MD1JB5V1q3EppENndNs642JYj04eqGXTFDziFTGmcJUVNQ/ylszEjbjceFn5w==' },
  material: { pkg: '@material-design-icons/svg', version: '0.14.15', dir: 'package/filled/', sha512: '6nbjwGwyJnphwQUscJAYqw1Tk6+W8KvsgOAeyVgzIFXVsHfgX5XyplTUcZ29wbcTUysMMyCUi1LYpmFKA/e61g==' },
  tabler: { pkg: '@tabler/icons', version: '3.65.0', dir: 'package/icons/outline/', sha512: '1ZtQLOzqKc9zOo+dSIjOzeL3WIlm7I9e6o2oMDI/cPcgHDPiO5srk58Oz9VkKeeNX0eQC0/F63RSF3QdgOLyyw==' },
}
const CACHE = join(root, '.cache/svg-import')
/** Levels (of 255) a channel may differ by and still match, and the share of pixels that may differ. */
const TOLERANCE = 32
const MATCH = 0.01
const WIDTH = 256

const args = process.argv.slice(2)
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const per = args.includes('--all') ? Infinity : Number(opt('per', 300))
const only = opt('only', null)?.split(',')
const worstN = Number(opt('worst', 15))
const out = opt('out', null)
const min = opt('min', null) === null ? null : Number(opt('min', null))
for (const name of only ?? []) if (!SETS[name]) throw new Error(`No set named ${name}. There are: ${Object.keys(SETS).join(', ')}.`)

/** A package's tarball, from the cache or the npm registry, checked against its pinned hash. */
async function tarball({ pkg, version, sha512 }) {
  const file = join(CACHE, `${pkg.replace('/', '__')}-${version}.tgz`)
  const hash = (b) => createHash('sha512').update(b).digest('base64')
  if (existsSync(file)) {
    const cached = readFileSync(file)
    if (!sha512 || hash(cached) === sha512) return cached
  }
  const url = `https://registry.npmjs.org/${pkg}/-/${pkg.split('/').pop()}-${version}.tgz`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't download ${url}: HTTP ${res.status}. With no network, run once where there is one: the files are kept in .cache/.`)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (sha512 && hash(bytes) !== sha512) throw new Error(`${pkg}@${version} doesn't match its pinned SHA-512, so it wasn't kept.`)
  if (!sha512) console.log(`  (${pkg}@${version} has no pinned hash yet: sha512 '${hash(bytes)}')`)
  mkdirSync(CACHE, { recursive: true })
  writeFileSync(file, bytes)
  return bytes
}

/** The .svg files under `dir` in a gzipped tar, by name: enough of the format for npm's tarballs (ustar, plain files). */
function svgsIn(tgz, dir) {
  const tar = gunzipSync(tgz)
  const files = []
  for (let at = 0; at + 512 <= tar.length; ) {
    const head = tar.subarray(at, at + 512)
    if (head.every((b) => b === 0)) break
    const field = (from, len) => head.subarray(from, from + len).toString('utf8').replace(/\0.*$/s, '')
    const name = (field(345, 155) ? `${field(345, 155)}/` : '') + field(0, 100)
    const size = Number.parseInt(field(124, 12).trim() || '0', 8)
    const type = field(156, 1)
    if ((type === '0' || type === '') && name.startsWith(dir) && name.endsWith('.svg') && !name.slice(dir.length).includes('/')) files.push({ name: name.slice(dir.length), text: tar.subarray(at + 512, at + 512 + size).toString('utf8') })
    at += 512 + Math.ceil(size / 512) * 512
  }
  return files.sort((a, b) => (a.name < b.name ? -1 : 1))
}

/** Every `step`-th file, so a sample spreads over the whole set and is the same on every run. */
const spread = (files, n) => (files.length <= n ? files : files.filter((_, i) => i % Math.ceil(files.length / n) === 0).slice(0, n))

/** The file drawn on white at WIDTH px across, or null if resvg can't draw it. */
function draw(svg, height) {
  try {
    const r = new Resvg(svg, { fitTo: height ? { mode: 'height', value: height } : { mode: 'width', value: WIDTH }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
    return { width: r.width, height: r.height, pixels: r.pixels }
  } catch {
    return null
  }
}
/** The share of pixels that differ, or 1 when the two aren't the same size. */
function differ(a, b) {
  if (a.width !== b.width || a.height !== b.height) return 1
  let off = 0
  for (let i = 0; i < a.pixels.length; i += 4) if (Math.abs(a.pixels[i] - b.pixels[i]) > TOLERANCE || Math.abs(a.pixels[i + 1] - b.pixels[i + 1]) > TOLERANCE || Math.abs(a.pixels[i + 2] - b.pixels[i + 2]) > TOLERANCE) off++
  return off / (a.width * a.height)
}

// The app's own reader and writer, through Vite as the app builds them; DOMParser from jsdom, as the tests have it.
const { window } = new JSDOM('')
globalThis.DOMParser = window.DOMParser
globalThis.Node = window.Node
const vite = await createServer({ root: join(root, 'apps/app'), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
const { importSvg } = await vite.ssrLoadModule('/src/lib/svgImport.ts')
const { buildSvg, docFromTrace } = await vite.ssrLoadModule('/src/lib/doc.ts')

const rows = []
for (const [set, info] of Object.entries(SETS)) {
  if (only && !only.includes(set)) continue
  const files = spread(svgsIn(await tarball(info), info.dir), per)
  for (const { name, text } of files) {
    const row = { set, name, result: '', off: 0, notes: [] }
    rows.push(row)
    const before = draw(text)
    if (!before) {
      row.result = 'unreadable'
      continue
    }
    let opened
    try {
      opened = importSvg(text)
    } catch (error) {
      row.result = 'crashed'
      row.notes = [String(error instanceof Error ? error.message : error)]
      continue
    }
    row.notes = opened.notes
    if (!opened.trace.paths.length) {
      row.result = 'no shapes'
      continue
    }
    const again = buildSvg(docFromTrace(opened.trace))
    const after = draw(again, before.height)
    row.off = after ? differ(before, after) : 1
    row.result = row.off < MATCH ? 'match' : 'differs'
    row.svg = again
    row.before = before
    row.after = after
  }
}
await vite.close()

const count = (r, set) => rows.filter((x) => x.result === r && (!set || x.set === set)).length
console.log(`\nOpened ${rows.length} SVGs the way the app opens one to edit, and drew each before and after (resvg, ${WIDTH} px, a pixel differs past ${TOLERANCE}/255).\n`)
console.log('  set            files  match   differs  no shapes  crashed  unreadable')
for (const set of [...new Set(rows.map((r) => r.set))]) {
  const n = rows.filter((r) => r.set === set).length
  console.log(`  ${set.padEnd(14)} ${String(n).padStart(5)}  ${String(count('match', set)).padStart(5)}   ${String(count('differs', set)).padStart(7)}  ${String(count('no shapes', set)).padStart(9)}  ${String(count('crashed', set)).padStart(7)}  ${String(count('unreadable', set)).padStart(10)}`)
}
const drawn = rows.filter((r) => r.result !== 'unreadable')
const share = drawn.length ? count('match') / drawn.length : 0
console.log(`\n  ${count('match')} of ${drawn.length} drawable files match (${(share * 100).toFixed(1)}%); ${count('crashed')} crashed.\n`)
const worst = rows.filter((r) => r.result === 'differs' || r.result === 'crashed' || r.result === 'no shapes').sort((a, b) => b.off - a.off).slice(0, worstN)
if (worst.length) console.log('  The furthest off:')
for (const r of worst) console.log(`    ${r.set}/${r.name}: ${r.result === 'differs' ? `${(r.off * 100).toFixed(1)}% of pixels differ` : r.result}${r.notes.length ? ` (noted: ${r.notes.join(', ')})` : ''}`)

if (out) {
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'report.json'), JSON.stringify(rows.map(({ set, name, result, off, notes }) => ({ set, name, result, off: Math.round(off * 10000) / 10000, notes })), null, 1))
  for (const r of worst.filter((x) => x.svg)) writeFileSync(join(out, `${r.set}-${r.name.replace(/\.svg$/, '')}-after.svg`), r.svg)
  console.log(`\n  Wrote ${join(out, 'report.json')} and the worst files' SVGs as opened.`)
}
if (min !== null && share < min) {
  console.error(`\nUnder the line: ${(share * 100).toFixed(1)}% match, --min is ${(min * 100).toFixed(1)}%.`)
  process.exit(1)
}
