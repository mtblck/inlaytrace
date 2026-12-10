/**
 * An image enlarged the way the app does when it traces at 2× (`pixelsOf` in
 * apps/app/src/lib/image.ts, for fine detail): drawn into a canvas of the new
 * size with high-quality smoothing, in Chromium, for `npm run score:detail --scale 2`.
 * Needs a browser: `CHROME_PATH=/opt/pw-browsers/chromium` where Playwright's
 * own can't be downloaded.
 */
import { chromium } from 'playwright'

let browser
let page

/** RGBA pixels of an encoded image (PNG or JPEG bytes) drawn at `scale` times its size. */
export async function enlarge(bytes, mime, scale) {
  if (!browser) {
    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
    page = await browser.newPage()
  }
  const res = await page.evaluate(
    async ({ b64, mime, scale }) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bin], { type: mime }))
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = new OffscreenCanvas(width, height)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, width, height)
      const d = ctx.getImageData(0, 0, width, height).data
      let s = ''
      for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000))
      return { width, height, data: btoa(s) }
    },
    { b64: Buffer.from(bytes).toString('base64'), mime, scale },
  )
  return { width: res.width, height: res.height, data: new Uint8ClampedArray(Buffer.from(res.data, 'base64')) }
}

export async function closeBrowser() {
  await browser?.close()
  browser = undefined
}
