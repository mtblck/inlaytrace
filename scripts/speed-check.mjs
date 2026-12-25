/**
 * Whether a change makes tracing slower: times two builds of the package on the same images, turn about, in one
 * process, and says whether their SVGs differ. CI runs it on every pull request that touches the tracer
 * (.github/workflows/speed.yml), since JPEG traces once doubled in time over two releases and nothing noticed.
 *
 *   node scripts/speed-check.mjs <base dist> <head dist> [--runs 3] [--summary file.md] [--accept]
 *
 * It exits 1 when the images together take MOST_ALL times as long as on base, or any one of them MOST_ONE times.
 * `--accept` reports the same and exits 0 (the `slower-ok` label, for a slowdown worth its result). Times are the
 * fastest of the runs: other work on the machine only ever adds to one.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Resvg } from '@resvg/resvg-js'
import jpeg from 'jpeg-js'
import { report } from './lib/speed.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: 'string', default: '3' }, summary: { type: 'string' }, accept: { type: 'boolean', default: false } },
})
if (positionals.length !== 2) {
  console.error('Usage: node scripts/speed-check.mjs <base dist> <head dist> [--runs 3] [--summary file.md] [--accept]')
  process.exit(2)
}
const runs = Math.max(1, Number(values.runs) || 3)

const decode = (bytes) => jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true })
const drawn = (name, width) => {
  const { pixels, width: w, height: h } = new Resvg(readFileSync(join(root, 'scripts/fixtures', `${name}.svg`)), { fitTo: { mode: 'width', value: width }, background: '#fff' }).render()
  return { data: new Uint8ClampedArray(pixels), width: w, height: h }
}
const asJpeg = (image, quality) => decode(jpeg.encode({ data: image.data, width: image.width, height: image.height }, quality).data)

// JPEGs most of all: the clean-up they need is where the time goes. One PNG, one photo.
const images = [
  ['Truck, JPEG, Logo', decode(readFileSync(join(root, 'apps/site/src/art/truck.jpg'))), 'logo'],
  ['Truck, JPEG, Illustration', decode(readFileSync(join(root, 'apps/site/src/art/truck.jpg'))), 'illustration'],
  ['Painted, JPEG, Illustration', asJpeg(drawn('painted', 1000), 80), 'illustration'],
  ['Emblem, JPEG, Logo', asJpeg(drawn('emblem', 1000), 80), 'logo'],
  ['Emblem, PNG, Logo', drawn('emblem', 1000), 'logo'],
  ['Coffee photo, Poster', decode(readFileSync(join(root, 'scripts/fixtures/photos/coffee.jpg'))), 'poster'],
]

const [base, head] = await Promise.all(positionals.map((dir) => import(pathToFileURL(join(resolve(dir), 'index.js')).href)))
const trace = (build, image, preset) => {
  build.clearCaches()
  const from = performance.now()
  const traced = build.trace(image, { preset })
  const ms = performance.now() - from
  const svg = build.toSvg(traced)
  if (!svg.includes('<path')) throw new Error(`${preset}: no paths in the SVG`)
  return { ms, svg }
}

const rows = images.map(([name, image, preset]) => {
  // A run of each first, untimed, so neither pays for being compiled.
  const before = { ms: Infinity, svg: trace(base, image, preset).svg }
  const after = { ms: Infinity, svg: trace(head, image, preset).svg }
  for (let run = 0; run < runs; run++)
    for (const [build, best] of run % 2 ? [[head, after], [base, before]] : [[base, before], [head, after]]) best.ms = Math.min(best.ms, trace(build, image, preset).ms)
  return { name, base: before.ms, head: after.ms, same: before.svg === after.svg }
})

const { text, slower } = report(rows, values.accept)
console.log(text)
if (values.summary) appendFileSync(values.summary, `${text}\n`)
process.exit(slower && !values.accept ? 1 : 0)
