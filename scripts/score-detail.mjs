#!/usr/bin/env node
/**
 * How much fine detail Inlay keeps: `npm run score:detail`.
 *
 * `npm run score` and `score:bench` barely move when a face loses its eyes (thin
 * structures are under 2% of a drawing's pixels), so this measures detail directly,
 * two ways.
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
 *
 * Deterministic: the same numbers on every run (only the times vary). Everything
 * is generated or from the benchmark's cache; nothing is committed.
 *
 *   npm run score:detail                                    both parts, every preset and input
 *   npm run score:detail -- --part bench                    just the benchmark's thin match
 *   npm run score:detail -- --part card --preset logo --input q45
 *   npm run score:detail -- --only still-life,fox-mascot    some benchmark images
 *   npm run score:detail -- --scale 2                       trace at 2×, as the app's Fine detail does for a larger image (needs Chromium: CHROME_PATH)
 *   npm run score:detail -- --small 128                     shrink each image to 128 px first, then enlarge it as the app does
 *                                                           any image under 512 px: to 1024 px (8× at most), blurred (needs Chromium)
 *   npm run score:detail -- --json out.json                 the numbers, for comparing runs
 *   npm run score:detail -- --save-card /tmp/card           write the card as card.svg, card.png, card-q72.jpg, card-q45.jpg
 *
 * Run it for any tracer, fitter or preset change, beside `npm run score`. What it
 * can't see: gradients, and detail the card doesn't draw. See
 * docs/how-it-works/measuring-quality.md, "score:detail".
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encode as encodePng } from 'fast-png'
import jpeg from 'jpeg-js'
import { cleanOf, fetchFile, loadBenchmark, LOOKS, matchMask, renderOnWhite } from './lib/bench-files.mjs'
import { addTruth, buildCard, K, isKept, labelColor, pixelColor, renderCard, renderedColor, scoreFeature, SIZE } from './lib/detail-card.mjs'
import { svgStats } from './lib/svg-stats.mjs'
import { share, thinMask } from './lib/thin.mjs'
import { startTracer } from './lib/tracer.mjs'

const args = process.argv.slice(2)
const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const list = (name, all) => {
  const picked = value(name)?.split(',').filter(Boolean)
  if (!picked) return all
  const unknown = picked.filter((p) => !all.includes(p))
  if (unknown.length) throw new Error(`--${name}: unknown ${unknown.join(', ')}. Use: ${all.join(', ')}.`)
  return picked
}
const jsonFile = value('json')
const parts = list('part', ['bench', 'card'])
const inputs = list('input', ['png', 'q72', 'q45'])
const cardPresets = list('preset', ['logo', 'illustration', 'poster'])
const only = value('only')?.split(',')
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

const tracer = await startTracer()
const { enlarge, closeBrowser } = scale > 1 || small ? await import('./lib/enlarge.mjs') : {}
const timing = {}
const out = { scale, small, bench: null, card: null }
/** How the run enlarged its images, for the tables. */
const at = small ? ` from ${small} px, enlarged ${+smallScale.toFixed(2)}×` : scale > 1 ? ` at ${scale}×` : ''
const started = performance.now()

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
const traceOptions = (preset) => ({ preset, ...(traceScale > 1 ? { scale: traceScale } : {}) })

// ---- 1. Thin match on the benchmark ----

if (parts.includes('bench')) {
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
    const look = LOOKS[sample.id] ?? 'logo'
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

if (parts.includes('card')) {
  const { svg, feats } = buildCard()
  addTruth(feats)
  const base = renderCard(svg)
  const big = renderCard(svg, K)
  const cleanAt = pixelColor(big.data, big.width, K)
  // The inputs: the card as drawn, and as JPEG (the encoder is plain JavaScript, so the bytes are the same everywhere).
  const sources = {
    png: { bytes: Buffer.from(encodePng({ data: base.data, width: SIZE, height: SIZE, channels: 4 })), mime: 'image/png', rgba: base },
  }
  for (const name of ['q72', 'q45']) {
    const bytes = jpeg.encode({ data: base.data, width: SIZE, height: SIZE }, QUALITY[name]).data
    sources[name] = { bytes, mime: 'image/jpeg', rgba: jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true }) }
  }
  if (saveCard) {
    mkdirSync(saveCard, { recursive: true })
    writeFileSync(join(saveCard, 'card.svg'), svg)
    writeFileSync(join(saveCard, 'card.png'), sources.png.bytes)
    for (const name of ['q72', 'q45']) writeFileSync(join(saveCard, `card-${name}.jpg`), sources[name].bytes)
  }
  const groups = [...new Set(feats.map((f) => f.group))]
  /** The order a feature goes through the trace: where it can be lost. */
  const ORDER = ['input', 'smoothed', 'label', 'settle', 'despur', 'specks', 'slivers', 'cleaned', 'fit']
  const runs = []
  timing.card = {}
  for (const preset of cardPresets) {
    for (const input of inputs) {
      const src = sources[input]
      // Small: shrunk from the clean card and saved again (as JPEG for q72 and q45), not shrunk from a JPEG.
      const px = small ? await pixelsFor(sources.png.rgba, sources.png.bytes, sources.png.mime, QUALITY[input]) : await pixelsFor(src.rgba, src.bytes, src.mime)
      /** How many times the card's size the traced pixels are. */
      const cardScale = px.width / SIZE
      const stages = []
      /** Score every feature at this stage of the trace. */
      const record = (stage, colorAt) => stages.push({ stage, kept: feats.map((f) => isKept(f, scoreFeature(f, colorAt, cleanAt))) })
      record('input', pixelColor(px.data, px.width, cardScale))
      tracer.onStage((stage, data, colors) => record(stage, colors ? labelColor(data, colors, px.width, cardScale) : pixelColor(data, px.width, cardScale)))
      const t = performance.now()
      let result
      try {
        result = tracer.trace({ data: px.data, width: px.width, height: px.height }, traceOptions(preset))
      } finally {
        tracer.onStage(null)
      }
      const traced = tracer.toSvg(result)
      timing.card[`${preset}/${input}`] = Math.round(performance.now() - t)
      const rendered = renderOnWhite(traced, SIZE * K)
      const colorAt = renderedColor(rendered)
      const scores = feats.map((f) => scoreFeature(f, colorAt, cleanAt))
      stages.push({ stage: 'fit', kept: scores.map((s, i) => isKept(feats[i], s)) })
      stages.sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage))
      // Lost at the stage after the last one where it was kept; never kept at all is lost in the input.
      const lostAt = feats.map((f, i) => {
        const last = stages.findLastIndex((s) => s.kept[i])
        return last === stages.length - 1 ? null : stages[last + 1].stage
      })
      const stats = svgStats(traced)
      runs.push({
        preset,
        input,
        keptTotal: lostAt.filter((l) => !l).length,
        byGroup: Object.fromEntries(groups.map((g) => [g, feats.filter((f, i) => f.group === g && !lostAt[i]).length])),
        lostAt: Object.fromEntries(ORDER.map((s) => [s, lostAt.filter((l) => l === s).length]).filter(([, c]) => c)),
        paths: result.paths.length,
        nodes: stats.anchors,
        kb: +(stats.bytes / 1024).toFixed(1),
        features: feats.map((f, i) => ({ id: f.id, group: f.group, kept: !lostAt[i], lostAt: lostAt[i], recall: +scores[i].recall.toFixed(3), spill: +scores[i].spill.toFixed(3), ...(f.kind === 'line' ? { cover: +scores[i].cover.toFixed(3), pieces: scores[i].pieces } : {}) })),
      })
    }
  }
  out.card = { features: feats.length, groups: Object.fromEntries(groups.map((g) => [g, feats.filter((f) => f.group === g).length])), runs }
}
timing.seconds = Math.round((performance.now() - started) / 100) / 10
await closeBrowser?.()
await tracer.vite.close()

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
// The only part that differs from run to run.
lines.push(`Took ${timing.seconds} s. Trace times (ms): ${Object.entries({ ...timing.bench, ...timing.card }).map(([k, v]) => `${k} ${v}`).join(', ')}.`)

if (jsonFile) {
  writeFileSync(jsonFile, JSON.stringify({ ...out, timing }, null, 2))
  lines.push(`Wrote ${jsonFile}.`)
}
console.log(lines.join('\n'))
