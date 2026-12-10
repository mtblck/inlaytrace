/**
 * An image resized the way the app does (`pixelsOf` in apps/app/src/lib/image.ts):
 * drawn into a canvas of the new size with high-quality smoothing, in Chromium,
 * for `npm run score:detail --scale 2` (Fine detail) and `--small` (an image under
 * 512 px, enlarged to 1024 px with a blur of half the factor).
 * Needs a browser: `CHROME_PATH=/opt/pw-browsers/chromium` where Playwright's
 * own can't be downloaded.
 */
import { chromium } from 'playwright'

let browser
let page

/**
 * RGBA pixels of an encoded image (PNG or JPEG bytes) drawn at `scale` times its size, through a
 * blur of `blur` px if given (the app's for a small image), or at `long` px on its long side.
 */
export async function enlarge(bytes, mime, scale, { blur = 0, long = 0 } = {}) {
  if (!browser) {
    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
    page = await browser.newPage()
  }
  const res = await page.evaluate(
    async ({ b64, mime, scale, blur, long }) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bin], { type: mime }))
      if (long) scale = long / Math.max(bitmap.width, bitmap.height)
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = new OffscreenCanvas(width, height)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      if (blur) ctx.filter = `blur(${blur.toFixed(1)}px)`
      ctx.drawImage(bitmap, 0, 0, width, height)
      const d = ctx.getImageData(0, 0, width, height).data
      let s = ''
      for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000))
      return { width, height, data: btoa(s) }
    },
    { b64: Buffer.from(bytes).toString('base64'), mime, scale, blur, long },
  )
  return { width: res.width, height: res.height, data: new Uint8ClampedArray(Buffer.from(res.data, 'base64')) }
}

export async function closeBrowser() {
  await browser?.close()
  browser = undefined
}
