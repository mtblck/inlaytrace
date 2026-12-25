/**
 * The held-out images (scripts/fixtures/heldout), loaded and measured:
 * `npm run score:heldout`. Nothing in the tracer is tuned on them.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeJpeg, isJpeg } from '../../packages/inlay/bin/jpeg.mjs'
import { matchMask, pngRgba, renderOnWhite, root } from './bench-files.mjs'
import { svgStats } from './svg-stats.mjs'

const DIR = join(root, 'scripts/fixtures/heldout')
const read = (file) => {
  const bytes = readFileSync(join(DIR, file))
  return isJpeg(bytes) ? decodeJpeg(bytes) : pngRgba(bytes)
}

/** The list, or the part of it asked for. A name that isn't there is an error, not an empty table. */
export function heldout({ only, kind } = {}) {
  const all = JSON.parse(readFileSync(join(DIR, 'images.json'), 'utf8'))
  const unknown = (only ?? []).filter((id) => !all.some((x) => x.id === id))
  if (unknown.length) throw new Error(`No such image: ${unknown.join(', ')}. There are: ${all.map((x) => x.id).join(', ')}.`)
  const kinds = [...new Set(all.map((x) => x.kind))]
  if (kind && !kinds.includes(kind)) throw new Error(`No such kind: ${kind}. There are: ${kinds.join(', ')}.`)
  return all.filter((x) => (!only || only.includes(x.id)) && (!kind || x.kind === kind))
}

/** An entry's pixels: what is traced, and what the trace is compared with (the clean artwork, or the photographed page itself). */
export function pixelsOf(entry) {
  const input = read(entry.input)
  return { input, reference: entry.clean ? read(entry.clean) : input }
}

const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]

/** Otsu's threshold: the gray level that best parts an image's pixels into dark and light. */
export function otsu(data) {
  const bins = new Float64Array(256)
  for (let i = 0; i < data.length; i += 4) bins[Math.round(luma(data, i))]++
  const total = data.length / 4
  let sum = 0
  for (let v = 0; v < 256; v++) sum += v * bins[v]
  let best = -1
  let at = 127
  let n = 0
  let dark = 0
  for (let v = 0; v < 256; v++) {
    n += bins[v]
    dark += v * bins[v]
    if (!n || n === total) continue
    const between = n * (total - n) * (dark / n - (sum - dark) / (total - n)) ** 2
    if (between > best) {
      best = between
      at = v
    }
  }
  return at
}

/** The share (%) of pixels that are ink in both or paper in both: each image split at its own Otsu threshold. */
export function inkMatch(render, reference) {
  if (render.width !== reference.width || render.height !== reference.height) throw new Error('The two images are not the same size.')
  const a = render.pixels ?? render.data
  const b = reference.data
  const at = otsu(b)
  let same = 0
  for (let i = 0; i < b.length; i += 4) same += luma(a, i) <= 127 === luma(b, i) <= at
  return (400 * same) / b.length
}

/** The share (%) of pixels within 32 of 255 levels in every channel, as `score:bench` counts it. */
export function colorMatch(render, reference) {
  const ok = matchMask(render, reference)
  let same = 0
  for (const x of ok) same += x
  return (100 * same) / ok.length
}

/** A black-ink trace of a page has no paper color to compare, so a photographed page traced as Line art is compared ink for ink. */
export const byInk = (entry) => entry.look === 'lineart' && !entry.clean

export function measure(entry, svg, reference) {
  const render = renderOnWhite(svg, reference.width)
  const { anchors, bytes } = svgStats(svg)
  return { match: byInk(entry) ? inkMatch(render, reference) : colorMatch(render, reference), nodes: anchors, bytes }
}

/** Means and totals over some rows: match averaged per image, the rest summed. */
export const summarize = (rows) => ({
  match: rows.reduce((n, r) => n + r.match, 0) / rows.length,
  nodes: rows.reduce((n, r) => n + r.nodes, 0),
  bytes: rows.reduce((n, r) => n + r.bytes, 0),
  ms: rows.reduce((n, r) => n + r.ms, 0),
})
