#!/usr/bin/env node
/**
 * The art on the landing and use-case pages, traced by the real tracer rather
 * than drawn: `npm run site:assets` runs this after site-assets.mjs (then commit
 * apps/site/src/data/art.json).
 *
 * The sources are original drawings in apps/site/src/art/ (a fox, a fern).
 * Each is drawn at 480 px and saved as a JPEG (q80), the kind of file people
 * upload, then traced with the package's presets, as `trace(image, { preset })`
 * does. The fox is blurred (5 px) to show Remove blur: the same JPEG traced
 * with and without `deblur`.
 *
 * The hero's sticker is Matt's skater (art/skater.png, already a die-cut
 * sticker with its white border) traced with Logo at 800 px tall, then the
 * package's `sticker()` with a cut line, as the app's Sticker switch makes it.
 * `background: false`, because the sticker's white border spans the whole
 * picture and would otherwise be dropped as a background; a 4 px margin, as
 * the border is already there.
 *
 * The blurry logos page's truck is Matt's blurry picture of a dump-truck logo
 * (art/truck.jpg, cropped square to 1200 px), traced with Logo and Remove blur,
 * as the page's "Fix a blurry logo" guide does.
 *
 * The layered examples (art/layers/, art/seasons-greetings.svg) are SVGs
 * downloaded from the app, read as they are by src/data/layers.ts.
 *
 *   CHROME_PATH=/path/to/chrome node scripts/site-art.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SIZE = 480
const SKATER_HEIGHT = 800
const TRUCK_SIZE = 1200
const BLUR = 5

const vite = await createServer({ root: join(root, 'apps/app'), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
const { trace, toSvg, sticker } = await vite.ssrLoadModule('inlaytrace')

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const page = await browser.newPage()
await page.goto('about:blank')

/** The art as the JPEG a person would upload: RGBA pixels, and the JPEG itself as a data URL for the "before" pictures. */
async function raster(name, blur = 0) {
  const svg = readFileSync(join(root, `apps/site/src/art/${name}.svg`), 'utf8')
  const { b64, jpeg } = await page.evaluate(
    async ({ svg, size, blur }) => {
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await img.decode()
      const c = new OffscreenCanvas(size, size)
      const x = c.getContext('2d')
      x.fillStyle = '#ffffff'
      x.fillRect(0, 0, size, size)
      if (blur) x.filter = `blur(${blur}px)`
      x.drawImage(img, 0, 0, size, size)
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
    { svg, size: SIZE, blur },
  )
  return { image: { data: new Uint8Array(Buffer.from(b64, 'base64')), width: SIZE, height: SIZE }, jpeg }
}

/** A PNG or JPEG from art/ as RGBA pixels, scaled to `height` px tall, transparency kept. */
async function png(name, height, type = 'png') {
  const src = `data:image/${type};base64,` + readFileSync(join(root, `apps/site/src/art/${name}.${type === 'jpeg' ? 'jpg' : type}`)).toString('base64')
  const { b64, width } = await page.evaluate(
    async ({ src, height }) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const width = Math.round((img.width * height) / img.height)
      const c = new OffscreenCanvas(width, height)
      const x = c.getContext('2d')
      x.drawImage(img, 0, 0, width, height)
      const px = x.getImageData(0, 0, width, height).data
      let s = ''
      for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode(...px.subarray(i, i + 0x8000))
      return { b64: btoa(s), width }
    },
    { src, height },
  )
  return { data: new Uint8Array(Buffer.from(b64, 'base64')), width, height }
}

/** What a page needs from a trace: its shapes, and the downloaded file's size. */
const keep = (result) => ({ width: result.width, height: result.height, paths: result.paths.map(({ d, fill, stroke }) => ({ d, fill, ...(stroke ? { stroke } : {}) })), bytes: Buffer.byteLength(toSvg(result)) })

const soft = await raster('fox', BLUR)
const fern = await raster('fern')
const skater = await png('skater', SKATER_HEIGHT)
const truck = await png('truck', TRUCK_SIZE, 'jpeg')
await browser.close()

const stick = sticker(trace(skater, { preset: 'logo' }), { cutLine: true, background: false, margin: 4 })
const out = {
  note: 'Generated by scripts/site-art.mjs from apps/site/src/art/; do not edit by hand.',
  size: SIZE, // the drawings' size; the sticker is traced at SKATER_HEIGHT
  sticker: { backing: stick.backing, cutLine: stick.cutLine, box: stick.box, art: stick.art.map(({ d, fill }) => ({ d, fill })) },
  softJpeg: soft.jpeg,
  softPlain: keep(trace(soft.image, { preset: 'logo' })),
  softDeblurred: keep(trace(soft.image, { preset: 'logo', deblur: true })),
  fernCenterline: keep(trace(fern.image, { preset: 'centerline' })),
  fernLineart: keep(trace(fern.image, { preset: 'lineart' })),
  truckDeblurred: keep(trace(truck, { preset: 'logo', deblur: true })),
}
writeFileSync(join(root, 'apps/site/src/data/art.json'), JSON.stringify(out) + '\n')
await vite.close()
for (const [k, v] of Object.entries(out)) if (v?.paths) console.log(k.padEnd(16), String(v.paths.length).padStart(3), 'paths', String(v.bytes).padStart(6), 'bytes')
