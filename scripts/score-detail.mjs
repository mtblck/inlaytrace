#!/usr/bin/env node
/**
 * How much fine detail Inlay keeps: `npm run score:detail`.
 *
 * `npm run score` and `score:bench` barely move when a face loses its eyes (thin
 * structures are under 2% of a drawing's pixels), so this measures detail directly,
 * in four parts.
 *
 *  1. Thin match, on PerfectVector's benchmark (the one `score:bench` counts): its
 *     own pixel match (every channel within 32 of the clean artwork), counted over
 *     the pixels of structures 4 px wide or less, and 2 px or less, in the clean
 *     artwork, beside the match over every pixel. Inlay is traced as in
 *     `score:bench` (the look each kind of art gets), beside PerfectVector's SVG.
 *  2. The feature card: a generated 800 × 800 image of 224 fine features (hairlines
 *     0.5 to 3 px wide at angles, dots, gaps, a leaf's veins, faces 10 to 48 px
 *     wide, text 5 to 16 px), as PNG and as JPEG q72 and q45. Each feature is kept
 *     or lost (scripts/lib/detail-card.mjs says how), per group of features, and
 *     for each one lost, the stage of the trace where it was first lost.
 *  3. Faces (`--part faces`): five generated sheets, one per skin (light to deep), of
 *     faces 10 to 38 px wide on paper, navy, green and a mid-tone near the skin, outlined
 *     or with hair, eyes 1 to 3 px (some touching the outline or the fringe), brows and
 *     mouths: 920 features, as PNG and JPEG q72 and q45, judged as on the card, and each
 *     one kept also judged for its color: right when within 0.1 (OKLab) of its ink, wrong
 *     when it came out in a third color (scripts/lib/faces.mjs says how). By default traced
 *     by Logo, Illustration and Outline art.
 *  4. Marks (`--part marks`): the eyes, brows, noses and mouths of the small faces in the
 *     app's own samples (the pumpkin poster's hay-wagon riders, tractor driver, cider-stand
 *     man and family; the night window's reader and bear), placed by hand in
 *     scripts/fixtures/face-marks.json, each kept or lost and right or wrong in color, at
 *     1× and 2× (Fine detail), by Logo, Illustration and Outline art. Needs Chromium, which
 *     decodes the WebP and enlarges it as the app does (CHROME_PATH).
 *
 * Deterministic: the same numbers on every run (only the times vary). Everything
 * is generated, from the benchmark's cache or from the app's sample images; no image is committed.
 *
 *   npm run score:detail                                    bench, card and faces, every preset and input
 *   npm run score:detail -- --part bench                    just the benchmark's thin match
 *   npm run score:detail -- --part faces --preset logo      the face sheets, one preset
 *   npm run score:detail -- --part marks                    the samples' face marks at 1× and 2× (Chromium: CHROME_PATH)
 *   npm run score:detail -- --part marks --scale 1          the marks at one scale only
 *   npm run score:detail -- --set deblur=true,keepOutlines=true   trace options over the preset's, for faces and marks
 *   npm run score:detail -- --part card --preset logo --input q45
 *   npm run score:detail -- --preset outline --look outline   the card in Outline art (not in the default three), and every
 *                                                           benchmark image in one look instead of its own
 *   npm run score:detail -- --only still-life,fox-mascot    some benchmark images
 *   npm run score:detail -- --scale 2                       trace at 2×, as the app's Fine detail does for a larger image (needs Chromium: CHROME_PATH)
 *   npm run score:detail -- --small 128                     shrink each image to 128 px first, then enlarge it as the app does
 *                                                           any image under 512 px: to 1024 px (8× at most), blurred (needs Chromium)
 *   npm run score:detail -- --json out.json                 the numbers, for comparing runs
 *   npm run score:detail -- --save-card /tmp/card           write the card as card.svg, card.png, card-q72.jpg, card-q45.jpg,
 *                                                           and the face sheets as faces-<skin>.svg and .png
 *
 * Run it for any tracer, fitter or preset change, beside `npm run score`. What it
 * can't see: gradients, and detail the card and the sheets don't draw. See
 * docs/how-it-works/measuring-quality.md, "score:detail".
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { encode as encodePng } from 'fast-png'
import jpeg from 'jpeg-js'
import { cleanOf, fetchFile, loadBenchmark, LOOKS, matchMask, renderOnWhite, root } from './lib/bench-files.mjs'
import { addTruth, buildCard, K, isKept, labelColor, pixelColor, renderCard, renderedColor, scoreFeature, SIZE } from './lib/detail-card.mjs'
import { buildFaceSheets, cropColor, featureColor, hexOf, isRightColor, loadMarks, markTruths } from './lib/faces.mjs'
import { svgStats } from './lib/svg-stats.mjs'
import { share, thinMask } from './lib/thin.mjs'
import { startTracer } from './lib/tracer.mjs'

const args = process.argv.slice(2)
const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const list = (name, all, byDefault = all) => {
  const picked = value(name)?.split(',').filter(Boolean)
  if (!picked) return byDefault
  const unknown = picked.filter((p) => !all.includes(p))
  if (unknown.length) throw new Error(`--${name}: unknown ${unknown.join(', ')}. Use: ${all.join(', ')}.`)
  return picked
}
const jsonFile = value('json')
const parts = list('part', ['bench', 'card', 'faces', 'marks'], ['bench', 'card', 'faces'])
const inputs = list('input', ['png', 'q72', 'q45'])
const PRESETS = ['logo', 'illustration', 'outline', 'poster']
const cardPresets = list('preset', PRESETS, ['logo', 'illustration', 'poster'])
/** Faces and marks: the presets for flat art with faces in it. */
const facePresets = list('preset', PRESETS, ['logo', 'illustration', 'outline'])
/** One look for every benchmark image, in place of the look each kind of art gets (LOOKS). */
const benchLook = list('look', ['logo', 'illustration', 'outline', 'lineart'], [])[0]
const only = value('only')?.split(',')
/** Trace options over the preset's, for the faces and the marks (`--set deblur=true,keepOutlines=true`). */
const extra = Object.fromEntries(
  (value('set')?.split(',').filter(Boolean) ?? []).map((kv) => {
    const [k, v] = kv.split('=')
    return [k, v === 'true' ? true : v === 'false' ? false : v !== undefined && !Number.isNaN(Number(v)) ? Number(v) : v]
  }),
)
const scale = Number(value('scale') ?? 1)
if (!(scale >= 1)) throw new Error('--scale is 1 or more (Fine detail traces at 2).')
const small = Number(value('small') ?? 0)
if (small && !(small >= 16 && small < 512)) throw new Error('--small is a long side from 16 to 511 px (the app enlarges images under 512 px).')
if (small && scale > 1) throw new Error('--small and --scale are two ways of enlarging: give one.')
/** The app's enlargement of an image under 512 px (`traceScale`): to 1024 px, 8× at most. */
const smallScale = small ? Math.min(8, 1024 / small) : 1
const saveCard = value('save-card')
/** JPEG qualities of the card's lossy inputs. */
const QUALITY = { q72: 72, q45: 45 }

/** The marks are traced at 1× and 2× unless `--scale` names one. */
const markScales = value('scale') ? [scale] : [1, 2]
if (parts.includes('marks') && small) throw new Error('--small and the marks: the samples are large images; leave out --small.')

/** Runs this script for one part in a child process and takes its numbers and trace times. */
async function measureApart(part) {
  const dir = mkdtempSync(join(tmpdir(), 'score-detail-'))
  const file = join(dir, `${part}.json`)
  const rest = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--part' || args[i] === '--json') i++
    else rest.push(args[i])
  }
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...rest, '--part', part, '--json', file], {
    env: { ...process.env, SCORE_DETAIL_PART: part },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const code = await new Promise((resolve, reject) => child.on('error', reject).on('exit', resolve))
  if (code !== 0) throw new Error(`score:detail --part ${part} failed (exit ${code}).`)
  const { timing: t, ...numbers } = JSON.parse(readFileSync(file, 'utf8'))
  rmSync(dir, { recursive: true, force: true })
  out[part] = numbers[part]
  timing[part] = t[part]
}

const started = performance.now()
const timing = {}
const out = { scale, small, set: extra, bench: null, card: null, faces: null, marks: null }
/**
 * The parts this process measures. Given more than one, each runs in a process of its own, side by side (a part
 * traces on one core), and this one merges their numbers into the tables: the same numbers, in about the time of
 * the longest part.
 */
const run = parts.length > 1 && !process.env.SCORE_DETAIL_PART ? [] : parts
if (!run.length) await Promise.all(parts.map(measureApart))
const tracer = run.length ? await startTracer() : null
const { enlarge, closeBrowser } = scale > 1 || small || run.includes('marks') ? await import('./lib/enlarge.mjs') : {}
/** How the run enlarged its images, for the tables. */
const at = small ? ` from ${small} px, enlarged ${+smallScale.toFixed(2)}×` : scale > 1 ? ` at ${scale}×` : ''

/**
 * Pixels as `trace` takes them: as decoded at 1×, drawn at `scale` times the size in Chromium, or (`--small`) shrunk
 * to `small` px, saved again as PNG or as a JPEG of `quality`, and enlarged as the app enlarges a small image.
 */
async function pixelsFor(rgba, bytes, mime, quality) {
  if (small) {
    const shrunk = await enlarge(bytes, mime, 1, { long: small })
    const again = quality ? jpeg.encode({ data: shrunk.data, width: shrunk.width, height: shrunk.height }, quality).data : Buffer.from(encodePng({ data: shrunk.data, width: shrunk.width, height: shrunk.height, channels: 4 }))
    return enlarge(again, quality ? 'image/jpeg' : 'image/png', smallScale, { blur: smallScale / 2 })
  }
  return scale === 1 ? rgba : enlarge(bytes, mime, scale)
}
const traceScale = small ? smallScale : scale
const traceOptions = (preset, more = {}) => ({ preset, ...(traceScale > 1 ? { scale: traceScale } : {}), ...more })

/** A sheet's inputs: as drawn (PNG), and as JPEG q72 and q45 (the encoder is plain JavaScript, so the bytes are the same everywhere). */
function inputsOf(base, width, height) {
  const sources = { png: { bytes: Buffer.from(encodePng({ data: base.data, width, height, channels: 4 })), mime: 'image/png', rgba: base } }
  for (const name of ['q72', 'q45']) {
    const bytes = jpeg.encode({ data: base.data, width, height }, QUALITY[name]).data
    sources[name] = { bytes, mime: 'image/jpeg', rgba: jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true }) }
  }
  return sources
}

/** The order a feature goes through the trace: where it can be lost. */
const ORDER = ['input', 'smoothed', 'label', 'settle', 'despur', 'specks', 'slivers', 'cleaned', 'fit']

/**
 * Trace a sheet (the card, or a face sheet: `feats` with their truth, `width` wide, `cleanAt` its clean colors at K×)
 * from one of its inputs with one preset, and judge every feature: kept or lost, the stage where it was first lost,
 * and its color in the trace when kept.
 */
async function traceSheet({ feats, width, cleanAt }, sources, input, preset, more) {
  const src = sources[input]
  // Small: shrunk from the clean sheet and saved again (as JPEG for q72 and q45), not shrunk from a JPEG.
  const px = small ? await pixelsFor(sources.png.rgba, sources.png.bytes, sources.png.mime, QUALITY[input]) : await pixelsFor(src.rgba, src.bytes, src.mime)
  /** How many times the sheet's size the traced pixels are. */
  const sheetScale = px.width / width
  const stages = []
  /** Score every feature at this stage of the trace. */
  const record = (stage, colorAt) => stages.push({ stage, kept: feats.map((f) => isKept(f, scoreFeature(f, colorAt, cleanAt))) })
  record('input', pixelColor(px.data, px.width, sheetScale))
  tracer.onStage((stage, data, colors) => record(stage, colors ? labelColor(data, colors, px.width, sheetScale) : pixelColor(data, px.width, sheetScale)))
  const t = performance.now()
  let result
  try {
    result = tracer.trace({ data: px.data, width: px.width, height: px.height }, traceOptions(preset, more))
  } finally {
    tracer.onStage(null)
  }
  const traced = tracer.toSvg(result)
  const ms = Math.round(performance.now() - t)
  const colorAt = renderedColor(renderOnWhite(traced, width * K))
  const scores = feats.map((f) => scoreFeature(f, colorAt, cleanAt))
  stages.push({ stage: 'fit', kept: scores.map((s, i) => isKept(feats[i], s)) })
  stages.sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage))
  // Lost at the stage after the last one where it was kept; never kept at all is lost in the input.
  const lostAt = feats.map((f, i) => {
    const last = stages.findLastIndex((s) => s.kept[i])
    return last === stages.length - 1 ? null : stages[last + 1].stage
  })
  const colors = feats.map((f, i) => (lostAt[i] ? null : featureColor(f, colorAt)))
  return { lostAt, scores, colors, paths: result.paths.length, stats: svgStats(traced), ms }
}

// ---- 1. Thin match on the benchmark ----

if (run.includes('bench')) {
  const { samples, originals } = await loadBenchmark(only)
  const rows = []
  timing.bench = {}
  for (const sample of samples) {
    const clean = cleanOf(originals, sample)
    const masks = { thin4: thinMask(clean, 2), thin2: thinMask(clean, 1) }
    const count = (svg) => {
      // Shrunk (`--small`), its sides rounded apart: stretched back to the artwork's shape.
      const fitted = small ? svg.replace(/ width="[^"]*" height="[^"]*"/, ` width="${clean.width}" height="${clean.height}" preserveAspectRatio="none"`) : svg
      const ok = matchMask(renderOnWhite(fitted, clean.width), clean)
      const { anchors, bytes } = svgStats(svg)
      let all = 0
      for (let p = 0; p < ok.length; p++) all += ok[p]
      return { all: (100 * all) / ok.length, thin4: share(ok, masks.thin4).percent, thin2: share(ok, masks.thin2).percent, nodes: anchors, kb: bytes / 1024 }
    }
    const theirs = count((await fetchFile(`${sample.id}/perfectvector.svg`, sample.results.perfectvector?.sha256)).toString('utf8'))
    const inputBytes = await fetchFile(`${sample.id}/input.jpg`, sample.inputSha256)
    const decoded = jpeg.decode(inputBytes, { useTArray: true, formatAsRGBA: true })
    const px = await pixelsFor(decoded, inputBytes, 'image/jpeg', 85)
    const look = benchLook ?? LOOKS[sample.id] ?? 'logo'
    const t = performance.now()
    const svg = tracer.toSvg(tracer.trace({ data: px.data, width: px.width, height: px.height }, traceOptions(look)))
    timing.bench[sample.id] = Math.round(performance.now() - t)
    const size = clean.width * clean.height
    rows.push({ id: sample.id, look, thin4Pixels: +((100 * masks.thin4.reduce((a, b) => a + b, 0)) / size).toFixed(2), thin2Pixels: +((100 * masks.thin2.reduce((a, b) => a + b, 0)) / size).toFixed(2), inlay: count(svg), perfectvector: theirs })
  }
  const mean = (pick, key) => rows.reduce((s, r) => s + pick(r)[key], 0) / rows.length
  const mean_ = (pick) => ({ all: mean(pick, 'all'), thin4: mean(pick, 'thin4'), thin2: mean(pick, 'thin2'), nodes: mean(pick, 'nodes'), kb: mean(pick, 'kb') })
  out.bench = { images: rows, mean: { inlay: mean_((r) => r.inlay), perfectvector: mean_((r) => r.perfectvector) } }
}

// ---- 2. The feature card ----

if (run.includes('card')) {
  const { svg, feats } = buildCard()
  addTruth(feats)
  const base = renderCard(svg)
  const big = renderCard(svg, K)
  const sheet = { feats, width: SIZE, cleanAt: pixelColor(big.data, big.width, K) }
  const sources = inputsOf(base, SIZE, SIZE)
  if (saveCard) {
    mkdirSync(saveCard, { recursive: true })
    writeFileSync(join(saveCard, 'card.svg'), svg)
    writeFileSync(join(saveCard, 'card.png'), sources.png.bytes)
    for (const name of ['q72', 'q45']) writeFileSync(join(saveCard, `card-${name}.jpg`), sources[name].bytes)
  }
  const groups = [...new Set(feats.map((f) => f.group))]
  const runs = []
  timing.card = {}
  for (const preset of cardPresets) {
    for (const input of inputs) {
      const { lostAt, scores, paths, stats, ms } = await traceSheet(sheet, sources, input, preset)
      timing.card[`${preset}/${input}`] = ms
      runs.push({
        preset,
        input,
        keptTotal: lostAt.filter((l) => !l).length,
        byGroup: Object.fromEntries(groups.map((g) => [g, feats.filter((f, i) => f.group === g && !lostAt[i]).length])),
        lostAt: Object.fromEntries(ORDER.map((s) => [s, lostAt.filter((l) => l === s).length]).filter(([, c]) => c)),
        paths,
        nodes: stats.anchors,
        kb: +(stats.bytes / 1024).toFixed(1),
        features: feats.map((f, i) => ({ id: f.id, group: f.group, kept: !lostAt[i], lostAt: lostAt[i], recall: +scores[i].recall.toFixed(3), spill: +scores[i].spill.toFixed(3), ...(f.kind === 'line' ? { cover: +scores[i].cover.toFixed(3), pieces: scores[i].pieces } : {}) })),
      })
    }
  }
  out.card = { features: feats.length, groups: Object.fromEntries(groups.map((g) => [g, feats.filter((f) => f.group === g).length])), runs }
}

// ---- 3. Faces: generated sheets, kept and in the right color ----

/** What the faces' tables group by: each feature's tags. */
const FACE_DIMS = ['kind', 'size', 'skin', 'bg', 'variant']
/** Kept and right of a list of judged features. */
const tally = (list) => ({ n: list.length, kept: list.filter((f) => f.kept).length, right: list.filter((f) => f.right).length })

if (run.includes('faces')) {
  const sheets = buildFaceSheets().map((sh) => {
    addTruth(sh.feats, sh)
    const big = renderCard(sh.svg, K, sh.width)
    const base = renderCard(sh.svg, 1, sh.width)
    const sources = inputsOf(base, sh.width, sh.height)
    if (saveCard) {
      mkdirSync(saveCard, { recursive: true })
      writeFileSync(join(saveCard, `faces-${sh.id}.svg`), sh.svg)
      writeFileSync(join(saveCard, `faces-${sh.id}.png`), sources.png.bytes)
    }
    return { ...sh, cleanAt: pixelColor(big.data, big.width, K), sources }
  })
  const feats = sheets.flatMap((sh) => sh.feats)
  const groups = Object.fromEntries(FACE_DIMS.map((d) => [d, [...new Set(feats.map((f) => f.tags[d]))]]))
  const runs = []
  timing.faces = {}
  for (const preset of facePresets) {
    for (const input of inputs) {
      const features = []
      let paths = 0
      let ms = 0
      for (const sh of sheets) {
        const r = await traceSheet(sh, sh.sources, input, preset, extra)
        paths += r.paths
        ms += r.ms
        sh.feats.forEach((f, i) => {
          const color = r.colors[i]
          features.push({ id: f.id, ...f.tags, kept: !r.lostAt[i], lostAt: r.lostAt[i], right: !r.lostAt[i] && isRightColor(f, color), color: color && hexOf(color), recall: +r.scores[i].recall.toFixed(3), spill: +r.scores[i].spill.toFixed(3), ...(f.kind === 'line' ? { cover: +r.scores[i].cover.toFixed(3), pieces: r.scores[i].pieces } : {}) })
        })
      }
      timing.faces[`${preset}/${input}`] = ms
      const wrong = {}
      for (const f of features.filter((f) => f.kept && !f.right)) wrong[`${f.color} (${f.skin} skin, ${f.bg})`] = (wrong[`${f.color} (${f.skin} skin, ${f.bg})`] ?? 0) + 1
      runs.push({
        preset,
        input,
        ...tally(features),
        by: Object.fromEntries(FACE_DIMS.map((d) => [d, Object.fromEntries(groups[d].map((g) => [g, tally(features.filter((f) => f[d] === g))]))])),
        lostAt: Object.fromEntries(ORDER.map((s) => [s, features.filter((f) => f.lostAt === s).length]).filter(([, c]) => c)),
        // The colors kept features came out in instead of their ink, commonest first: where a third color comes from.
        wrongColors: Object.entries(wrong).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
        paths,
        features,
      })
    }
  }
  out.faces = { features: feats.length, groups, runs }
}

// ---- 4. Marks: the small faces of the app's own samples ----

if (run.includes('marks')) {
  const { images } = loadMarks()
  out.marks = { images: [], runs: [] }
  timing.marks = {}
  for (const image of images) {
    const bytes = readFileSync(join(root, image.file))
    // Decoded by Chromium, as the app decodes it (drawn at its own size).
    const rgba = await enlarge(bytes, 'image/webp', 1)
    const feats = markTruths(image, rgba)
    const cleanAt = pixelColor(rgba.data, rgba.width, 1)
    // Only the faces' part of the trace is drawn, at K×: the marks' boxes and 8 px round them.
    const crop = [
      Math.max(0, Math.min(...feats.map((f) => f.box[0])) - 8),
      Math.max(0, Math.min(...feats.map((f) => f.box[1])) - 8),
      Math.min(rgba.width, Math.max(...feats.map((f) => f.box[2])) + 8),
      Math.min(rgba.height, Math.max(...feats.map((f) => f.box[3])) + 8),
    ]
    out.marks.images.push({ id: image.id, width: rgba.width, height: rgba.height, marks: feats.map((f) => ({ id: f.id, box: f.box, ink: f.fg, skin: f.bg, pixels: f.truth.area / K / K })) })
    for (const s of markScales) {
      const px = s === 1 ? rgba : await enlarge(bytes, 'image/webp', s)
      for (const preset of facePresets) {
        const t = performance.now()
        const result = tracer.trace({ data: px.data, width: px.width, height: px.height }, { preset, ...(s > 1 ? { scale: s } : {}), ...extra })
        timing.marks[`${image.id}/${preset}/${s}x`] = Math.round(performance.now() - t)
        const colorAt = cropColor(tracer.toSvg(result), rgba.width, crop)
        const marks = feats.map((f) => {
          const score = scoreFeature(f, colorAt, cleanAt)
          const kept = isKept(f, score)
          const color = kept ? featureColor(f, colorAt) : null
          return { id: f.id, kept, right: kept && isRightColor(f, color), color: color && hexOf(color), recall: +score.recall.toFixed(3), spill: +score.spill.toFixed(3) }
        })
        out.marks.runs.push({ image: image.id, scale: s, preset, ...tally(marks), paths: result.paths.length, marks })
      }
    }
  }
}
timing.seconds = Math.round((performance.now() - started) / 100) / 10
await closeBrowser?.()
await tracer?.vite.close()

// ---- The tables ----

const lines = []
const pad = (s, n) => String(s).padEnd(n)
const num = (s, n) => String(s).padStart(n)
if (out.bench) {
  const f1 = (v) => v.toFixed(1)
  const cells = (r) => `${num(r.all.toFixed(2), 7)}${num(f1(r.thin4), 7)}${num(f1(r.thin2), 7)}${num(Math.round(r.nodes), 7)}${num(f1(r.kb), 7)}`
  const head = `${num('all%', 7)}${num('≤4px%', 7)}${num('≤2px%', 7)}${num('nodes', 7)}${num('KB', 7)}`
  lines.push(`Thin match on PerfectVector's benchmark${at ? `, Inlay${at}` : ''}: the share of pixels within 32 levels of the clean artwork,`, 'over all pixels, and over those of structures 4 px wide or less, and 2 px or less.', '')
  lines.push(`${pad('', 30)}${pad('Inlay', 35)}PerfectVector`, `${pad('image', 18)}${pad('look', 12)}${head}  ${head}`)
  for (const r of out.bench.images) lines.push(`${pad(r.id, 18)}${pad(r.look, 12)}${cells(r.inlay)}  ${cells(r.perfectvector)}`)
  lines.push(`${pad(`Mean of ${out.bench.images.length}`, 30)}${cells(out.bench.mean.inlay)}  ${cells(out.bench.mean.perfectvector)}`)
  lines.push('', `Thin pixels, share of the image: ${out.bench.images.map((r) => `${r.id} ${r.thin4Pixels}% / ${r.thin2Pixels}%`).join(', ')}.`, '')
}
if (out.card) {
  const runs = out.card.runs
  const col = 9
  for (const preset of cardPresets) {
    const mine = runs.filter((r) => r.preset === preset)
    lines.push(`Feature card, ${preset}${at}: features kept of ${out.card.features}`, pad('', 24) + mine.map((r) => num(r.input, col)).join(''))
    for (const [g, count] of Object.entries(out.card.groups)) lines.push(pad(`${g} (${count})`, 24) + mine.map((r) => num(`${r.byGroup[g]}/${count}`, col)).join(''))
    lines.push(pad('KEPT', 24) + mine.map((r) => num(r.keptTotal, col)).join(''))
    lines.push(pad('paths', 24) + mine.map((r) => num(r.paths, col)).join(''), pad('KB', 24) + mine.map((r) => num(r.kb, col)).join(''), pad('lost first at:', 24))
    for (const stage of ['input', 'smoothed', 'label', 'settle', 'despur', 'specks', 'slivers', 'cleaned', 'fit']) {
      if (mine.some((r) => r.lostAt[stage])) lines.push(pad(`  ${stage}`, 24) + mine.map((r) => num(r.lostAt[stage] ?? '.', col)).join(''))
    }
    lines.push('')
  }
}
const setNote = Object.keys(extra).length ? `, with ${Object.entries(extra).map(([k, v]) => `${k}=${v}`).join(', ')}` : ''
if (out.faces) {
  const col = 13
  /** Kept and right of n, as "kept / right". */
  const cell = (c) => `${c.kept}/${c.right}`
  lines.push(`Face sheets${at}${setNote}: ${out.faces.features} features, kept / of those in the right color (within 0.1 of the ink in OKLab).`, '')
  for (const preset of facePresets) {
    const mine = out.faces.runs.filter((r) => r.preset === preset)
    lines.push(`${pad(preset, 26)}${mine.map((r) => num(r.input, col)).join('')}`)
    for (const d of FACE_DIMS) {
      for (const g of out.faces.groups[d]) lines.push(pad(`  ${g} (${mine[0].by[d][g].n})`, 26) + mine.map((r) => num(cell(r.by[d][g]), col)).join(''))
    }
    lines.push(pad(`ALL (${out.faces.features})`, 26) + mine.map((r) => num(cell(r), col)).join(''))
    lines.push(pad('paths', 26) + mine.map((r) => num(r.paths, col)).join(''), pad('lost first at:', 26))
    for (const stage of ORDER) if (mine.some((r) => r.lostAt[stage])) lines.push(pad(`  ${stage}`, 26) + mine.map((r) => num(r.lostAt[stage] ?? '.', col)).join(''))
    for (const r of mine) {
      if (r.wrongColors.length) lines.push(`  wrong colors, ${r.input}: ${r.wrongColors.slice(0, 6).map(([c, k]) => `${k}× ${c}`).join(', ')}${r.wrongColors.length > 6 ? ', …' : ''}`)
    }
    lines.push('')
  }
}
if (out.marks) {
  const runs = out.marks.runs
  const col = 9
  for (const image of out.marks.images) {
    const mine = runs.filter((r) => r.image === image.id)
    lines.push(`Marks on ${image.id}${setNote}: ${image.marks.length} eyes, brows, noses and mouths, kept / in the right color.`)
    lines.push(pad('', 28) + mine.map((r) => num(`${r.preset.slice(0, 5)} ${r.scale}×`, col)).join(''))
    for (const [i, m] of image.marks.entries()) {
      lines.push(pad(`  ${m.id}`, 28) + mine.map((r) => num(r.marks[i].kept ? (r.marks[i].right ? 'kept' : r.marks[i].color) : '.', col)).join(''))
    }
    lines.push(pad('KEPT / RIGHT', 28) + mine.map((r) => num(`${r.kept}/${r.right}`, col)).join(''), pad('paths', 28) + mine.map((r) => num(r.paths, col)).join(''))
    lines.push('  (kept: kept in the right color; a color: kept in that color instead; .: lost)', '')
  }
}
// The only part that differs from run to run.
const times = { ...timing.bench, ...timing.card, ...Object.fromEntries(Object.entries(timing.faces ?? {}).map(([k, v]) => [`faces ${k}`, v])), ...timing.marks }
lines.push(`Took ${timing.seconds} s. Trace times (ms): ${Object.entries(times).map(([k, v]) => `${k} ${v}`).join(', ')}.`)

if (jsonFile) {
  writeFileSync(jsonFile, JSON.stringify({ ...out, timing }, null, 2))
  lines.push(`Wrote ${jsonFile}.`)
}
console.log(lines.join('\n'))
