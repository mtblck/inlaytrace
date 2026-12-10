/**
 * PerfectVector's public benchmark as files, shared by `npm run score:bench`
 * and `npm run score:detail`: the download-once cache, the clean artwork, and
 * the pixel match, counted their way (a pixel matches when every channel is
 * within 32 of 255 levels of the clean artwork).
 *
 * Their files go into .cache/bench/perfectvector (ignored by git; they are
 * theirs, so they are never committed) and are checked against the SHA-256
 * hashes in their figures file. They are read as data only.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { Resvg } from '@resvg/resvg-js'
import { decode as decodePng } from 'fast-png'

export const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = 'https://perfectvector.com/benchmarks/open-source-tracers'
const CACHE = join(root, '.cache/bench/perfectvector')
/** Levels (of 255) a channel may differ by and still match: their tolerance. */
export const TOLERANCE = 32

/**
 * The look for each image: what the guide picks for that kind of art (Logo for
 * logos and icons, Illustration for scenes, Line art for a black drawing).
 * PerfectVector takes no settings, so Inlay gets no per-image tuning either:
 * only the look a person would choose by looking at the image.
 */
export const LOOKS = {
  'coffee-icon': 'logo',
  'bakery-badge': 'logo',
  wordmark: 'logo',
  'weather-icons': 'logo',
  'fox-mascot': 'logo',
  'lighthouse-scene': 'illustration',
  'still-life': 'illustration',
  'lemon-lineart': 'lineart',
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * A file of theirs, from the cache or downloaded into it. `expected` is its SHA-256 from their figures.
 * Names come from their figures file, so they are checked: plain relative paths only, nothing that could leave the cache.
 * A download is written only once its hash is right.
 */
export async function fetchFile(name, expected) {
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
export function unzip(zip) {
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
export function pngRgba(bytes) {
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

/** An SVG rendered by resvg at `width` on white, with no system fonts: the pixels the benchmark counts. */
export function renderOnWhite(svg, width) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
}

/** Which pixels of `render` match `clean`: 1 where every channel is within TOLERANCE. */
export function matchMask(render, clean) {
  if (render.width !== clean.width || render.height !== clean.height) throw new Error(`The SVG renders at ${render.width} × ${render.height}, the artwork is ${clean.width} × ${clean.height}.`)
  const a = render.pixels
  const b = clean.data
  const ok = new Uint8Array(clean.width * clean.height)
  for (let i = 0, p = 0; i < a.length; i += 4, p++) {
    if (Math.abs(a[i] - b[i]) <= TOLERANCE && Math.abs(a[i + 1] - b[i + 1]) <= TOLERANCE && Math.abs(a[i + 2] - b[i + 2]) <= TOLERANCE) ok[p] = 1
  }
  return ok
}

/** The benchmark: their figures, and the clean artwork by name, from the cache or downloaded into it. */
export async function loadBenchmark(only) {
  const figuresBytes = await fetchFile('figures.json')
  const figures = JSON.parse(figuresBytes.toString('utf8'))
  // Every hash is theirs: a file is trusted as far as their figures file is, and no further. It is only ever parsed, counted and rendered.
  const samples = figures.samples.filter((s) => /^[a-z0-9-]+$/.test(s.id) && (!only || only.includes(s.id)))
  if (!samples.length) throw new Error(`No such image. The benchmark has: ${figures.samples.map((s) => s.id).join(', ')}.`)
  const originals = unzip(await fetchFile(figures.cleanOriginals.file, figures.cleanOriginals.sha256))
  return { figuresBytes, figures, samples, originals }
}

/** One sample's clean artwork, checked against its hash. */
export function cleanOf(originals, sample) {
  const bytes = originals.get(`clean-originals/${sample.id}.png`)
  if (!bytes || sha256(bytes) !== sample.cleanSha256) throw new Error(`The clean artwork for ${sample.id} is missing or doesn't match its hash.`)
  return pngRgba(bytes)
}
