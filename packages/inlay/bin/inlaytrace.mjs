#!/usr/bin/env node
/**
 * The command line (#165, batches #405):
 *
 *   npx inlaytrace logo.png -o logo.svg --preset logo
 *   npx inlaytrace images/ -o svgs/ --recursive --preset auto --report report.json
 *
 * One image without `-o` goes to stdout, or to the file `-o` names. Several,
 * a folder or a glob (or `-o` a folder) is a batch (batch.mjs), traced on
 * worker threads. PNGs decode with no dependencies; other formats need sharp,
 * and `--optimize` svgo, installed next to inlaytrace.
 *
 * Exit codes: 0 done; 1 a file failed (or, with --strict, warned); 2 a usage
 * error. The flags and exit codes are covered by semver (docs/package.md).
 */
import { existsSync, statSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { parseArgs } from 'node:util'
import { presets } from '../dist/index.js'
import { batch, reportEntry } from './batch.mjs'
import { isSvg } from './decode.mjs'
import { isGlob } from './inputs.mjs'
import { traceBytes } from './job.mjs'
import { loadOptimizer, SVGO_MISSING } from './svgo.mjs'

const PRESETS = Object.keys(presets)

const HELP = `Usage: inlaytrace <image> [-o out.svg] [options]
       inlaytrace <images, folders or globs…> [-o <folder>] [options]

Traces a PNG (or, with sharp installed, a JPEG, WebP, GIF, TIFF or AVIF) into
an SVG. One image goes to stdout without -o. Several images, a folder or a glob
make a batch: each SVG goes into the -o folder, or beside its image.

  -o, --output <path>     the SVG file, or for a batch the folder for the SVGs
  -p, --preset <name>     auto, ${PRESETS.join(', ')} (default logo).
                          auto picks poster, illustration, lineart or logo for each image
  -c, --colors <n>        at most this many colors
      --palette <list>    your own colors, comma-separated: '#111111,#e63946'
      --speckle <px>      merge regions smaller than this square
      --tolerance <px>    how far the outline may stray from the pixels
      --corner <deg>      turns sharper than this stay corners
      --shapes <mode>     color presets: cutout, tiled (no overlaps) or layers
      --exact-shapes      draw circles and rectangles exactly (--no-exact-shapes)
      --threshold <0-255> lineart and centerline: ink is darker than this
      --invert            lineart and centerline: light ink on a dark background
      --deblur            color presets: take the blur out of a soft image first
      --grayscale         color presets: grays only, --colors of them
      --stroke-width <px> centerline: the stroke width
      --optimize          shrink the SVG with svgo, as the app's download does
                          (needs svgo: npm install svgo)

Batches:
  -r, --recursive         look in subfolders too, and keep the folders under -o
      --overwrite         trace again when the SVG is already there (else skipped)
  -j, --jobs <n>          images traced at once (default ${availableParallelism()}, the cores)
      --report <file>     write a JSON report of every file
      --strict            exit 1 when any trace has a warning
  -q, --quiet             print only failures

  -h, --help
  -v, --version

Exit codes: 0 done, 1 a file failed (or warned, with --strict), 2 a usage error.
More: https://inlaytrace.com/docs/package/command-line/`

/** A usage error: the message, a pointer to --help, exit code 2. */
const usage = (message) => {
  console.error(`inlaytrace: ${message}\nSee inlaytrace --help.`)
  process.exit(2)
}
/** A file that couldn't be traced: exit code 1. */
const fail = (message) => {
  console.error(`inlaytrace: ${message}`)
  process.exit(1)
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    allowNegative: true,
    options: {
      output: { type: 'string', short: 'o' },
      preset: { type: 'string', short: 'p' },
      colors: { type: 'string', short: 'c' },
      palette: { type: 'string' },
      speckle: { type: 'string' },
      tolerance: { type: 'string' },
      corner: { type: 'string' },
      shapes: { type: 'string' },
      layers: { type: 'boolean' }, // removed in 0.18: read only to say what replaced it
      'exact-shapes': { type: 'boolean' },
      threshold: { type: 'string' },
      invert: { type: 'boolean' },
      deblur: { type: 'boolean' },
      grayscale: { type: 'boolean' },
      'stroke-width': { type: 'string' },
      optimize: { type: 'boolean' },
      recursive: { type: 'boolean', short: 'r' },
      overwrite: { type: 'boolean' },
      jobs: { type: 'string', short: 'j' },
      report: { type: 'string' },
      strict: { type: 'boolean' },
      quiet: { type: 'boolean', short: 'q' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
} catch (e) {
  usage(e.message)
}
const { values, positionals } = parsed

const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
if (values.version) {
  console.log(version)
  process.exit(0)
}
if (values.help) {
  console.log(HELP)
  process.exit(0)
}
if (!positionals.length) {
  console.error(HELP)
  process.exit(2)
}

const num = (name, v) => {
  if (v === undefined) return undefined
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) usage(`--${name} needs a number, not "${v}"`)
  return n
}

const options = {
  preset: values.preset,
  colors: num('colors', values.colors),
  palette: values.palette?.split(',').map((c) => c.trim().toLowerCase()),
  speckle: num('speckle', values.speckle),
  tolerance: num('tolerance', values.tolerance),
  cornerAngle: num('corner', values.corner),
  shapes: values.shapes,
  exactShapes: values['exact-shapes'],
  threshold: values.threshold === undefined ? undefined : values.threshold === 'auto' ? 'auto' : num('threshold', values.threshold),
  invert: values.invert,
  deblur: values.deblur,
  grayscale: values.grayscale,
  strokeWidth: num('stroke-width', values['stroke-width']),
}
// Left out rather than undefined, so a worker gets plain data and the preset's defaults win.
for (const k of Object.keys(options)) if (options[k] === undefined) delete options[k]
if (values.layers !== undefined) usage(`--${values.layers ? '' : 'no-'}layers was removed in 0.18: use --shapes ${values.layers ? 'layers' : 'cutout'}`)
if (options.shapes !== undefined && !['cutout', 'tiled', 'layers'].includes(options.shapes)) usage(`--shapes is cutout, tiled or layers, not "${options.shapes}"`)
if (options.preset && options.preset !== 'auto' && !PRESETS.includes(options.preset)) usage(`no preset "${options.preset}". Use auto or one of: ${PRESETS.join(', ')}`)
for (const c of options.palette ?? []) if (!/^#[0-9a-f]{6}$/.test(c)) usage(`--palette colors are #rrggbb, not "${c}"`)
const jobs = values.jobs === undefined ? availableParallelism() : Number(values.jobs)
if (!Number.isInteger(jobs) || jobs < 1) usage(`--jobs needs a whole number from 1, not "${values.jobs}"`)

let optimize = null
if (values.optimize) {
  optimize = await loadOptimizer()
  if (!optimize) usage(SVGO_MISSING)
}

const isDir = (p) => existsSync(p) && statSync(p).isDirectory()
const out = values.output
const many = positionals.length > 1 || positionals.some((p) => isGlob(p) && !existsSync(p)) || isDir(positionals[0]) || (out !== undefined && (isDir(out) || /[\\/]$/.test(out)))

if (many) {
  if (out !== undefined && /\.svg$/i.test(out) && !isDir(out)) usage(`-o ${out} is one file, and these are several images: give a folder`)
  process.exitCode = await batch(positionals, {
    outDir: out,
    recursive: !!values.recursive,
    overwrite: !!values.overwrite,
    jobs,
    options,
    optimize: !!values.optimize,
    report: values.report,
    quiet: !!values.quiet,
    strict: !!values.strict,
    version,
  })
} else {
  process.exitCode = await single(positionals[0])
}

/** One image, as before batches: to stdout, or to the file -o names (written over if it's there). */
async function single(input) {
  const start = performance.now()
  let bytes
  try {
    bytes = await readFile(input)
  } catch (e) {
    fail(`can't read ${input}: ${e.code ?? e.message}`)
  }
  let record
  if (isSvg(bytes)) {
    if (!values.quiet) console.error(`inlaytrace: skipped ${input}: an SVG already`)
    record = { input, output: out ?? null, status: 'skipped', reason: 'an SVG already' }
  } else {
    let t
    try {
      t = await traceBytes(bytes, input, options, optimize)
    } catch (e) {
      fail(e.message)
    }
    if (out) {
      try {
        await writeFile(out, t.svg)
      } catch (e) {
        fail(`can't write ${out}: ${e.code ?? e.message}`)
      }
      if (!values.quiet) console.error(`inlaytrace: ${input} → ${out} (${t.width} × ${t.height}, ${(Buffer.byteLength(t.svg) / 1024).toFixed(1)} KB)`)
    } else process.stdout.write(t.svg)
    if (!values.quiet) for (const w of t.warnings) console.error(`inlaytrace: warning (${w.code}): ${w.message}`)
    const { svg, ...rest } = t
    record = { input, output: out ?? null, status: 'traced', ...rest, bytes: Buffer.byteLength(svg) }
  }
  record.ms = Math.round(performance.now() - start)
  if (values.report) {
    const traced = record.status === 'traced' ? 1 : 0
    const totals = { files: 1, traced, skipped: 1 - traced, failed: 0, warned: record.warnings?.length ? 1 : 0, ms: record.ms }
    await writeFile(values.report, JSON.stringify({ inlaytrace: version, jobs: 1, files: [reportEntry(record)], totals }, null, 2) + '\n')
  }
  return values.strict && record.warnings?.length ? 1 : 0
}
