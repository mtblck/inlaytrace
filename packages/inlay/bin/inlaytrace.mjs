#!/usr/bin/env node
/**
 * The command line (#165, batches #405):
 *
 *   npx inlaytrace logo.png -o logo.svg --preset logo
 *   npx inlaytrace images/ -o svgs/ --recursive --preset auto --report report.json
 *
 * One image without `-o` goes to stdout, or to the file `-o` names. Several,
 * a folder or a glob (or `-o` a folder) is a batch (batch.mjs), traced on
 * worker threads. PNGs and JPEGs decode with no dependencies; other formats need sharp,
 * and `--optimize` svgo, installed next to inlaytrace.
 *
 * Exit codes: 0 done; 1 a file failed (or, with --strict, warned); 2 a usage
 * error. The flags and exit codes are covered by semver (docs/package.md).
 */
import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { availableParallelism } from 'node:os'
import { parseArgs } from 'node:util'
import { batch, reportEntry } from './batch.mjs'
import { isSvg } from './decode.mjs'
import { flagHelp, parserOptions, traceOptions, UsageError } from './flags.mjs'
import { isGlob } from './inputs.mjs'
import { traceBytes } from './job.mjs'
import { loadOptimizer, SVGO_MISSING } from './svgo.mjs'

const HELP = `Usage: inlaytrace <image> [-o out.svg] [options]
       inlaytrace <images, folders or globs…> [-o <folder>] [options]

Traces a PNG or a JPEG (or, with sharp installed, a WebP, GIF, TIFF or AVIF) into
an SVG. One image goes to stdout without -o. Several images, a folder or a glob
make a batch: each SVG goes into the -o folder, or beside its image.

  -o, --output <path>     the SVG file, or for a batch the folder for the SVGs
${flagHelp}
      --optimize          shrink the SVG with svgo, as the app's download does
                          (needs svgo: npm install svgo)

--no- before a flag that takes no value turns it off: --no-gradients. A flag left
out keeps the preset's setting.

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
      ...parserOptions,
      layers: { type: 'boolean' }, // removed in 0.18: read only to say what replaced it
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

if (values.layers !== undefined) usage(`--${values.layers ? '' : 'no-'}layers was removed in 0.18: use --shapes ${values.layers ? 'layers' : 'cutout'}`)
let options
try {
  options = traceOptions(values)
} catch (e) {
  if (!(e instanceof UsageError)) throw e
  usage(e.message)
}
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

/** One image, as before batches: to stdout, or to the file -o names (written over if it's there). A failure is in the report too. */
async function single(input) {
  const start = performance.now()
  const record = await traceOne(input)
  record.ms = Math.round(performance.now() - start)
  if (record.status === 'failed') console.error(`inlaytrace: ${record.error}`)
  if (values.report) {
    const count = (s) => (record.status === s ? 1 : 0)
    const totals = { files: 1, traced: count('traced'), skipped: count('skipped'), failed: count('failed'), warned: record.warnings?.length ? 1 : 0, ms: record.ms }
    try {
      await mkdir(dirname(resolve(values.report)), { recursive: true })
      await writeFile(values.report, JSON.stringify({ inlaytrace: version, jobs: 1, files: [reportEntry(record)], totals }, null, 2) + '\n')
    } catch (e) {
      fail(`can't write ${values.report}: ${e.code ?? e.message}`)
    }
  }
  if (record.status === 'failed') return 1
  return values.strict && record.warnings?.length ? 1 : 0
}

/** Trace one image and write its SVG: what happened, as a report record. */
async function traceOne(input) {
  const failed = (error) => ({ input, output: out ?? null, status: 'failed', error })
  let bytes
  try {
    bytes = await readFile(input)
  } catch (e) {
    return failed(`can't read ${input}: ${e.code ?? e.message}`)
  }
  if (isSvg(bytes)) {
    if (!values.quiet) console.error(`inlaytrace: skipped ${input}: an SVG already`)
    return { input, output: out ?? null, status: 'skipped', reason: 'an SVG already' }
  }
  let t
  try {
    t = await traceBytes(bytes, input, options, optimize)
  } catch (e) {
    return failed(e.message)
  }
  if (out) {
    try {
      await writeFile(out, t.svg)
    } catch (e) {
      return failed(`can't write ${out}: ${e.code ?? e.message}`)
    }
    if (!values.quiet) console.error(`inlaytrace: ${input} → ${out} (${t.width} × ${t.height}, ${(Buffer.byteLength(t.svg) / 1024).toFixed(1)} KB)`)
  } else process.stdout.write(t.svg)
  if (!values.quiet) for (const w of t.warnings) console.error(`inlaytrace: warning (${w.code}): ${w.message}`)
  const { svg, ...rest } = t
  return { input, output: out ?? null, status: 'traced', ...rest, bytes: Buffer.byteLength(svg) }
}
