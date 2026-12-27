/** The guide part: the guided trace, target size and symmetry. Run by verify.mjs. */
import { readFileSync } from 'node:fs'
import { check, exportSvg, fixturePng, newPage, openRow, retrace, setMode, shot, traced, trySample } from './kit.mjs'
import { url } from './args.mjs'

// ---- Guided trace: a look by eye, tidy up, a sticker --------------------------------
{
  const gd = await newPage({ width: 1440, height: 900 })
  const guideUrl = new URL(url)
  guideUrl.searchParams.set('guide', '')
  await gd.goto(guideUrl.href)
  const dialog = gd.locator('dialog[data-guide]')
  await dialog.waitFor()
  check(!new URL(gd.url()).searchParams.has('guide'), '?guide opens the guided trace, and leaves the URL')
  await trySample(dialog)
  await gd.locator('dialog[data-guide="look"]').waitFor()
  const stepFocus = () => gd.evaluate(() => (document.activeElement?.matches('[data-guide-body] h3, #guide-title') ? document.activeElement.textContent : null))
  check(!!(await stepFocus()), `after a sample, focus moves to the next step's heading (${await stepFocus()})`)
  await gd.waitForFunction(() => document.querySelectorAll('[data-look] img').length >= 4, null, { timeout: 30_000 })
  check((await dialog.getByRole('radio', { name: /Flat colors/ }).getAttribute('aria-checked')) === 'true', 'each look is traced to pick from, and the sample starts on Flat colors (its best guess)')
  const swapped = await gd
    .waitForFunction(() => document.querySelector('[data-look="logo"]')?.getAttribute('data-look-quality') === 'full', null, { timeout: 60_000 })
    .then(() => true, () => false)
  check(swapped, 'the best guess’s card swaps in its full-size trace')
  const fullCards = () => gd.locator('[data-look-quality="full"]').evaluateAll((els) => els.map((e) => e.dataset.look).join())
  check((await fullCards()) === 'logo', `only the picked look is traced in full (${await fullCards()})`)
  await dialog.locator('[data-look="photo"]').click()
  await gd.waitForFunction(() => document.querySelector('[data-look="photo"]')?.dataset.lookQuality === 'full', null, { timeout: 60_000 })
  check((await fullCards()) === 'logo,photo', `another card picked sharpens too, and the first keeps its full trace (${await fullCards()})`)
  await retrace(gd, () => dialog.locator('[data-look="logo"]').click())
  await dialog.getByRole('button', { name: 'Next: tidy it up' }).click()
  await traced(gd)
  {
    const split = dialog.locator('[data-guide-split]')
    const box = await split.locator('xpath=..').boundingBox()
    const grip = await split.locator('div').nth(1).boundingBox()
    const mid = grip.y + grip.height / 2 - (box.y + box.height / 2)
    await gd.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await gd.mouse.down()
    await gd.mouse.move(box.x + box.width * 0.25, grip.y + grip.height / 2, { steps: 4 })
    await gd.mouse.up()
    const now = Number(await split.getAttribute('aria-valuenow'))
    check(Math.abs(mid) < 2 && Math.abs(now - 25) <= 2, `the compare grip sits in the middle of the image (${mid.toFixed(1)} px off) and dragging it moves the split (${now}%)`)
  }
  // The Colors stepper starts on the colors the trace found (at most Logo's 8), not the cap.
  const colorsShown = async () => Number(await dialog.getByRole('slider', { name: 'Colors' }).inputValue())
  // The count the trace found, once the trace on screen matches the settings.
  const fills = async () => Number(await gd.locator('dialog [data-guide-found]').getAttribute('data-guide-found'))
  await gd.locator('dialog [data-guide-found]').waitFor()
  await gd.waitForTimeout(1500)
  const startAt = await colorsShown()
  const found = await fills()
  check(startAt === Math.min(8, found), `the Colors stepper starts on the ${found} colors the trace found (shows ${startAt}), not Logo's cap of 8`)
  await retrace(gd, () => dialog.getByRole('button', { name: 'More colors' }).click())
  check((await colorsShown()) === startAt + 1, `Tidy up re-traces as its choices change (${startAt} colors → ${startAt + 1})`)
  {
    const on = async (name) => dialog.getByRole('switch', { name }).isChecked()
    check((await on(/Remove blur/)) && (await on(/Keep painted outlines/)) && (await on(/Set text in a font/)), 'the guide starts with Remove blur, Keep painted outlines and Set text in a font on')
  }
  {
    // 2× is always offered, and says why when it can't apply; the background toggle is the same one in every look.
    const finer = dialog.getByRole('switch', { name: /Trace at 2×/ })
    const why = await finer.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby'))?.textContent ?? '')
    check((await finer.count()) === 1 && ((await finer.isDisabled()) ? /Not for this image/.test(why) : !/Not for this image/.test(why)), `Tidy up offers Trace at 2×, with a note when it doesn’t apply (${(await finer.isDisabled()) ? 'off: ' + why : 'on offer'})`)
    const cut = dialog.getByRole('switch', { name: /Remove the background/ })
    check((await cut.count()) === 1 && !(await cut.isChecked()) && (await dialog.getByRole('switch', { name: /Ignore holes/ }).count()) === 0, 'Tidy up offers Remove the background, with Ignore holes only once it’s on')
    const beside = await dialog.locator('[data-guide-working]').evaluate((el) => el.parentElement?.querySelector('h3')?.textContent ?? '')
    check(beside === 'Tidy it up', 'what’s running shows beside the Tidy it up heading, not over the image')
  }
  await retrace(gd, () => dialog.getByRole('switch', { name: /Keep painted outlines/ }).uncheck())
  await dialog.getByRole('button', { name: 'Next: finish' }).click()
  await dialog.getByRole('radio', { name: 'Sticker' }).click()
  await dialog.getByRole('switch', { name: /Add a cut line/ }).check()
  await gd.waitForFunction(() => !document.querySelector('dialog[data-guide] button:disabled'), null, { timeout: 30_000 })
  const [dl] = await Promise.all([gd.waitForEvent('download'), dialog.getByRole('button', { name: 'Download SVG' }).click()])
  const svg = readFileSync(await dl.path(), 'utf8')
  check(svg.includes('sticker-backing') && svg.includes('cut-line'), 'the guide downloads a sticker with its backing and cut line')
  await dialog.getByRole('button', { name: 'Open in the full app' }).click()
  await openRow(gd, 'sticker')
  check((await dialog.count()) === 0 && (await gd.getByRole('switch', { name: /^Sticker/ }).isChecked()), 'Open in the full app closes it, with the sticker on in the panel')
  await setMode(gd, 'Trace')
  await openRow(gd, 'prepare')
  check(!(await gd.getByRole('checkbox', { name: /Keep painted outlines/ }).isChecked()), 'Keep painted outlines, turned off in Tidy up, is off in the full app')
  // Don't guide me next time keeps ?guide shut.
  // The panel is scrolled down to the export column: click it where it is.
  await openRow(gd, 'type')
  await gd.locator('[data-section="what-is-it"] [data-guide-me]').evaluate((b) => b.click())
  await dialog.getByRole('button', { name: '← Back' }).click()
  await dialog.getByLabel('Don’t guide me next time').check()
  await dialog.getByRole('button', { name: 'Close the guide' }).click()
  await dialog.waitFor({ state: 'detached' })
  await gd.waitForTimeout(100)
  check(await gd.evaluate(() => document.activeElement !== document.body), 'closing the guide gives focus back to the page’s controls, not the page itself')
  await gd.goto(guideUrl.href)
  await traced(gd)
  check((await dialog.count()) === 0, 'Don’t guide me next time keeps the landing page’s link from opening it again')
  // A use-case page's link (lib/uses.ts) opens the guide set up for its job, even so: it's what the link is for.
  const plotterUrl = new URL(url)
  plotterUrl.searchParams.set('guide', 'plotter')
  await gd.goto(plotterUrl.href)
  await dialog.waitFor()
  check((await dialog.locator('[data-guide-use="plotter"]').count()) === 1, '?guide=plotter opens the guide set up for a pen plotter, after Don’t guide me next time too')
  check((await dialog.getByRole('heading', { name: 'Start with an image' }).count()) === 1, 'and starts on a new image, not the last session')
  await trySample(dialog)
  const single = dialog.locator('[data-look="centerline"]')
  await gd.waitForFunction(() => document.querySelector('[data-look="centerline"]')?.getAttribute('aria-checked') === 'true', null, { timeout: 30_000 }).catch(() => {})
  check((await single.getAttribute('aria-checked')) === 'true' && (await single.innerText()).includes('Best for a plotter'), 'the image starts on Single-line strokes, marked best for a plotter')
  await dialog.getByRole('button', { name: 'Next: tidy it up' }).click()
  await traced(gd)
  await dialog.getByRole('button', { name: 'Next: finish' }).click()
  await gd.waitForFunction(() => !document.querySelector('dialog[data-guide] button:disabled'), null, { timeout: 30_000 })
  const [dxf] = await Promise.all([gd.waitForEvent('download'), dialog.locator('[data-guide-download="dxf"]').click()])
  check(readFileSync(await dxf.path(), 'utf8').includes('ENTITIES'), 'and its Finish offers a DXF download')
  await gd.close()
}

// ---- Target size: search the settings for a file that fits -------------------
{
  const ts = await newPage({ width: 1440, height: 900 })
  await ts.goto(url)
  await trySample(ts)
  await traced(ts)
  const sizeNow = async () => {
    await ts.getByText(/Traced in [\d,]+ ms$/).waitFor()
    const t = await ts.locator('[data-stat="size"]').innerText()
    return parseFloat(t) * (/KB/.test(t) ? 1024 : 1)
  }
  await ts.waitForTimeout(800) // the size shown is the optimised file's, worked out just after the trace
  const before = await sizeNow()
  const target = Math.floor((before * 0.92) / 102.4) / 10 // a little under the current size, in KB
  await openRow(ts, 'adjust')
  await ts.getByLabel('Target size in KB').fill(String(target))
  await ts.getByRole('button', { name: 'Find settings' }).click()
  const result = ts.locator('[data-size-result]')
  await result.waitFor({ timeout: 60_000 })
  const text = await result.innerText()
  check(/\(from [\d.]+ KB\)/.test(text), `Target size finds settings under ${target} KB (“${text.split('\n')[0]}”)`)
  await retrace(ts, () => ts.getByRole('button', { name: 'Use these settings' }).click())
  await ts.waitForTimeout(800)
  const after = await sizeNow()
  check(after <= target * 1024 + 51, `and using them gives that size (${(before / 1024).toFixed(1)} → ${(after / 1024).toFixed(1)} KB)`)
  await ts.close()
}

// ---- Symmetry: detected, offered, enforced ---------------------------------
{
  const sym = await newPage({ width: 1440, height: 900 })
  await sym.goto(url)
  const png = (file) => fixturePng(sym, file)

  await sym.locator('input[type=file]').setInputFiles({ name: 'pinwheel.png', mimeType: 'image/png', buffer: Buffer.from(await png('pinwheel.svg'), 'base64') })
  await traced(sym)
  await setMode(sym, 'Edit')
  await sym.getByRole('radio', { name: 'Mirror' }).click()
  const note = sym.locator('[data-detected]')
  await note.waitFor({ timeout: 15000 })
  check(/repeats 5 times/.test(await note.innerText()), `a five-fold mark is detected as one (“${(await note.innerText()).trim()}”)`)
  check((await sym.getByRole('radio', { name: 'Turn' }).getAttribute('aria-checked')) === 'true', 'the detected turn is set up in the Mirror tool')
  await shot(sym, '07s-turn-detected')
  const svgBefore = await exportSvg(sym)
  await sym.getByRole('button', { name: 'Repeat the top slice 5 times' }).click()
  await sym.getByRole('radio', { name: 'Select', exact: true, checked: true }).waitFor({ timeout: 15000 })
  const svgAfter = await exportSvg(sym)
  check(svgAfter !== svgBefore && (svgAfter.match(/<path\b/g) ?? []).length >= 2, 'repeating the slice replaces the drawing with turned copies')
  await shot(sym, '07t-turned')

  // A mirror-symmetric mark: the detected axis, and a way back to it after moving it.
  const emblem = Buffer.from(await png('emblem.svg'), 'base64')
  await sym.locator('input[type=file]').setInputFiles({ name: 'emblem.png', mimeType: 'image/png', buffer: emblem })
  const discard = sym.getByRole('button', { name: /Discard/ })
  if (await discard.isVisible().catch(() => false)) await discard.click()
  // The new image opens in Trace: wait for it, not for the last image's trace line.
  await sym.locator('[data-pick="Mode"][data-value="trace"]').waitFor()
  await traced(sym)
  await setMode(sym, 'Edit')
  await sym.getByRole('radio', { name: 'Mirror' }).click()
  const found = sym.locator('[data-detected]', { hasText: 'vertical axis' })
  await found.waitFor({ timeout: 15000 })
  // The trace may be upscaled, so the middle is half the traced width, not 240.
  const at = Number(/x = ([\d.]+)/.exec(await found.innerText())[1])
  const middle = Number(await sym.locator('#axis-pos').getAttribute('max')) / 2
  check(Math.abs(at - middle) <= 1, `a mirror-symmetric mark is detected as one, at its middle (x = ${at} of ${middle * 2})`)
  await sym.locator('#axis-pos').fill('100')
  await sym.getByRole('button', { name: 'Use this axis' }).click()
  check(Number(await sym.locator('#axis-pos').inputValue()) === at, `Use this axis puts the detected axis back (${await sym.locator('#axis-pos').inputValue()})`)
  await sym.close()
}
