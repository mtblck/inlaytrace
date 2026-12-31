/**
 * The app's main path in Safari's and Firefox's engines, against a running build: open a JPEG, trace it, edit a
 * shape, export, come back to it after a reload, and the same on a phone. `npm run verify` checks everything, in
 * Chromium only; this checks that the rest of the world can use the app at all.
 *
 *   npm run build && npm run preview &
 *   npx playwright install webkit firefox
 *   npm run verify:browsers                                  # both, on the local preview
 *   npm run verify:browsers -- --browser webkit http://localhost:4173/app/
 *
 * `--browser chromium` works too, for trying a change to this script. Env: CHROME_PATH as in verify.mjs, SHOTS
 * (directory for screenshots). It fails on any console error or CSP violation.
 */
import * as playwright from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const ENGINES = ['webkit', 'firefox', 'chromium']
const { positionals, values } = parseArgs({ allowPositionals: true, options: { browser: { type: 'string', default: 'webkit,firefox' } } })
const url = positionals[0] ?? 'http://localhost:4173/app/'
const engines = values.browser.split(',')
const unknown = engines.filter((e) => !ENGINES.includes(e))
if (unknown.length) throw new Error(`--browser: no ${unknown.join(', ')}. The browsers: ${ENGINES.join(', ')}.`)
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

const photo = { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: readFileSync(new URL('./fixtures/heldout/bird-icon-q85.jpg', import.meta.url)) }

async function run(engine) {
  const failures = []
  const check = (ok, message) => {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${engine}: ${message}`)
    if (!ok) failures.push(message)
  }
  const executablePath = engine === 'chromium' ? process.env.CHROME_PATH : undefined
  const browser = await playwright[engine].launch(executablePath ? { executablePath } : {})

  async function open(options) {
    const context = await browser.newContext({ acceptDownloads: true, ...options })
    const page = await context.newPage()
    page.setDefaultTimeout(60_000)
    page.on('console', (m) => m.type() === 'error' && check(false, `console: ${m.text()}`))
    page.on('pageerror', (e) => check(false, `pageerror: ${e.message}`))
    await page.addInitScript(() =>
      document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP blocked ${e.blockedURI} (${e.violatedDirective})`)),
    )
    await page.goto(url)
    return page
  }
  // Attached, not visible: a phone shows this line only in its Export view.
  const traced = (page) => page.getByText(/Traced in [\d,]+ ms$/).waitFor({ state: 'attached' })
  const shapes = (page) => page.locator('svg[aria-label="Traced SVG"] path').count()
  const download = async (page, button) => {
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    return readFileSync(await file.path())
  }
  const shot = async (page, name) => shots && (await page.screenshot({ path: join(shots, `${engine}-${name}.png`) }))

  /** A step that throws (a wait that ran out, say) fails by its name, with a picture, and the next page still runs. */
  async function step(name, options, body) {
    const page = await open(options)
    try {
      await body(page)
    } catch (e) {
      check(false, `${name}: ${e.message.split('\n')[0]}`)
    }
    await shot(page, name)
    await page.context().close()
  }

  await step('desktop', { viewport: { width: 1440, height: 900 } }, async (page) => {
    await page.locator('input[type=file]').setInputFiles(photo)
    await traced(page)
    check((await shapes(page)) > 5, `a JPEG opens and traces (${await shapes(page)} shapes)`)

    await page.locator('[data-edit-toggle]').click()
    // A shape's middle can be under another, so ask the page where a click lands on one.
    const at = await page.evaluate(() => {
      const box = document.querySelector('main').getBoundingClientRect()
      const el = [0.5, 0.45, 0.55, 0.4, 0.6].map((f) => ({ x: box.x + box.width * f, y: box.y + box.height * f })).find((p) => document.elementFromPoint(p.x, p.y)?.closest('path[data-path-id]'))
      return el ?? null
    })
    if (!at) throw new Error('no shape under the middle of the canvas')
    await page.mouse.click(at.x, at.y)
    check((await page.locator('[data-selection-box]').getAttribute('data-selection-box')) === '1', 'a click in Edit selects a shape')
    const before = await shapes(page)
    await page.keyboard.press('Delete')
    const after = await shapes(page)
    check(after === before - 1, `Delete removes it (${before} to ${after})`)
    await page.keyboard.press('Control+z')
    check((await shapes(page)) === before, 'and undo brings it back')

    const svg = (await download(page, page.getByRole('button', { name: 'Download SVG' }))).toString()
    check(/^<svg|^<\?xml/.test(svg) && (svg.match(/<path/g) ?? []).length > 5, `the SVG downloads (${svg.length} characters)`)
    await page.locator('[data-export-open]').click()
    const png = await download(page, page.locator('[data-export-dialog]').getByRole('button', { name: /^PNG/ }))
    check(png.subarray(1, 4).toString() === 'PNG' && png.length > 1000, `and so does a PNG (${png.length} bytes)`)
    await page.locator('[data-export-dialog]').getByRole('button', { name: 'Close' }).click()

    // The session is saved a moment after the last change.
    await page.waitForTimeout(1500)
    await page.reload()
    await page.locator('svg[aria-label="Traced SVG"] path').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
    check((await shapes(page)) === before, `a reload brings the work back (${await shapes(page)} shapes)`)
  })

  await step('formats', { viewport: { width: 1440, height: 900 } }, async (page) => {
    const input = page.locator('input[type=file]')
    const fixture = (name, mimeType = '') => ({ name, mimeType, buffer: readFileSync(new URL(`./fixtures/formats/${name}`, import.meta.url)) })
    const refused = page.getByRole('alert')
    await input.setInputFiles({ name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from('not a photo') })
    await refused.waitFor()
    check(/HEIC photos.*JPG/.test(await refused.innerText()), 'a HEIC the browser can’t read says what to do')
    // As a system that knows no TIFF hands it over: by its name alone.
    await input.setInputFiles(fixture('cmyk-lzw.tif'))
    await traced(page)
    const before = await shapes(page)
    check(before === 3, `a CMYK TIFF opens and traces (${before} shapes)`)
    await page.waitForTimeout(1500)
    await page.reload()
    await page.locator('svg[aria-label="Traced SVG"] path').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
    check((await shapes(page)) === before, 'and a reload brings it back')
  })

  await step('avif', { viewport: { width: 1440, height: 900 } }, async (page) => {
    const avif = readFileSync(new URL('./fixtures/formats/art.avif', import.meta.url))
    const reads = await page.evaluate((b) => createImageBitmap(new Blob([Uint8Array.from(b)], { type: 'image/avif' })).then(() => true, () => false), [...avif])
    await page.locator('input[type=file]').setInputFiles({ name: 'art.avif', mimeType: 'image/avif', buffer: avif })
    if (reads) {
      await traced(page)
      check((await shapes(page)) === 3, `an AVIF opens and traces (${await shapes(page)} shapes)`)
    } else {
      // Playwright's WebKit is built without some of Safari's decoders.
      await page.getByRole('alert').waitFor()
      check(/AVIF/.test(await page.getByRole('alert').innerText()), 'an AVIF this browser can’t read says so')
    }
  })

  // `isMobile` (the viewport tag, a phone's zoom) isn't in Playwright's Firefox.
  await step('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) }, async (page) => {
    await page.getByRole('button', { name: 'Try a sample' }).tap()
    await page.getByRole('button', { name: 'Simple badge' }).tap()
    await traced(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(overflow <= 0, `no horizontal scroll on a phone (${overflow}px)`)
    const dock = page.locator('[data-dock]')
    check(await dock.isVisible(), 'the dock is at the foot of the screen')
    await dock.locator('[data-dock-slot=sticker]').tap()
    check(await page.locator('[data-make-cards]').isVisible(), 'Make, in the dock, shows the Make cards')
    await dock.locator('[data-dock-slot=edit]').tap()
    check((await dock.getAttribute('data-dock')) === 'edit', 'Edit, in the dock, switches to Edit shapes')
    await page.locator('[data-mode-button]').tap()
    await page.locator('[data-mode-picker] [data-step="trace"]').tap()
    check((await dock.getAttribute('data-dock')) === 'trace', 'the Steps button goes back to Look')
    const svg = (await download(page, page.getByRole('button', { name: 'Download SVG' }))).toString()
    check(/<path/.test(svg), 'the SVG downloads from a phone')
  })

  await browser.close()
  return failures
}

const failed = []
console.log(`\n  verify-browsers ${url}\n`)
// One after the other: each is measured by whether it works, and a CI runner has few cores.
for (const engine of engines) if ((await run(engine)).length) failed.push(engine)
console.log(failed.length ? `\n  Failed: ${failed.join(', ')}.\n` : '\n  All checks passed.\n')
process.exitCode = failed.length ? 1 : 0
