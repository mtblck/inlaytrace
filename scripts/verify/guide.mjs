/** The guide part: arriving from the site (?guide), target size and symmetry. Run by verify.mjs. */
import { readFileSync } from 'node:fs'
import { asymmetry, check, exportSvg, fixturePng, newPage, openRow, retrace, setMode, shot, traced, trySample } from './kit.mjs'
import { url } from './args.mjs'

// ---- Arriving from the site: no walk-through, the app's own steps with tips --------------
{
  const gd = await newPage({ width: 1440, height: 900 })
  const guideUrl = new URL(url)
  guideUrl.searchParams.set('guide', '')
  await gd.goto(guideUrl.href)
  await gd.locator('[data-steps-hint]').waitFor()
  check(!new URL(gd.url()).searchParams.has('guide') && (await gd.locator('dialog[open]').count()) === 0, '?guide opens the app itself, with no window over it, and leaves the URL')
  // An image opened after arriving starts with the settings that make the best artwork (lib/guide arrivalSettings).
  await gd.locator('input[type=file]').first().setInputFiles('apps/app/public/samples/blue-jay.webp')
  await traced(gd)
  const tip = gd.locator('[data-tip="trace"]')
  await tip.waitFor()
  check((await tip.innerText()).includes('Best guess'), 'Look shows its first-run tip about the tiles')
  await openRow(gd, 'prepare')
  check((await gd.getByRole('checkbox', { name: /Remove blur/ }).isChecked()) && (await gd.getByRole('checkbox', { name: /Keep painted outlines/ }).isChecked()) && !(await gd.getByRole('checkbox', { name: /Recognize text|Set text in a font/ }).first().isChecked()), 'an image opened from the site starts with Remove blur and Keep painted outlines on, and text off')
  await tip.locator('[data-tip-close]').click()
  check((await tip.count()) === 0, 'Got it closes the tip')
  await gd.locator('[data-step-next="sticker"]').click()
  const makeTip = gd.locator('[data-tip="sticker"]')
  await makeTip.waitFor()
  check((await makeTip.innerText()).includes('Download'), 'Make shows its own tip on the first visit')
  await gd.locator('[data-step-back="trace"]').click()
  await gd.locator('[data-step-next="sticker"]').click()
  check((await gd.locator('[data-tip]').count()) === 0, 'and neither tip comes back once seen')
  await gd.reload()
  await traced(gd)
  check((await gd.locator('[data-tip]').count()) === 0, 'nor after a reload')
  // A use-case page's link (lib/uses.ts) sets up its job: the look, the Make card and what Download saves.
  const plotterUrl = new URL(url)
  plotterUrl.searchParams.set('guide', 'plotter')
  await gd.goto(plotterUrl.href)
  await gd.locator('[data-steps-hint]').waitFor()
  check((await gd.locator('[data-steps-hint]').count()) === 1, '?guide=plotter starts on a new image, not the last session')
  await gd.locator('input[type=file]').first().setInputFiles('apps/app/public/samples/blue-jay.webp')
  await traced(gd)
  check((await gd.locator('[data-use="plotter"]').count()) === 1, 'the panel says what it set up for')
  const single = gd.locator('[data-look="centerline"]')
  await gd.waitForFunction(() => document.querySelector('[data-look="centerline"]')?.getAttribute('aria-checked') === 'true', null, { timeout: 30_000 }).catch(() => {})
  check((await single.getAttribute('aria-checked')) === 'true' && /best guess/.test((await single.getAttribute('aria-label')) ?? ''), 'the image starts on Single-line strokes, marked as the best guess')
  const download = gd.locator('header [data-download]').first()
  check((await download.getAttribute('data-download')) === 'plotter' && (await download.innerText()) === 'Download DXF', 'Make starts on Pen plotter: Download saves a DXF')
  const [dxf] = await Promise.all([gd.waitForEvent('download'), download.click()])
  check(readFileSync(await dxf.path(), 'utf8').includes('ENTITIES'), 'and it does')
  // A sticker job opens with the sticker on, as its card.
  const stickerUrl = new URL(url)
  stickerUrl.searchParams.set('guide', 'sticker')
  await gd.goto(stickerUrl.href)
  await gd.locator('input[type=file]').first().setInputFiles('apps/app/public/samples/blue-jay.webp')
  await traced(gd)
  await gd.locator('[data-step-next="sticker"]').click()
  await gd.locator('[data-row="sticker"]').waitFor()
  check(!(await gd.getByRole('button', { name: 'Undo' }).isEnabled()), 'the sticker comes with the image: nothing to undo yet')
  const svg = await exportSvg(gd)
  check((await gd.locator('[data-make-card="sticker"]').getAttribute('aria-checked')) === 'true' && svg.includes('sticker-backing') && svg.includes('cut-line'), '?guide=sticker opens on the Sticker card, and downloads a sticker with its backing and cut line')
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
  // It turns exactly, so the trace is made exact by itself; kept as drawn here, so the Mirror tool's own turn is what's checked.
  const turned = sym.locator('[data-symmetry-notice="applied"]')
  await turned.waitFor({ timeout: 15000 })
  check(/the top slice is repeated 5 times/.test(await turned.innerText()), `a five-fold mark is made symmetrical by itself (“${(await turned.innerText()).split('Keep')[0].trim()}”)`)
  await sym.getByRole('button', { name: 'Keep it as drawn' }).click()
  await turned.waitFor({ state: 'detached' })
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
  await sym.locator('[data-step-bar="trace"]').waitFor()
  await traced(sym)
  // All of it mirrors: the trace is made exact by itself, and the canvas says so.
  const made = sym.locator('[data-symmetry-notice="applied"]')
  await made.waitFor({ timeout: 15000 })
  const exact = await asymmetry(sym, await exportSvg(sym))
  check(exact < 0.5, `a symmetrical mark is made exactly symmetrical by itself (${exact.toFixed(2)}% of pixels differ; “${(await made.innerText()).split('\n')[0]}”)`)
  await shot(sym, '07u-made-symmetric')
  await sym.getByRole('button', { name: 'Keep it as drawn' }).click()
  await made.waitFor({ state: 'detached' })
  const drawn = await asymmetry(sym, await exportSvg(sym))
  check(drawn > exact, `Keep it as drawn puts the trace back (${drawn.toFixed(2)}% of pixels differ)`)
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
