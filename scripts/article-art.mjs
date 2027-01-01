#!/usr/bin/env node
/**
 * The pictures in the site's articles (apps/site/src/pages/articles/), traced
 * by the real tracer and cut by the app's own Make code rather than drawn:
 * `npm run site:assets` runs this after site-art.mjs (then commit
 * apps/site/src/data/article-art.json).
 *
 * The JPEGs traced are saved beside them, in apps/site/public/articles/, for
 * the "before" pictures (files, so the pages' HTML stays light).
 *
 * - The fox (art/fox.svg, an original drawing) saved as the JPEG (q80) a
 *   person would upload, and traced with Logo: the logo article's before and
 *   after, and the file-format article's sizes, each file built by the app's
 *   own exporters (lib/vectorExport.ts, lib/cutFile.ts) at 100 mm wide.
 * - The fox blurred more and more, each traced with Remove blur: how blurry is
 *   too blurry.
 * - A bakery sign (a ring round GOOD BREAD, set in the site's Archivo),
 *   traced as the Stencil card traces it (Logo, two colors, Tiled, Tidier
 *   specks), then cut with the card's bridges (make/stencil.ts, paper.js
 *   under jsdom as its test runs it) at 200 mm wide.
 *
 *   CHROME_PATH=/path/to/chrome node scripts/article-art.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { JSDOM } from 'jsdom'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SIZE = 480
const BLURS = [3, 6, 12]
/** The export sizes the numbers are for. */
const FORMAT_MM = 100
const STENCIL_MM = 200

const vite = await createServer({ root: join(root, 'apps/app'), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
const { trace, toSvg } = await vite.ssrLoadModule('inlaytrace')
const { buildPdf, buildEps, buildDxf } = await vite.ssrLoadModule('/src/lib/vectorExport.ts')
const { buildCutSvg, cutLines } = await vite.ssrLoadModule('/src/lib/cutFile.ts')
const { stencilOf, stencilSvg } = await vite.ssrLoadModule('/src/make/stencil.ts')
const { serializePath } = await vite.ssrLoadModule('/src/lib/pathdata.ts')
const { speckChoices } = await vite.ssrLoadModule('/src/lib/guide.ts')
const { SVGO } = await vite.ssrLoadModule('/src/engine/svgo.ts')
const { withSize } = await vite.ssrLoadModule('/src/lib/exportSize.ts')
const { optimize } = await vite.ssrLoadModule('svgo/browser')

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const page = await browser.newPage()
await page.goto('about:blank')

/** Pixels and the JPEG they came from, drawn in the page by `draw` (an SVG to draw, or the stencil's sign). */
async function raster({ svg, blur = 0, sign = null }) {
  const font = sign ? 'data:font/woff2;base64,' + readFileSync(join(root, 'apps/site/src/fonts/archivo-latin-wght-normal.woff2')).toString('base64') : null
  const { b64, jpeg } = await page.evaluate(
    async ({ svg, size, blur, sign, font }) => {
      const c = new OffscreenCanvas(size, size)
      const x = c.getContext('2d')
      x.fillStyle = '#ffffff'
      x.fillRect(0, 0, size, size)
      if (sign) {
        const face = new FontFace('Archivo', `url(${font})`, { weight: '100 900' })
        await face.load()
        self.fonts?.add?.(face)
        document.fonts.add(face)
        x.strokeStyle = x.fillStyle = '#1b1b1b'
        x.lineWidth = 22
        x.beginPath()
        x.arc(size / 2, size / 2, size / 2 - 34, 0, Math.PI * 2)
        x.stroke()
        x.textAlign = 'center'
        x.textBaseline = 'alphabetic'
        x.font = '820 84px Archivo'
        sign.forEach((line, i) => x.fillText(line, size / 2, size / 2 - 8 + i * 90))
      } else {
        const img = new Image()
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
        await img.decode()
        if (blur) x.filter = `blur(${blur}px)`
        x.drawImage(img, 0, 0, size, size)
      }
      const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
      const d = new OffscreenCanvas(size, size)
      d.getContext('2d').drawImage(await createImageBitmap(blob), 0, 0)
      const px = d.getContext('2d').getImageData(0, 0, size, size).data
      let s = ''
      for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode(...px.subarray(i, i + 0x8000))
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let j = ''
      for (let i = 0; i < bytes.length; i += 0x8000) j += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return { b64: btoa(s), jpeg: 'data:image/jpeg;base64,' + btoa(j) }
    },
    { svg, size: SIZE, blur, sign, font },
  )
  return { image: { data: new Uint8Array(Buffer.from(b64, 'base64')), width: SIZE, height: SIZE }, jpeg, jpegBytes: Buffer.from(jpeg.split(',')[1], 'base64').length }
}

const fox = readFileSync(join(root, 'apps/site/src/art/fox.svg'), 'utf8')
const plain = await raster({ svg: fox })
const blurred = []
for (const blur of BLURS) blurred.push({ blur, ...(await raster({ svg: fox, blur })) })
const sign = await raster({ sign: ['GOOD', 'BREAD'] })
await browser.close()

/** paper.js's core build, as make/stencil.test.ts loads it: under jsdom, with a canvas that draws nothing. */
async function loadPaper() {
  const dom = new JSDOM('<!doctype html><canvas></canvas>')
  const inert = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'canvas' ? undefined : inert), apply: () => inert })
  dom.window.HTMLCanvasElement.prototype.getContext = () => inert
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLCanvasElement: dom.window.HTMLCanvasElement })
  const m = await import('paper/dist/paper-core.js')
  return m.default ?? m
}

/** What a page needs from a trace: its shapes, and the downloaded file's size. */
const keep = (result) => ({ width: result.width, height: result.height, paths: result.paths.map(({ d, fill, stroke }) => ({ d, fill, ...(stroke ? { stroke } : {}) })), bytes: Buffer.byteLength(toSvg(result)) })
const drawable = (result) => ({ width: result.width, height: result.height, background: null, paths: result.paths.map(({ d, fill, stroke }) => ({ d, fill, ...(stroke ? { stroke } : {}) })) })

// The logo article and the file formats.
const logo = trace(plain.image, { preset: 'logo' })
const mm = { width: FORMAT_MM, height: FORMAT_MM, unit: 'mm' }
const d = drawable(logo)
const cut = cutLines(d)
const formats = {
  mm: FORMAT_MM,
  // As Download SVG saves it: optimized (the trace worker's SVGO), at the export size.
  svg: Buffer.byteLength(withSize(optimize(toSvg(logo), SVGO).data, mm)),
  pdf: buildPdf(d, mm).length,
  eps: Buffer.byteLength(buildEps(d, mm)),
  dxf: Buffer.byteLength(buildDxf(d, mm)),
  cut: Buffer.byteLength(buildCutSvg(d, mm)),
  cutLines: cut.cut.map((s) => serializePath([s])),
}

// The stencil: as the Stencil card traces and cuts it (make/cards.ts, make/options.ts STENCIL_DEFAULTS).
const stencilTrace = trace(sign.image, { preset: 'logo', colors: 2, shapes: 'tiled', speckle: speckChoices('logo')[2].value, gradients: false })
const paper = await loadPaper()
const k = SIZE / STENCIL_MM
const st = stencilOf(paper, drawable(stencilTrace), { cut: 'dark', bridge: 1.5 * k, margin: 10 * k, tiled: true })
const sheetSvg = stencilSvg(st, SIZE, { width: STENCIL_MM, height: STENCIL_MM, unit: 'mm' })

/** A JPEG saved for the pages: its path on the site. */
const JPEGS = join(root, 'apps/site/public/articles')
mkdirSync(JPEGS, { recursive: true })
const save = (name, jpeg) => {
  writeFileSync(join(JPEGS, `${name}.jpg`), Buffer.from(jpeg.split(',')[1], 'base64'))
  return `/articles/${name}.jpg`
}

const out = {
  note: 'Generated by scripts/article-art.mjs; do not edit by hand.',
  size: SIZE,
  foxJpeg: save('fox', plain.jpeg),
  foxJpegBytes: plain.jpegBytes,
  foxLogo: keep(logo),
  formats,
  blurs: blurred.map((b) => ({ blur: b.blur, jpeg: save(`fox-blur-${b.blur}`, b.jpeg), trace: keep(trace(b.image, { preset: 'logo', deblur: true })) })),
  signJpeg: save('good-bread', sign.jpeg),
  sign: keep(stencilTrace),
  stencil: { mm: STENCIL_MM, sheet: st.sheet, cut: serializePath(st.cut), islands: st.islands, bridges: st.bridges, bytes: Buffer.byteLength(sheetSvg) },
}
writeFileSync(join(root, 'apps/site/src/data/article-art.json'), JSON.stringify(out) + '\n')

// The articles' words describe these numbers (pages/articles/): say so when a new trace changes what they say.
const claims = [
  ['every vector file is smaller than the JPEG (svg-dxf-eps-or-pdf)', ['svg', 'pdf', 'eps', 'dxf', 'cut'].every((k) => formats[k] < plain.jpegBytes)],
  ['DXF is the biggest format (svg-dxf-eps-or-pdf)', ['svg', 'pdf', 'eps', 'cut'].every((k) => formats[k] < formats.dxf)],
  ['the lightest blur traces within a few shapes of the sharp one (fix-blurry-logo)', out.blurs[0].trace.paths.length <= out.foxLogo.paths.length + 4],
  ['the heaviest blur has fewer shapes than the middle one (fix-blurry-logo)', out.blurs[2].trace.paths.length < out.blurs[1].trace.paths.length],
  ['no bridge left unplaced: two per middle at most (stencil-that-holds-together)', st.bridges >= st.islands && st.bridges <= 2 * st.islands],
]
for (const [what, holds] of claims) if (!holds) console.warn(`article-art: no longer true, reword the article: ${what}`)
await vite.close()
console.log('fox logo', out.foxLogo.paths.length, 'paths; formats', JSON.stringify({ ...formats, cutLines: formats.cutLines.length }))
for (const b of out.blurs) console.log('blur', b.blur, b.trace.paths.length, 'paths')
console.log('sign', out.sign.paths.length, 'paths; stencil', st.islands, 'islands', st.bridges, 'bridges', out.stencil.bytes, 'bytes')
