/** The site part: the landing page and docs, plus first looks, sets of images and centerline in the app. Run by verify.mjs. */
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { browser, check, exportSvg, fixturePng, modeOf, newPage, openRow, chooseLook, retrace, SCRIPTS, setMode, shot, siteOrigin, traced, trySample, VECTOR } from './kit.mjs'
import { url } from './args.mjs'

// ---- Each image shows at once, and opens in the look that suits it -----------------
{
  const ph = await newPage({ width: 1440, height: 900 })
  await ph.goto(url)
  const upload = (file) => ph.locator('input[type=file]').setInputFiles(typeof file === 'string' ? new URL(file, SCRIPTS).pathname : file)
  const look = async (name) => (await ph.getByRole('radio', { name }).getAttribute('aria-checked')) === 'true'
  const count = (selector) => ph.locator(selector).count()
  const suggestions = async () => (await count('[data-photo-hint]')) + (await count('[data-drawing-hint]'))
  const shot = ph.waitForFunction(() => {
    const img = document.querySelector('[data-first-trace] img')
    if (!img?.complete || !img.naturalWidth) return false
    const r = img.getBoundingClientRect()
    return { shape: r.width / r.height / (img.naturalWidth / img.naturalHeight), wide: r.width, text: document.body.innerText, said: document.querySelector('[data-first-status]')?.textContent }
  })
  await upload('./fixtures/photos/rocket.jpg')
  const first = await (await shot).jsonValue()
  check(Math.abs(first.shape - 1) < 0.01 && first.wide > 300, `the image is on the canvas while its first trace runs (${Math.round(first.wide)} px wide)`)
  check(!/0 × 0/.test(first.text), 'and Export gives no size until there is one')
  check(first.said === 'Tracing rocket…', `a screen reader hears what is being traced (${first.said})`)
  await traced(ph)
  check((await ph.locator('[data-traces]').getAttribute('data-traces')) === '1' && (await look(/^Poster/)), 'a photo is traced once, straight in Poster')
  await ph.locator('[data-look="photo"][aria-label$="best guess"]').waitFor({ timeout: 60_000 })
  check((await suggestions()) === 0, 'the Look step marks Poster as the best guess, and suggests nothing more')
  // A painted poster has as many colors as a photo, but flat paint: Illustration suits it, not Poster.
  await upload('../apps/app/public/samples/pumpkin-patch.webp')
  await ph.locator('[data-guessed="illustration"]').waitFor({ timeout: 15_000 })
  check(await look(/^Illustration/), 'a drawing in many colors opens in Illustration')
  // Picked by hand, a look is yours: the next image opens in it, and the guess is only suggested.
  await ph.getByRole('radio', { name: /^Logo/ }).click()
  check((await count('[data-guessed]')) === 0 && (await suggestions()) === 0, 'a look picked by hand is left alone')
  await upload('./fixtures/photos/rocket.jpg')
  await ph.locator('[data-photo-hint]').waitFor({ timeout: 15_000 })
  check((await look(/^Logo/)) && (await count('[data-guessed]')) === 0, 'and the next image keeps it, with Poster suggested for a photo')
  await ph.getByRole('button', { name: 'Use Poster' }).click()
  check((await look(/^Poster/)) && (await suggestions()) === 0, 'Use Poster picks it, and the suggestion goes')
  // Taking the app's suggestion isn't a look of your own: the next image is guessed again.
  await upload({ name: 'emblem.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(ph, 'emblem.svg'), 'base64') })
  await ph.locator('[data-guessed="logo"]').waitFor({ timeout: 15_000 })
  check((await look(/^Logo/)) && (await suggestions()) === 0, 'a logo then opens in Logo, with nothing suggested')
  await ph.close()
}

// ---- A set: several images through the same steps, one zip -------------------------
{
  const bt = await newPage({ width: 1440, height: 900 })
  await bt.goto(url)
  const a = Buffer.from(await fixturePng(bt, 'emblem.svg'), 'base64')
  const b = Buffer.from(await fixturePng(bt, 'pinwheel.svg'), 'base64')
  await bt.locator('input[type=file]').setInputFiles([
    { name: 'emblem.png', mimeType: 'image/png', buffer: a },
    { name: 'pinwheel.png', mimeType: 'image/png', buffer: b },
    { name: 'emblem.png', mimeType: 'image/png', buffer: b },
    { name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>') },
  ])
  await traced(bt)
  const strip = bt.locator('[data-set-strip]')
  await strip.waitFor()
  const items = strip.locator('[data-set-item]')
  check((await items.count()) === 3 && (await strip.locator('[data-set-note]').innerText()).includes('1 file was left out'), 'several images open as a set under the canvas, the SVG left out and said so')
  check((await strip.locator('[data-set-item="current"]').filter({ hasText: 'emblem.png' }).count()) === 1, 'the first is on screen, an image like any other')
  await strip.locator('[data-set-item="done"]').nth(1).waitFor({ timeout: 60_000 })
  check((await strip.locator('[data-set-item="done"] img').count()) === 2, 'the others are traced in the background, each with its trace in the strip')
  // The second image on screen: the step stays, and the first keeps its place in the strip.
  await items.nth(1).getByRole('button').first().click()
  await strip.locator('[data-set-item="current"]').filter({ hasText: 'pinwheel.png' }).waitFor({ timeout: 30_000 })
  await traced(bt)
  check((await strip.locator('[data-set-item="done"]').filter({ hasText: 'emblem.png' }).count()) === 2, 'clicking one puts it on screen, the one before kept with its trace')
  // Its own look, kept when it leaves the screen and comes back.
  await chooseLook(bt, /^Poster/)
  await traced(bt)
  await items.nth(0).getByRole('button').first().click()
  await strip.locator('[data-set-item="current"]').filter({ hasText: 'emblem.png' }).waitFor({ timeout: 30_000 })
  await traced(bt)
  const posterOn = async () => (await bt.getByRole('radio', { name: /^Poster/ }).getAttribute('aria-checked')) === 'true'
  const firstPoster = await posterOn()
  await items.nth(1).getByRole('button').first().click()
  await strip.locator('[data-set-item="current"]').filter({ hasText: 'pinwheel.png' }).waitFor({ timeout: 30_000 })
  await traced(bt)
  check(!firstPoster && (await posterOn()), 'each image keeps its own look when you move between them')
  // Its look for all: the others are traced again with it.
  await bt.locator('[data-look-for-all]').click()
  await strip.locator('[data-set-item="waiting"], [data-set-item="tracing"]').first().waitFor({ timeout: 5_000 })
  await strip.locator('[data-set-item="done"]').nth(1).waitFor({ timeout: 60_000 })
  check((await strip.locator('[data-set-item="done"]').count()) === 2, 'Use this look for all traces the others again with it')
  // Add images: a chooser of its own, whose images join the set.
  const [chooser] = await Promise.all([bt.waitForEvent('filechooser'), strip.getByRole('button', { name: 'Add images' }).click()])
  await chooser.setFiles([{ name: 'more.png', mimeType: 'image/png', buffer: a }])
  await items.nth(3).waitFor()
  check((await items.count()) === 4, 'Add images puts more in the set')
  await items.nth(3).hover()
  await items.nth(3).getByRole('button', { name: /^Take .* out of the set$/ }).click()
  await items.nth(3).waitFor({ state: 'detached' })
  const download = strip.locator('[data-set-download]')
  await download.and(bt.locator(':enabled')).waitFor({ timeout: 60_000 })
  const [dl] = await Promise.all([bt.waitForEvent('download'), download.click()])
  const names = Object.keys(unzipSync(readFileSync(await dl.path())))
  check(names.join() === 'emblem.svg,pinwheel.svg,emblem-2.svg', `the zip has an SVG per image in the strip's order, same names kept apart (${names.join(', ')})`)
  // The Make card is the set's: Laser cut lays its settings on every image, and Download all zips a cut file each.
  await bt.locator('[data-step="sticker"]:visible').first().click()
  await bt.locator('[data-make-card="laser"]').click()
  await traced(bt)
  await strip.locator('[data-set-item="waiting"], [data-set-item="tracing"]').first().waitFor({ timeout: 5_000 }).catch(() => {})
  await download.and(bt.locator(':enabled')).waitFor({ timeout: 60_000 })
  const label = await download.innerText()
  const [cutDl] = await Promise.all([bt.waitForEvent('download'), download.click()])
  const cuts = Object.keys(unzipSync(readFileSync(await cutDl.path())))
  check(label === 'Download 3 cut files (.zip)' && cuts.join() === 'emblem-cut.svg,pinwheel-cut.svg,emblem-cut-2.svg', `with Laser cut picked, the set's Download zips a cut file per image (${label}: ${cuts.join(', ')})`)
  // Unticked, an image stays in the set but out of the zip.
  await items.nth(1).locator('[data-set-tick]').uncheck()
  const fewer = await download.innerText()
  const [fewerDl] = await Promise.all([bt.waitForEvent('download'), download.click()])
  const two = Object.keys(unzipSync(readFileSync(await fewerDl.path())))
  check(fewer === 'Download 2 cut files (.zip)' && two.join() === 'emblem-cut.svg,emblem-cut-2.svg' && (await items.count()) === 3, `an unticked image is left out of the zip (${fewer}: ${two.join(', ')})`)
  // All images: every image large in the canvas's place, its ticks the same ones.
  await strip.locator('[data-set-grid-toggle]').click()
  const grid = bt.locator('[data-set-grid]')
  await grid.waitFor()
  const tiles = grid.locator('[data-set-tile]')
  check((await tiles.count()) === 3 && !(await bt.locator('[data-stage-region]').isVisible()) && (await grid.locator('[data-set-tick]:not(:checked)').count()) === 1, 'All images shows every image in place of the canvas, with the same ticks')
  await grid.locator('[data-set-tick]:not(:checked)').check()
  check((await download.innerText()) === 'Download 3 cut files (.zip)', 'ticking it again in All images puts it back in the download')
  await bt.keyboard.press('Escape')
  await grid.waitFor({ state: 'detached' })
  check(await bt.locator('[data-stage-region]').isVisible(), 'Escape goes back to the canvas')
  await strip.locator('[data-set-grid-toggle]').click()
  await tiles.filter({ hasText: 'emblem.png' }).first().getByRole('button').first().click()
  await grid.waitFor({ state: 'detached' })
  await strip.locator('[data-set-item="current"]').filter({ hasText: 'emblem.png' }).waitFor({ timeout: 30_000 })
  await traced(bt)
  check((await bt.locator('[data-make-card="laser"]').getAttribute('aria-checked')) === 'true', 'the card stays picked as you move to another image of the set')
  await bt.locator('[data-make-card="print"]').click()
  await traced(bt)
  await bt.locator('[data-step="trace"]:visible').first().click()
  await traced(bt)
  // Cut does nothing while All images hides the drawing, and works again once it shows.
  await bt.locator('[data-edit-toggle]:visible').first().click()
  await bt.locator('[data-stage-region]').focus()
  await bt.keyboard.press('Control+a')
  const shapes = bt.locator('path[data-path-id]')
  const before = await shapes.count()
  await strip.locator('[data-set-grid-toggle]').click()
  await grid.waitFor()
  await bt.keyboard.press('Control+x')
  await strip.locator('[data-set-grid-toggle]').click()
  await grid.waitFor({ state: 'detached' })
  const after = await shapes.count()
  await bt.keyboard.press('Control+x')
  check(before > 0 && after === before && (await shapes.count()) === 0, `⌘X leaves a drawing hidden by All images alone (${before} shapes, then ${after})`)
  await bt.keyboard.press('Control+z')
  await bt.locator('[data-edit-done]').click()
  // Out of the set: one left ends it.
  await items.nth(2).hover()
  await items.nth(2).getByRole('button', { name: /^Take .* out of the set$/ }).click()
  await items.nth(2).waitFor({ state: 'detached' })
  check((await items.count()) === 2, 'an image can be taken out of the set')
  await items.nth(0).hover()
  await items.nth(0).getByRole('button', { name: /^Take .* out of the set$/ }).click()
  await strip.waitFor({ state: 'detached' })
  // The one taken out hands over: till the other's name is up, "Traced in" is still the last one's.
  await bt.locator('header').getByText('pinwheel').first().waitFor({ timeout: 30_000 })
  await traced(bt)
  await bt.locator(VECTOR).first().waitFor({ state: 'attached', timeout: 30_000 }).catch(() => {})
  check((await bt.locator(VECTOR).count()) > 0, 'one image left ends the set, with that image on screen')
  await bt.close()
}

// ---- A set on a phone: a row of small pictures, and All images over the whole screen -----
{
  const ps = await newPage({ width: 390, height: 844 }, 'light', { isMobile: true, hasTouch: true })
  await ps.goto(url)
  await ps.locator('input[type=file]').first().setInputFiles([
    { name: 'emblem.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(ps, 'emblem.svg'), 'base64') },
    { name: 'pinwheel.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(ps, 'pinwheel.svg'), 'base64') },
    { name: 'third.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(ps, 'emblem.svg'), 'base64') },
  ])
  await traced(ps)
  const strip = ps.locator('[data-set-strip][data-set-phone]')
  await strip.waitFor()
  await strip.locator('[data-set-item="done"]').first().waitFor({ timeout: 60_000 })
  const stage = await ps.locator('[data-stage-region]').boundingBox()
  check(!!stage && stage.height >= 150 && (await strip.locator('[data-set-tick], [data-set-download]').count()) === 0, 'on a phone the strip is one row of pictures, and the canvas keeps its room')
  await strip.locator('[data-set-item="done"] button').first().tap()
  const second = strip.locator('li:nth-child(2)[data-set-item="current"]')
  await second.waitFor({ timeout: 30_000 }).catch(() => {})
  await traced(ps)
  check((await second.count()) === 1, 'tapping a picture puts that image on screen')
  await strip.locator('[data-set-grid-toggle]').tap()
  const grid = ps.locator('[data-set-grid]')
  await grid.waitFor()
  const box = await grid.boundingBox()
  check(!!box && box.width === 390 && box.height === 844, 'All images covers the whole screen on a phone')
  check((await grid.getAttribute('role')) === 'dialog' && (await ps.locator('#root').evaluate((r) => r.inert)), 'and it is a modal: the page under it can\'t be reached')
  await grid.locator('[data-set-tick]').first().uncheck()
  check((await grid.locator('[data-set-download]').innerText()) === 'Download 2 SVGs (.zip)', 'its ticks and Download all are there, for the ones ticked')
  // Taking out the image on screen: the next one traces onto the canvas, and All images stays open.
  await grid.locator('[data-set-tile]').filter({ hasText: 'On screen' }).locator('[data-set-remove]').tap()
  await ps.waitForTimeout(300)
  check((await grid.isVisible()) && (await grid.locator('[data-set-tile]').count()) === 2, 'taking out the image on screen there keeps All images open')
  await traced(ps)
  await grid.locator('[data-set-grid-close]').tap()
  await grid.waitFor({ state: 'detached' })
  check(!(await ps.locator('#root').evaluate((r) => r.inert)) && (await ps.evaluate(() => document.activeElement?.hasAttribute('data-set-grid-toggle'))), 'Done closes it, focus back on All')
  await strip.locator('[data-set-grid-toggle]').tap()
  await grid.waitFor()
  await grid.locator('[data-set-remove]').first().tap()
  await grid.waitFor({ state: 'detached' })
  await strip.waitFor({ state: 'detached' })
  check(await ps.locator('[data-stage-region]').isVisible(), 'taking one of two out there ends the set, back on the canvas')
  await ps.close()
}

// ---- Centerline: single strokes ----------------------------------------------
{
  const cl = await newPage({ width: 1440, height: 900 })
  await cl.goto(url)
  await cl.locator('input[type=file]').setInputFiles({ name: 'drawing.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(cl, 'strokes.svg'), 'base64') })
  await traced(cl)
  await chooseLook(cl, /Centerline/)
  const strokes = cl.locator(`${VECTOR}[fill="none"][stroke]`)
  const n = await strokes.count()
  const subpaths = n ? ((await strokes.first().getAttribute('d')).match(/M/g) ?? []).length : 0
  check(n > 0 && subpaths >= 5 && subpaths <= 8, `Centerline draws the pen drawing as single strokes (${subpaths} strokes for 6 drawn)`)
  const auto = await cl.getByText(/^Auto \([\d.]+ px\)$/).innerText()
  const measured = Number(/([\d.]+)/.exec(auto)[1])
  // Drawn 3 units wide on a 200-unit drawing; small images are upscaled to trace, so in trace pixels:
  const drawn = (3 / 200) * Number(/width="([\d.]+)"/.exec(await exportSvg(cl))[1])
  check(Math.abs(measured - drawn) < 0.15 * drawn, `the stroke width is measured from the ink (${auto}; drawn ${drawn.toFixed(1)} px)`)
  await openRow(cl, 'adjust')
  await retrace(cl, () => cl.getByLabel('Stroke width').fill('2'))
  check((await strokes.first().getAttribute('stroke-width')) === '2', 'a set stroke width is what gets drawn')
  const svg = await exportSvg(cl)
  check(/fill="none"/.test(svg) && /stroke-width="2"/.test(svg) && /stroke-linecap="round"/.test(svg), 'the exported SVG keeps the strokes, round-capped')
  await setMode(cl, 'Edit')
  check(await cl.getByRole('radio', { name: 'Mirror' }).isDisabled(), 'Mirror is off for strokes (its booleans work on filled shapes)')
  await shot(cl, '07c-centerline')
  await cl.close()
}

// ---- The site: landing page and docs ----------------------------------------
if (siteOrigin) {
  console.log(`\n  site ${siteOrigin}\n`)
  const landing = await newPage({ width: 1440, height: 900 })
  const res = await landing.goto(siteOrigin)
  check(res?.ok(), `landing page loads (${res?.status()})`)
  const siteCsp = res?.headers()['content-security-policy'] ?? ''
  check(siteCsp.includes("'sha256-") && !siteCsp.includes('worker-src'), "the landing page gets the site's CSP, not the app's")
  const trace = await landing.getByRole('link', { name: 'Trace an image' }).getAttribute('href')
  check((await landing.request.get(new URL(trace, siteOrigin).href)).ok(), `"Trace an image" leads to the app (${trace})`)
  // Every same-site link on the page resolves.
  const hrefs = [...new Set(await landing.locator('a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))))]
  const broken = []
  for (const h of hrefs) if (!(await landing.request.get(new URL(h, siteOrigin).href)).ok()) broken.push(h)
  check(!broken.length, `the landing page's ${hrefs.length} links resolve${broken.length ? ` (broken: ${broken.join(', ')})` : ''}`)
  const meta = await landing.evaluate(() => ({
    canonical: document.querySelector('link[rel=canonical]')?.getAttribute('href'),
    og: document.querySelector('meta[property="og:image"]')?.getAttribute('content'),
    data: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)['@type']),
  }))
  check(meta.canonical === 'https://inlaytrace.com/' && meta.og === 'https://inlaytrace.com/og.png' && meta.data.includes('SoftwareApplication'), `the landing page has a canonical, a share image and SoftwareApplication data (${JSON.stringify(meta)})`)
  check((await landing.request.get(new URL('og.png', siteOrigin).href)).ok(), 'the share image loads')
  await shot(landing, '11-landing')

  // The use-case pages: each in the sitemap, its button opening the app set up for its job.
  const useSitemap = await (await landing.request.get(new URL('sitemap-0.xml', siteOrigin).href)).text()
  for (const [path, use] of [['cricut/', 'cricut'], ['laser-cutting/', 'laser'], ['single-line-svg/', 'plotter'], ['screen-printing/', 'screen-print'], ['blurry-logo-to-vector/', 'blurry-logo']]) {
    const page = await newPage({ width: 1280, height: 900 })
    const r = await page.goto(new URL(path, siteOrigin).href)
    const cta = await page.locator('.m-hero .button').getAttribute('href')
    const faq = await page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)['@type']))
    check(r?.ok() && useSitemap.includes(`/${path}`) && cta === `/app/?guide=${use}` && faq.includes('FAQPage'), `/${path} loads, is in the sitemap, has FAQ data, and its button opens the app set up for ${use} (${cta})`)
    await page.close()
  }

  // The articles: each in the sitemap and the list, with Article data, its buttons opening the app set up for its job.
  {
    const list = await newPage({ width: 1280, height: 900 })
    await list.goto(new URL('articles/', siteOrigin).href)
    const links = await list.locator('.article-list a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
    check(links.length >= 5, `/articles/ lists the articles (${links.length})`)
    for (const href of links) {
      const page = await newPage({ width: 1280, height: 900 })
      const r = await page.goto(new URL(href, siteOrigin).href)
      const cta = await page.locator('.article-hero .button').getAttribute('href')
      const data = await page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)['@type']))
      check(r?.ok() && useSitemap.includes(href) && cta?.startsWith('/app/?guide') && data.includes('Article'), `${href} loads, is in the sitemap, has Article data, and its button opens the app (${cta})`)
      await page.close()
    }
    await list.close()
  }

  // The home page's drop zone: an image chosen there opens in the app, handed over in this browser, with nothing sent.
  {
    const page = await newPage({ width: 1280, height: 900 })
    await page.goto(siteOrigin)
    await page.locator('#drop').waitFor()
    // A small image, which arrives with Upscale 4× on: it's traced as it is at once, and the upscale (half a minute or more) runs behind.
    const png = Buffer.from(await fixturePng(page, 'emblem.svg', 480), 'base64')
    const posts = []
    page.on('request', (r) => r.method() === 'POST' && !r.url().includes('/_mb/') && !r.url().includes('/_vercel/') && posts.push(r.url()))
    await page.locator('#drop-input').setInputFiles({ name: 'emblem.png', mimeType: 'image/png', buffer: png })
    await page.waitForURL(/\/app\//, { timeout: 15_000 })
    // Traced, or the app says why not (a handoff that didn't arrive): the check then names it rather than timing out.
    const said = page.locator('[role=alert]').filter({ hasText: /\S/ }).first()
    await Promise.race([traced(page), said.waitFor({ timeout: 60_000 })]).catch(() => {})
    const why = (await said.count()) ? await said.innerText() : ''
    const ok = (await page.getByText(/Traced in [\d,]+ ms$/).count()) > 0
    if (!ok) await shot(page, 'site-drop-zone')
    check(ok && !new URL(page.url()).searchParams.has('dropped') && posts.length === 0, `an image chosen in the home page's drop zone opens and traces in the app, with no upload (${posts.length} posts${!ok && why ? `; the app said: ${why}` : ''}; at ${page.url()})`)
    await page.close()
  }

  // The comparison page keeps the old hero: the badge as pixels and as shapes, split by a line the range input and a drag both move.
  const cmp = await newPage({ width: 1440, height: 900 })
  check((await cmp.goto(new URL('compare/', siteOrigin).href))?.ok(), 'the comparison page loads')
  const pos = () => cmp.locator('#compare').evaluate((el) => parseFloat(el.style.getPropertyValue('--pos')))
  // Where the sweep ends is what's checked, not how fast: a busy CI runner can hold a page's frames back for seconds.
  await cmp.waitForFunction(() => parseFloat(document.getElementById('compare')?.style.getPropertyValue('--pos')) === 50, null, { timeout: 30_000 }).catch(() => {})
  check((await pos()) === 50 && (await cmp.locator('#compare circle.node').count()) > 50, `the comparison hero sweeps to the middle and marks Inlay's nodes (${await cmp.locator('#compare circle.node').count()})`)
  const range = cmp.getByRole('slider', { name: 'Pixels or shapes' })
  await range.focus()
  for (let i = 0; i < 10; i++) await cmp.keyboard.press('ArrowRight')
  check((await pos()) === 60, `the arrow keys move the line (${await pos()}%)`)
  const box = await cmp.locator('#compare').boundingBox()
  await cmp.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2)
  await cmp.mouse.down()
  await cmp.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2)
  await cmp.mouse.up()
  check(Math.abs((await pos()) - 25) < 1.5 && Math.abs(Number(await range.inputValue()) - 25) <= 1, `dragging the picture moves the line and the slider with it (${(await pos()).toFixed(1)}%)`)
  await cmp.close()

  const still = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const quiet = await still.newPage()
  await quiet.goto(new URL('compare/', siteOrigin).href)
  await quiet.waitForTimeout(300)
  check((await quiet.locator('#compare').evaluate((el) => el.style.getPropertyValue('--pos'))) === '50%', 'with reduced motion the hero starts still, at the middle')
  await still.close()

  // The app's old address (mattblack.space/tools/img-to-svg/ before inlaytrace.com) keeps working.
  const old = await landing.request.get(new URL('tools/img-to-svg/some/deep/link', siteOrigin).href, { maxRedirects: 0 })
  check(old.status() === 308 && old.headers().location === 'https://inlaytrace.com/app/some/deep/link', `the old app address redirects to inlaytrace.com/app/ (${old.status()} → ${old.headers().location})`)
  const privacy = await landing.request.get(new URL('privacy/', siteOrigin).href)
  check(privacy.ok() && (await privacy.text()).includes('images never leave your device'), 'the privacy page loads')
  // Inlay is free: the terms and privacy notice keep room for paid features later, and the paid pages are gone.
  // Privacy still names Paddle and Supabase, for accounts left from the HD beta; the terms don't sell anything.
  for (const [path, must] of [['terms/', 'Inlay has no paid features today'], ['privacy/', 'If we add paid features'], ['privacy/', 'If you joined the HD beta']]) {
    const r = await landing.request.get(new URL(path, siteOrigin).href)
    check(r.ok() && (await r.text()).includes(must), `/${path} loads and says “${must}”`)
  }
  const terms = await (await landing.request.get(new URL('terms/', siteOrigin).href)).text()
  check(!terms.includes('Paddle') && !terms.includes('Merchant of Record'), "the terms don't mention Paddle")
  for (const path of ['pricing/', 'refunds', 'app/buy/', 'app/account']) {
    const r = await landing.request.get(new URL(path, siteOrigin).href, { maxRedirects: 0 })
    const to = path.startsWith('app/') ? '/app/' : '/'
    check(r.status() === 307 && r.headers().location === to, `/${path} redirects to ${to} (${r.status()} → ${r.headers().location})`)
  }
  // The SVG editor page (#201): listed in the sitemap, and its button opens the app ready to edit.
  const editorPage = await newPage({ width: 1280, height: 900 })
  check((await editorPage.goto(new URL('svg-editor/', siteOrigin).href))?.ok(), 'the SVG editor page loads')
  const sitemap = await (await editorPage.request.get(new URL('sitemap-0.xml', siteOrigin).href)).text()
  check(sitemap.includes('/svg-editor/'), 'the SVG editor page is in the sitemap')
  await editorPage.getByRole('link', { name: 'Open the SVG editor' }).click()
  await editorPage.waitForURL(/\/app\/\?mode=edit/)
  check(await editorPage.getByRole('heading', { name: 'Drop an SVG to edit' }).isVisible(), 'it opens the app ready for an SVG')
  await trySample(editorPage)
  await editorPage.locator('[data-step-bar]').waitFor()
  check((await modeOf(editorPage)) === 'edit', 'and the first file opens in Edit mode')
  // Having opened a file, the link is used up: a reload brings the work back rather than an empty editor.
  check(!editorPage.url().includes('mode=edit'), 'opening a file drops ?mode=edit from the URL')
  await traced(editorPage)
  await editorPage.waitForTimeout(1500) // the session saves just after the trace
  await editorPage.reload()
  await editorPage.locator('[data-step-bar]').waitFor({ timeout: 15000 }).catch(() => {})
  check((await editorPage.getByRole('heading', { name: 'Drop an SVG to edit' }).count()) === 0 && (await editorPage.locator('[data-step-bar]').count()) === 1, 'a reload afterwards restores the work')
  await editorPage.close()
  const footer = await landing.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  check(footer.includes('/svg-editor/'), 'the footer links to the SVG editor page')
  check(['/terms/', '/privacy/', 'https://ko-fi.com/mtblck'].every((h) => footer.includes(h)) && !footer.some((h) => /pricing|refunds/.test(h)), 'the footer links to terms, privacy and Ko-fi, and not to pricing or refunds')
  // The floating tip button shows over the page and tucks away while the footer (with its own Ko-fi link) is on screen.
  const floating = landing.locator('body > a.tipjar')
  await landing.evaluate(() => window.scrollTo(0, 0))
  const shownAtTop = await floating.isVisible()
  await landing.locator('footer.foot').scrollIntoViewIfNeeded()
  const tucked = await landing.waitForFunction(() => document.querySelector('body > a.tipjar')?.hasAttribute('data-tucked'), null, { timeout: 3000 }).then(() => true, () => false)
  check(shownAtTop && tucked && (await floating.getAttribute('href')) === 'https://ko-fi.com/mtblck', `the site's tip button shows, links to Ko-fi, and tucks away at the footer (shown ${shownAtTop}, tucked ${tucked})`)
  const guessed = await landing.request.get(new URL('docs/', siteOrigin).href)
  check(guessed.ok() && guessed.url().endsWith('/docs/overview/'), `/docs/ leads to the docs (${guessed.url()})`)
  const docs = await newPage({ width: 1440, height: 900 })
  const docsRes = await docs.goto(new URL('docs/package/getting-started/', siteOrigin).href)
  check(docsRes?.ok() && (await docs.locator('h1').first().innerText()) === 'Getting started', 'a docs page loads')
  // Search is Pagefind: WebAssembly plus a hashed inline script, both of which the CSP must allow.
  await docs.getByRole('button', { name: 'Search' }).click()
  await docs.locator('dialog[open] input').fill('palette')
  const found = await docs.locator('dialog[open] .pagefind-ui__result-link').first().waitFor({ timeout: 15_000 }).then(() => true, () => false)
  check(found, 'docs search finds results under the CSP')
  await shot(docs, '12-docs-search')
  await docs.keyboard.press('Escape')

  const docsDark = await newPage({ width: 1440, height: 900 }, 'dark')
  await docsDark.goto(new URL('docs/overview/', siteOrigin).href)
  check((await docsDark.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'docs follow a dark preference')
  const landingDark = await newPage({ width: 1440, height: 900 }, 'dark')
  await landingDark.goto(siteOrigin)
  const bg = await landingDark.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  check(bg === 'rgb(35, 68, 58)', `the landing page is the cutting mat in a dark theme too (${bg})`)

  // The header's Make and Learn menus (components/SiteNav.astro): popovers under the header, one open at a time, Esc closes.
  {
    const wide = await newPage({ width: 1440, height: 900 })
    await wide.goto(siteOrigin)
    const make = wide.locator('#nav-make')
    const learn = wide.locator('#nav-learn')
    await wide.getByRole('button', { name: 'Make' }).click()
    check((await make.isVisible()) && (await make.getByRole('link', { name: /Laser cutting/ }).isVisible()) && (await make.locator('.mega-jobs li').count()) === 6, 'Make opens a panel listing the six jobs')
    const top = await make.evaluate((el) => el.getBoundingClientRect().top - document.querySelector('header.top').getBoundingClientRect().bottom)
    check(Math.abs(top) < 1, `and it sits right under the header (${top.toFixed(1)} px off)`)
    await wide.getByRole('button', { name: 'Learn' }).click()
    check((await learn.isVisible()) && (await make.isHidden()) && (await learn.getByRole('link', { name: 'All articles' }).isVisible()), 'Learn opens in its place, with the articles')
    await wide.keyboard.press('Escape')
    check(await learn.isHidden(), 'and Esc closes it')
    // Questions: rows that open (components/Questions.astro).
    const row = wide.locator('.faq details').first()
    await row.locator('summary').click()
    check(await row.locator('p').isVisible(), 'a question opens to show its answer')
  }

  for (const path of ['', 'cricut/', 'compare/', 'docs/package/getting-started/']) {
    const phone = await newPage({ width: 390, height: 844 })
    await phone.goto(new URL(path, siteOrigin).href)
    const over = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(over <= 0, `no horizontal scroll on a phone at /${path} (${over}px)`)
    if (!path) {
      await shot(phone, '13-landing-mobile')
      // The landing page on a phone: a sticky header whose links, app button and tip sit behind a menu button, and the app
      // button floating once the hero's has gone.
      check((await phone.locator('header.top > nav').isHidden()) && (await phone.locator('.tipjar:not(.menu-tip)').isHidden()), 'on a phone the header folds its links and the tip into its menu')
      await phone.locator('.menu-button').click()
      const menu = phone.locator('#site-menu')
      check((await menu.getByRole('link', { name: 'Open the app' }).isVisible()) && (await menu.locator('.menu-tip').isVisible()) && (await menu.getByRole('link', { name: 'Docs' }).isVisible()), 'and the menu opens with the links, the app button and the tip')
      await menu.locator('summary', { hasText: 'Make' }).click()
      check(await menu.getByRole('link', { name: 'Laser cutting' }).isVisible(), 'and its Make group opens to the jobs')
      await phone.keyboard.press('Escape')
      check(await menu.isHidden(), 'and Esc closes it')
      const float = phone.locator('.float-app')
      check(!(await float.evaluate((el) => el.hasAttribute('data-show'))), 'the floating app button waits while the hero’s is on screen')
      await phone.locator('#machines-title').scrollIntoViewIfNeeded()
      await phone.waitForTimeout(400)
      check(await float.evaluate((el) => el.hasAttribute('data-show')), 'and floats in once it has scrolled away')
      check((await phone.locator('header.top').boundingBox()).y === 0, 'the header stays at the top')
      await phone.locator('footer.foot').scrollIntoViewIfNeeded()
      await phone.waitForTimeout(400)
      check(!(await float.evaluate((el) => el.hasAttribute('data-show'))), 'and it steps aside for the footer')
    }
    if (path === 'compare/') {
      await phone.locator('.trio-tabs').getByRole('button', { name: 'VTracer' }).click()
      await phone.waitForTimeout(800)
      const vt = await phone.locator('#trio-vtracer').boundingBox()
      check(vt.x >= 0 && vt.x + vt.width <= 390, 'the VTracer button swipes its close-up into view')
    }
  }
}
