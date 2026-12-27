/**
 * The batch command line end to end (#405), through the bin npm installs:
 * a temporary folder of PNGs in nested folders, a corrupt file and an SVG.
 * Run after `npm run build -w packages/inlay` (CI does): `node test/cli.mjs`.
 * PNGs and a JPEG only, so it needs neither sharp nor (but for --optimize) svgo.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'

const bin = new URL('../bin/inlaytrace.mjs', import.meta.url).pathname
const run = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' })

// ---- PNGs, written here -----------------------------------------------------
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (b) => {
  let c = 0xffffffff
  for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (kind, body) => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(kind, 4, 'latin1')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), body])))
  return Buffer.concat([head, body, tail])
}
/** A PNG of `w` × `h` from a function giving each pixel's [r, g, b]. */
function png(w, h, color) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const rows = []
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4)
    for (let x = 0; x < w; x++) row.set([...color(x, y), 255], 1 + x * 4)
    rows.push(row)
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}
// A seeded random, so the photo is the same every run.
let seed = 7
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)

/** A red disc on white: Logo. */
const logo = png(96, 96, (x, y) => ((x - 48) ** 2 + (y - 48) ** 2 < 30 ** 2 ? [220, 40, 40] : [255, 255, 255]))
/** Black lines on white: Line art. */
const ink = png(96, 96, (x, y) => (x % 24 < 2 || y % 32 < 2 ? [10, 10, 10] : [255, 255, 255]))
/** Smooth color in two directions with grain, as a photo: Poster. */
const photo = png(160, 120, (x, y) => {
  const n = (random() - 0.5) * 24
  return [40 + x * 1.2 + n, 60 + y * 1.4 + n, 200 - x * 0.6 + n]
})

const dir = mkdtempSync(join(tmpdir(), 'inlaytrace-cli-'))
const src = join(dir, 'in')
mkdirSync(join(src, 'nested', 'deeper'), { recursive: true })
writeFileSync(join(src, 'logo.png'), logo)
writeFileSync(join(src, 'nested', 'photo.png'), photo)
writeFileSync(join(src, 'nested', 'deeper', 'ink.png'), ink)
// A PNG cut short: its signature says PNG, its data ends early.
writeFileSync(join(src, 'nested', 'corrupt.png'), logo.subarray(0, 60))
writeFileSync(join(src, 'drawing.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')

try {
  // ---- A folder, recursive, auto presets, two jobs, a report ----------------
  const out = join(dir, 'out')
  const report = join(dir, 'report.json')
  let r = run(src, '-o', out, '--recursive', '--preset', 'auto', '--jobs', '2', '--report', report)
  assert.equal(r.status, 1, `a failed file exits 1\n${r.stderr}`)
  assert.match(r.stderr, /failed +can't decode .*corrupt\.png: /)
  assert.match(r.stderr, /skipped .*drawing\.svg: an SVG already/)
  assert.match(r.stderr, /3 traced, 1 skipped, 1 failed/)
  for (const f of ['logo.svg', 'nested/photo.svg', 'nested/deeper/ink.svg']) assert.ok(existsSync(join(out, f)), `${f} written, keeping the folders`)
  assert.ok(!existsSync(join(out, 'nested', 'corrupt.svg')), 'nothing written for the corrupt file')
  assert.ok(!existsSync(join(out, 'drawing.svg')), 'nothing written for the SVG')

  const json = JSON.parse(readFileSync(report, 'utf8'))
  assert.deepEqual(Object.keys(json), ['inlaytrace', 'jobs', 'files', 'totals'])
  assert.equal(json.jobs, 2)
  assert.deepEqual(json.totals && Object.keys(json.totals), ['files', 'traced', 'skipped', 'failed', 'warned', 'ms'])
  assert.deepEqual({ ...json.totals, ms: 0 }, { files: 5, traced: 3, skipped: 1, failed: 1, warned: json.totals.warned, ms: 0 })
  const KEYS = ['input', 'output', 'status', 'preset', 'auto', 'width', 'height', 'shapes', 'bytes', 'ms', 'warnings', 'reason']
  for (const f of json.files) assert.deepEqual(Object.keys(f), KEYS, `every entry has every key: ${f.input}`)
  const entry = (name) => json.files.find((f) => f.input.endsWith(name))
  assert.deepEqual(
    ['logo.png', 'photo.png', 'ink.png'].map((n) => [entry(n).status, entry(n).preset, entry(n).auto]),
    [
      ['traced', 'logo', true],
      ['traced', 'poster', true],
      ['traced', 'lineart', true],
    ],
    'auto picks logo, poster and line art',
  )
  assert.equal(entry('logo.png').width, 96)
  assert.ok(entry('logo.png').shapes >= 2 && entry('logo.png').bytes === statSync(join(out, 'logo.svg')).size)
  assert.equal(entry('corrupt.png').status, 'failed')
  assert.match(entry('corrupt.png').reason, /can't decode/)
  assert.deepEqual([entry('drawing.svg').status, entry('drawing.svg').output, entry('drawing.svg').reason], ['skipped', null, 'an SVG already'])
  console.log('  cli ok: a nested folder traced with auto presets on two workers, the corrupt file failed alone, the SVG skipped')

  // ---- Skipping, --overwrite, and the same SVGs on one job --------------------
  const before = readFileSync(join(out, 'nested', 'photo.svg'), 'utf8')
  writeFileSync(join(out, 'logo.svg'), 'stale')
  r = run(join(src, 'logo.png'), join(src, 'nested', 'photo.png'), '-o', out, '--preset', 'auto')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /skipped .*logo\.png: .*logo\.svg is there already/)
  assert.equal(readFileSync(join(out, 'logo.svg'), 'utf8'), 'stale', 'an SVG already there is left alone')
  r = run(join(src, 'logo.png'), join(src, 'nested', 'photo.png'), '-o', out, '--preset', 'auto', '--overwrite', '--jobs', '1')
  assert.equal(r.status, 0, r.stderr)
  assert.match(readFileSync(join(out, 'logo.svg'), 'utf8'), /^<svg /, '--overwrite traces it again')
  assert.equal(readFileSync(join(out, 'photo.svg'), 'utf8'), before, 'one job and two give the same SVG')
  console.log('  cli ok: existing SVGs skipped, --overwrite traces again, --jobs 1 matches --jobs 2')

  // ---- Globs, files beside their images, --quiet ------------------------------
  const beside = join(dir, 'beside')
  mkdirSync(beside)
  writeFileSync(join(beside, 'a.png'), logo)
  writeFileSync(join(beside, 'b.png'), ink)
  r = run(join(beside, '*.png'), '--quiet')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, '', '--quiet prints nothing when all is well')
  assert.ok(existsSync(join(beside, 'a.svg')) && existsSync(join(beside, 'b.svg')), 'a glob without -o writes each SVG beside its image')
  console.log('  cli ok: a glob, SVGs beside their images, --quiet')

  // ---- Warnings and --strict ---------------------------------------------------
  // The photo traced as Logo: flagged, which --strict makes a failure.
  const flat = join(dir, 'flat')
  r = run(join(src, 'nested', 'photo.png'), join(src, 'logo.png'), '-o', flat, '--preset', 'logo', '--report', join(dir, 'flat.json'))
  assert.equal(r.status, 0, `warnings alone exit 0\n${r.stderr}`)
  assert.match(r.stderr, /warning \(photo-flat-preset\)/)
  const flagged = JSON.parse(readFileSync(join(dir, 'flat.json'), 'utf8'))
  assert.deepEqual(
    flagged.files.map((f) => f.warnings.map((w) => w.code)),
    [['photo-flat-preset'], []],
  )
  assert.equal(flagged.totals.warned, 1)
  r = run(join(src, 'nested', 'photo.png'), join(src, 'logo.png'), '-o', flat, '--preset', 'logo', '--overwrite', '--strict')
  assert.equal(r.status, 1, '--strict exits 1 on a warning')
  r = run(join(src, 'logo.png'), '-o', join(dir, 'strict.svg'), '--strict')
  assert.equal(r.status, 0, '--strict passes a trace with nothing to flag')
  r = run(join(src, 'nested', 'photo.png'), '--strict', '--preset', 'logo')
  assert.equal(r.status, 1, '--strict holds for one image to stdout too')
  assert.match(r.stdout, /^<svg /)
  console.log('  cli ok: a photo traced as Logo is flagged, and --strict exits 1 on it')

  // ---- --optimize (svgo is in this repo; npm users install it) ------------------
  r = run(join(src, 'logo.png'), '--optimize')
  assert.equal(r.status, 0, r.stderr)
  const plain = run(join(src, 'logo.png')).stdout
  assert.match(r.stdout, /^<svg /)
  assert.ok(r.stdout.length < plain.length, `--optimize shrinks the SVG (${plain.length} to ${r.stdout.length} bytes)`)
  console.log('  cli ok: --optimize')

  // ---- A JPEG, turned by its EXIF orientation, where nothing else is installed ----------
  // The package's own files alone in a folder of their own: no sharp to fall back on.
  const alone = join(dir, 'node_modules', 'inlaytrace')
  for (const part of ['bin', 'dist', 'package.json']) cpSync(new URL(`../${part}`, import.meta.url), join(alone, part), { recursive: true })
  const jpeg = (name) => new URL(`../src/fixtures/jpeg/${name}.jpg`, import.meta.url).pathname
  const bare = (...args) => spawnSync(process.execPath, [join(alone, 'bin', 'inlaytrace.mjs'), ...args], { encoding: 'utf8', cwd: dir })
  r = bare(jpeg('422-turned'), '-o', join(dir, 'turned.svg'))
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /\(37 × 29, /, 'upright')
  r = bare(jpeg('cmyk'))
  assert.equal(r.status, 1)
  assert.match(r.stderr, /CMYK.*npm install sharp/, 'a rare kind of JPEG says what to install')
  console.log('  cli ok: a JPEG traced with nothing else installed')

  // ---- A flag for every option ------------------------------------------------------
  const { FLAGS, traceOptions } = await import('../bin/flags.mjs')
  const type = readFileSync(new URL('../src/presets.ts', import.meta.url), 'utf8').match(/export type TraceOptions = \{\n(.*?)\n\}/s)[1]
  const names = [...type.matchAll(/^  (\w+)\?:/gm)].map((m) => m[1])
  assert.ok(names.length > 20, 'TraceOptions was read')
  assert.deepEqual(FLAGS.map((f) => f.option).sort(), names.sort(), 'every trace option has a flag (bin/flags.mjs), and every flag an option')
  const help = run('--help').stdout
  const guide = readFileSync(new URL('../../../docs/package/command-line.md', import.meta.url), 'utf8')
  for (const { flag } of FLAGS) {
    assert.ok(help.includes(`--${flag} `), `--help lists --${flag}`)
    assert.ok(guide.includes(`\`--${flag}`), `docs/package/command-line.md lists --${flag}`)
  }
  assert.deepEqual(traceOptions({ merge: '#E9A13B=#d9542b, #000000=#111111', threshold: 'adaptive', gradients: false, scale: '2' }), {
    merge: { '#e9a13b': '#d9542b', '#000000': '#111111' },
    scale: 2,
    gradients: false,
    threshold: null,
  })
  r = run(join(src, 'logo.png'), '--merge', '#dc2828=#ffffff')
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stdout, /#dc2828/, '--merge folds the disc into the page')
  console.log('  cli ok: a flag for every trace option')

  // ---- Usage errors exit 2 --------------------------------------------------------
  for (const args of [[], ['--nope', join(src, 'logo.png')], [join(src, 'logo.png'), '--jobs', '0'], [join(src, 'logo.png'), '--preset', 'nope'], [join(src, 'logo.png'), join(src, 'nested', 'photo.png'), '-o', join(dir, 'one.svg')], [join(src, 'logo.png'), '--colors', 'many'], [join(src, 'logo.png'), '--merge', '#123456'], [join(src, 'logo.png'), '--merge', '#111111=#222222,#111111=#333333']]) {
    r = run(...args)
    assert.equal(r.status, 2, `usage error exits 2: ${args.join(' ') || '(no arguments)'}\n${r.stderr}`)
  }
  r = run(join(dir, 'missing.png'))
  assert.equal(r.status, 1, 'a file that is not there is a failed file, not a usage error')
  // One image that fails still gets its report, in a folder made for it (audit).
  const lone = join(dir, 'reports', 'new', 'lone.json')
  r = run(join(dir, 'missing.png'), '--report', lone)
  assert.equal(r.status, 1, r.stderr)
  const loneJson = JSON.parse(readFileSync(lone, 'utf8'))
  assert.equal(loneJson.files[0].status, 'failed')
  assert.match(loneJson.files[0].reason, /can't read/)
  assert.deepEqual([loneJson.totals.failed, loneJson.totals.traced], [1, 0])
  // An option that can't mean anything fails rather than tracing an empty drawing.
  r = run(join(src, 'logo.png'), '--colors', '0')
  assert.equal(r.status, 1, 'colors 0 fails')
  assert.match(r.stderr, /`colors` must be a whole number from 1/)
  console.log('  cli ok: usage errors exit 2')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
