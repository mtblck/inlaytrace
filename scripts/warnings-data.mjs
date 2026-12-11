#!/usr/bin/env node
/**
 * The numbers behind `traceWarnings`' limits (packages/inlay/src/warnings.ts):
 * `node scripts/warnings-data.mjs` after `npm run build -w packages/inlay`.
 *
 * Traces every image `npm run score`, `score:photos` and `score:bench` use,
 * plus the app's four samples, with every preset, through the built package
 * as the command line does (full size, the preset's defaults), and prints
 * shapes per megapixel, SVG bytes per pixel, the guess and the warnings for
 * each. Each image is marked with the presets that suit it (the one the
 * scores or the samples use it with); a warning there is a false alarm.
 *
 * The SVG fixtures are drawn at 640 px by resvg and saved as JPEG q72, as
 * `npm run score` does in Chromium. The benchmark's JPEGs come from the cache
 * `npm run score:bench` fills (.cache/bench/perfectvector); without it they're
 * left out.
 *
 *   node scripts/warnings-data.mjs [--json out.json] [--only name,name]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import sharp from 'sharp'
import { root } from './lib/bench-files.mjs'
import { guessPreset, presets, toSvg, trace, traceWarnings } from '../packages/inlay/dist/index.js'

const args = process.argv.slice(2)
const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const only = value('only')?.split(',')
const ALL = Object.keys(presets)

const raw = async (input) => {
  const { data, info } = await sharp(input).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}
/** An SVG drawn at 640 px and saved as JPEG q72, as `npm run score` prepares its fixtures. */
const drawn = async (svg) => {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 640 }, background: '#ffffff', font: { loadSystemFonts: false } }).render().asPng()
  return raw(await sharp(png).flatten({ background: '#ffffff' }).jpeg({ quality: 72 }).toBuffer())
}

// [name, load, presets that suit it]
const fixtures = (file, ok) => [file.replace('.svg', ''), () => drawn(readFileSync(join(root, 'scripts/fixtures', file), 'utf8')), ok]
const ART = readFileSync(join(root, 'apps/app/src/lib/sample.ts'), 'utf8').match(/const ART = `([\s\S]*?)`/)[1]
const COLOR = ['logo', 'illustration']
const LINES = ['lineart', 'centerline', 'outline']
const images = [
  ['badge', () => drawn(ART), ['logo', 'illustration', 'outline', 'poster']],
  fixtures('emblem.svg', ['logo']),
  fixtures('pinwheel.svg', ['logo']),
  fixtures('strokes.svg', ['lineart', 'centerline']),
  fixtures('outline.svg', ['outline', 'illustration']),
  fixtures('junctions.svg', LINES),
  fixtures('junctions-thin.svg', LINES),
  fixtures('junctions-hair.svg', LINES),
  fixtures('junctions-thick.svg', ['lineart', 'centerline']),
  fixtures('broken.svg', LINES),
  fixtures('overlap.svg', COLOR),
  fixtures('shaded.svg', [...COLOR, 'poster']),
  fixtures('gradients.svg', COLOR),
  fixtures('gradients-outlined.svg', [...COLOR, 'outline']),
  fixtures('gradients-lettering.svg', COLOR),
  fixtures('gradients-multistop.svg', COLOR),
  fixtures('gradients-soft.svg', COLOR),
  fixtures('gradients-glossy.svg', COLOR),
  fixtures('painted.svg', ['illustration', 'outline', 'poster']),
  ...['chelsea', 'coffee', 'rocket'].map((n) => [`photo-${n}`, () => raw(join(root, `scripts/fixtures/photos/${n}.jpg`)), ['poster']]),
  ['sample-cardinal', () => raw(join(root, 'apps/app/public/samples/cardinal.webp')), ['poster']],
  ['sample-blue-jay', () => raw(join(root, 'apps/app/public/samples/blue-jay.webp')), ['logo']],
  ['sample-night-window', () => raw(join(root, 'apps/app/public/samples/night-window.webp')), ['illustration']],
  ['sample-pumpkin-patch', () => raw(join(root, 'apps/app/public/samples/pumpkin-patch.webp')), ['outline']],
]
const BENCH = join(root, '.cache/bench/perfectvector')
const benchLooks = { 'coffee-icon': 'logo', 'bakery-badge': 'logo', wordmark: 'logo', 'weather-icons': 'logo', 'fox-mascot': 'logo', 'lighthouse-scene': 'illustration', 'still-life': 'illustration', 'lemon-lineart': 'lineart' }
for (const [id, look] of Object.entries(benchLooks))
  if (existsSync(join(BENCH, id, 'input.jpg'))) images.push([`bench-${id}`, () => raw(join(BENCH, id, 'input.jpg')), [look]])

const rows = []
const photos = new Set(images.filter(([, , ok]) => ok.length === 1 && ok[0] === 'poster').map(([name]) => name))
console.log(`  ${'Image'.padEnd(26)} ${'Preset'.padEnd(13)} Size        Guess     Shapes   /MP      B/px   ms     Warnings`)
for (const [name, load, ok] of images) {
  if (only && !only.includes(name)) continue
  const image = await load()
  const guess = guessPreset(image)
  for (const preset of ALL) {
    const t = performance.now()
    const result = trace(image, { preset })
    const ms = performance.now() - t
    const svg = toSvg(result)
    const mp = (image.width * image.height) / 1e6
    const warnings = traceWarnings(result, image, preset).map((w) => w.code)
    const row = { name, preset, suits: ok.includes(preset), width: image.width, height: image.height, guess, shapes: result.paths.length, shapesPerMp: Math.round(result.paths.length / mp), bytesPerPx: Number((svg.length / (image.width * image.height)).toFixed(3)), ms: Math.round(ms), warnings }
    rows.push(row)
    console.log(
      `  ${(ok.includes(preset) ? '* ' : '  ') + name.padEnd(24)} ${preset.padEnd(13)} ${`${image.width}×${image.height}`.padEnd(11)} ${guess.padEnd(9)} ${String(row.shapes).padStart(6)} ${String(row.shapesPerMp).padStart(6)} ${row.bytesPerPx.toFixed(3).padStart(8)} ${String(row.ms).padStart(5)}  ${warnings.join(' ')}`,
    )
  }
}

// What a limit has to separate: the presets that suit each image, against every other pairing.
const quiet = rows.filter((r) => r.suits)
const max = (list, key) => Math.max(...list.map((r) => r[key]))
console.log(`\n  ${quiet.length} suited pairings: at most ${max(quiet, 'shapesPerMp')} shapes/MP, ${max(quiet, 'bytesPerPx')} B/px; ${quiet.filter((r) => r.warnings.length).length} warned`)
// The known-bad pairings: a photo (an image only Poster suits) traced with a flat-color preset.
const photoFlat = rows.filter((r) => photos.has(r.name) && ['logo', 'illustration', 'outline', 'pixel'].includes(r.preset))
console.log(`  ${photoFlat.length} photos traced with a flat-color preset: ${photoFlat.filter((r) => r.warnings.length).length} warned`)
for (const r of quiet.filter((r) => r.warnings.length)) console.log(`  false alarm: ${r.name} with ${r.preset}: ${r.warnings.join(', ')}`)
if (value('json')) writeFileSync(value('json'), JSON.stringify(rows, null, 2))
