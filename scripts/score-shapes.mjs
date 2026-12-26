#!/usr/bin/env node
/**
 * How truly small shapes come out: `npm run score:shapes`.
 *
 * Eleven shapes (dots, squares, triangles, stars, plus signs, drops, rings…), 6 to 40 px across, each drawn four
 * times at a different place between the pixels and a different turn, in four colors, then traced from a PNG and from
 * JPEGs. The number is how far the traced edge lies from the true one on average, in px: the area where the two
 * differ, over the length of the shape's outline. The other scores count pixels over a whole picture, where a star
 * drawn as a blob is a few dozen of them; this one is only about such shapes (#147).
 *
 *   npm run score:shapes
 *   npm run score:shapes -- --preset illustration
 *   npm run score:shapes -- --scale 2          enlarged first, as Fine detail does (Chromium: CHROME_PATH)
 *   npm run score:shapes -- --scale 4          past 2×, with the blur the app gives a small image
 *   npm run score:shapes -- --out /tmp/shapes  keep the drawing and its traces
 *
 * Deterministic. A tenth of a pixel is hard to see at the picture's size; half a pixel is a star with no points.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { Resvg } from '@resvg/resvg-js'
import { encode as encodePng } from 'fast-png'
import jpeg from 'jpeg-js'
import { startTracer } from './lib/tracer.mjs'

const { values } = parseArgs({ options: { preset: { type: 'string', default: 'logo' }, scale: { type: 'string', default: '1' }, out: { type: 'string' } } })
const scale = Number(values.scale)
if (!(scale >= 1 && scale <= 8)) throw new Error('--scale is from 1 to 8.')

const SIZES = [6, 8, 10, 12, 16, 20, 28, 40]
const INKS = ['#1b1b28', '#c8322b', '#2a5fb8', '#4f7a34']
const PAPER = '#f4ecd8'
const CELL = 56
/** Drawn and compared at this many times the size. */
const K = 8

let seed = 7
const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const degrees = (a) => (a * 180) / Math.PI
const path = (pts) => `<path d="M${pts.map((p) => p.map((v) => v.toFixed(4)).join(' ')).join('L')}Z"/>`
/** `n` corners evenly round the middle; with `inner`, a star's, every other one that share of the way out. */
const round = (n, r, turn, inner) =>
  Array.from({ length: inner ? 2 * n : n }, (_, i) => {
    const a = turn + (i * 2 * Math.PI) / (inner ? 2 * n : n)
    const out = inner && i % 2 ? r * inner : r
    return [out * Math.cos(a), out * Math.sin(a)]
  })

/** Each shape `d` px across and turned by `a`: its SVG, and about how long its outline is. */
const SHAPES = {
  circle: (d) => [`<circle r="${d / 2}"/>`, 3.14 * d],
  ellipse: (d, a) => [`<ellipse rx="${d / 2}" ry="${d / 3.2}" transform="rotate(${degrees(a)})"/>`, 2.6 * d],
  square: (d) => [`<rect x="${-d / 2}" y="${-d / 2}" width="${d}" height="${d}"/>`, 4 * d],
  'square, turned': (d, a) => [path(round(4, 0.6 * d, a)), 3.4 * d],
  'rounded box': (d) => [`<rect x="${-d / 2}" y="${-d / 3}" width="${d}" height="${(2 * d) / 3}" rx="${d / 6}"/>`, 3.05 * d],
  triangle: (d, a) => [path(round(3, d / 2, a)), 2.6 * d],
  hexagon: (d, a) => [path(round(6, d / 2, a)), 3 * d],
  star: (d, a) => [path(round(5, d / 2, a, 0.45)), 3.3 * d],
  plus: (d) => {
    const o = d / 2
    const i = d / 6
    return [path([[-i, -o], [i, -o], [i, -i], [o, -i], [o, i], [i, i], [i, o], [-i, o], [-i, i], [-o, i], [-o, -i], [-i, -i]]), 4 * d]
  },
  drop: (d, a) => [
    `<path transform="rotate(${degrees(a)})" d="M0 ${-d / 2}C${d * 0.1} ${-d * 0.2} ${d * 0.36} 0 ${d * 0.36} ${d * 0.17}A${d * 0.36} ${d * 0.34} 0 0 1 ${-d * 0.36} ${d * 0.17}C${-d * 0.36} 0 ${-d * 0.1} ${-d * 0.2} 0 ${-d / 2}Z"/>`,
    2.9 * d,
  ],
  ring: (d, a, ink) => [`<circle r="${d * 0.4}" fill="none" stroke="${ink}" stroke-width="${d * 0.2}"/>`, 5 * d],
}
const names = Object.keys(SHAPES)
const W = CELL * SIZES.length * 2
const H = CELL * names.length * 2

const cells = []
let body = ''
names.forEach((name, row) =>
  SIZES.forEach((d, col) => {
    INKS.forEach((ink, k) => {
      const x = (col * 2 + (k & 1)) * CELL
      const y = (row * 2 + (k >> 1)) * CELL
      const [el, length] = SHAPES[name](d, random() * 2 * Math.PI, ink)
      body += `<g fill="${ink}" transform="translate(${(x + CELL / 2 + random()).toFixed(3)} ${(y + CELL / 2 + random()).toFixed(3)})">${el}</g>`
      cells.push({ name, d, ink, x, y, length })
    })
  }),
)
const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${PAPER}"/>${body}</svg>`
const render = (svg, k) => new Resvg(svg, { fitTo: { mode: 'width', value: W * k }, background: '#ffffff', font: { loadSystemFonts: false } }).render().pixels
const clean = Buffer.from(render(drawing, 1))
const truth = render(drawing, K)

const inputs = {
  PNG: [encodePng({ width: W, height: H, data: clean, channels: 4 }), 'image/png'],
  'JPEG q90': [jpeg.encode({ width: W, height: H, data: clean }, 90).data, 'image/jpeg'],
  'JPEG q72': [jpeg.encode({ width: W, height: H, data: clean }, 72).data, 'image/jpeg'],
}
const { enlarge, closeBrowser } = scale > 1 ? await import('./lib/enlarge.mjs') : {}
const pixelsOf = ([bytes, type]) => {
  if (enlarge) return enlarge(bytes, type, scale, { blur: scale > 2 ? scale / 2 : 0 })
  return { width: W, height: H, data: type === 'image/png' ? Uint8ClampedArray.from(clean) : Uint8ClampedArray.from(jpeg.decode(bytes, { useTArray: true }).data) }
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
/** How far a cell's traced edge is from the true one, in px. A pixel is ink or paper by which it is nearer, so a color a little off doesn't count. */
function edgeError(traced, { ink, x, y, length }) {
  const paper = rgb(PAPER)
  const d = rgb(ink).map((v, i) => v - paper[i])
  const len2 = d.reduce((s, v) => s + v * v, 0)
  const isInk = (px, i) => {
    const t = d.reduce((s, v, c) => s + (px[i + c] - paper[c]) * v, 0) / len2
    return Math.max(0, Math.min(1, (t - 0.35) / 0.3))
  }
  let apart = 0
  for (let v = y * K; v < (y + CELL) * K; v++)
    for (let u = x * K; u < (x + CELL) * K; u++) {
      const i = (v * W * K + u) * 4
      apart += Math.abs(isInk(truth, i) - isInk(traced, i))
    }
  return apart / (K * K) / length
}

const tracer = await startTracer()
if (values.out) {
  mkdirSync(values.out, { recursive: true })
  writeFileSync(join(values.out, 'drawing.svg'), drawing)
}
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length
for (const [input, source] of Object.entries(inputs)) {
  const svg = tracer.toSvg(tracer.trace(await pixelsOf(source), { preset: values.preset, ...(scale > 1 ? { scale } : {}) }))
  if (values.out) writeFileSync(join(values.out, `${input.toLowerCase().replace(' ', '-')}.svg`), svg)
  const traced = render(svg, K)
  const errors = cells.map((c) => ({ ...c, error: edgeError(traced, c) }))
  const line = (label, of) => console.log(`  ${label.padEnd(16)}${SIZES.map((d) => mean(of.filter((e) => e.d === d).map((e) => e.error)).toFixed(2).padStart(6)).join('')}${mean(of.map((e) => e.error)).toFixed(3).padStart(9)}`)
  console.log(`\n${values.preset}, ${input}${scale > 1 ? `, ${scale}×` : ''}: how far edges are off, px (${(svg.length / 1024).toFixed(0)} KB)`)
  console.log(`  ${'px across'.padEnd(16)}${SIZES.map((d) => String(d).padStart(6)).join('')}${'mean'.padStart(9)}`)
  for (const name of names) line(name, errors.filter((e) => e.name === name))
  line('all', errors)
}
await closeBrowser?.()
await tracer.vite.close()
