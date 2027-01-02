/** The editor part, fifth: clip masks. Run by verify.mjs. */
import { readFile } from 'node:fs/promises'
import { check, MOD, newPage, openRow, pointOn, shot } from './kit.mjs'
import { url } from './args.mjs'

/** The shapes drawn, not the clips they're drawn in. */
const DRAWN = 'svg[aria-label="Traced SVG"] path:not(clipPath *)'

{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#eeeeee"/><rect x="20" y="20" width="60" height="60" fill="#d03030"/><rect x="60" y="20" width="60" height="60" fill="#3050d0"/><circle cx="70" cy="50" r="20" fill="#208040"/></svg>'
  await page.locator('input[type=file]').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await page.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const drawing = page.locator('svg[aria-label="Traced SVG"]')
  const until = async (read, ok) => {
    let v = await read()
    for (let n = 0; n < 50 && !ok(v); n++) {
      await page.waitForTimeout(100)
      v = await read()
    }
    return v
  }
  const at = async (x, y) => {
    const b = await drawing.boundingBox()
    return [b.x + (x / 200) * b.width, b.y + (y / 100) * b.height]
  }
  let was = ''
  await until(async () => JSON.stringify(await drawing.boundingBox()), (v) => v === was || ((was = v), false))
  const shapes = () => page.locator(DRAWN).count()
  const clips = () => drawing.locator('clipPath').count()
  const boxed = () => page.locator('[data-selection-box] > rect').first().evaluate((e) => ['x', 'y', 'width', 'height'].map((k) => Math.round(Number(e.getAttribute(k)))).join())
  await page.keyboard.press('v')
  await page.mouse.click(...(await at(30, 30)))
  await page.keyboard.down('Shift')
  await page.mouse.click(...(await at(110, 30)))
  await page.mouse.click(...(await at(70, 50)))
  await page.keyboard.up('Shift')
  const use = page.getByRole('button', { name: 'Use top as mask' })
  await use.hover()
  check((await until(clips, (n) => n === 1)) === 1 && (await shapes()) === 3, 'pointing at Use top as mask shows what it does')
  await use.click()
  const release = page.getByRole('button', { name: 'Release mask' })
  await until(() => release.getAttribute('aria-disabled'), (v) => v === null)
  // Past the moment a preview takes to show: the other button's must not.
  const focused = () => page.evaluate(() => document.activeElement?.textContent)
  await page.waitForTimeout(500)
  check((await clips()) === 1 && (await shapes()) === 3 && (await focused()) === 'Use top as mask', `the top shape crops the others and is no longer drawn (${await clips()} clip, ${await shapes()} shapes, focus on ${await focused()})`)
  await release.focus()
  await page.keyboard.press('Enter')
  await until(shapes, (n) => n === 4)
  await page.waitForTimeout(500)
  check((await clips()) === 0 && (await shapes()) === 4 && (await focused()) === 'Release mask', `Release mask, from the keyboard, draws it again (${await clips()} clips, ${await shapes()} shapes, focus on ${await focused()})`)
  await page.keyboard.press(`${MOD}+z`)
  await until(clips, (n) => n === 1)
  check((await boxed()) === '50,30,40,40', `the selection's box is round what shows (${await boxed()})`)
  await shot(page, 'clip-mask')
  // What's cropped away isn't there to click; what shows picks the group.
  await page.mouse.click(...(await at(30, 30)))
  const missed = await page.locator('[data-selection-box]').getAttribute('data-selection-box').catch(() => null)
  await page.mouse.click(...(await at(65, 50)))
  const hit = await until(() => page.locator('[data-selection-box]').getAttribute('data-selection-box').catch(() => null), (v) => v === '3')
  check(missed !== '3' && hit === '3', `a click on a cropped part goes to what's under it, on a part that shows picks the group (${missed}, ${hit})`)
  // Dragged, mask and contents go together.
  const [x, y] = await at(65, 50)
  const [x2, y2] = await at(95, 50)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move((x + x2) / 2, y2, { steps: 3 })
  await page.mouse.move(x2, y2, { steps: 3 })
  const during = await drawing.locator('clipPath path').evaluate((e) => Math.round(e.getBBox().x))
  await page.mouse.up()
  const after = await until(() => drawing.locator('clipPath path').evaluate((e) => Math.round(e.getBBox().x)), (v) => v === during)
  check(Math.abs(during - 80) < 4 && after === during, `a drag carries the mask along (${during}, ${after})`)
  await page.keyboard.press(`${MOD}+z`)
  // The mask alone, from Layers, moves under the same artwork.
  await openRow(page, 'shapes')
  await page.getByRole('button', { name: /^Open Group/ }).first().click()
  await page.locator('[data-row-name]', { hasText: 'Clip mask' }).click()
  const red = await page.locator(DRAWN).nth(1).getAttribute('d')
  await page.evaluate(() => document.activeElement?.blur())
  await page.keyboard.press('Shift+ArrowRight')
  const nudged = await until(() => drawing.locator('clipPath path').evaluate((e) => Math.round(e.getBBox().x)), (v) => v === 60)
  check(nudged === 60 && (await page.locator(DRAWN).nth(1).getAttribute('d')) === red, `picked in Layers, the mask moves on its own (${nudged})`)
  await page.keyboard.press(`${MOD}+z`)
  // Files have the cropped shapes, with no clip path for a cutting machine to skip.
  await page.keyboard.press('Escape')
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), page.getByRole('button', { name: 'Download SVG' }).first().click()])
  const text = await readFile(await download.path(), 'utf8')
  check(!text.includes('clipPath') && (text.match(/<path/g) ?? []).length >= 2, `a downloaded SVG has the shapes cropped (${text.length} characters)`)
  // Kept through a reload.
  await page.reload()
  check((await until(clips, (n) => n === 1)) === 1 && (await shapes()) === 3, 'a reload keeps the mask')
  await page.close()

  // An opened file's own clip path is a mask that can be released.
  const second = await newPage({ width: 1440, height: 900 })
  await second.goto(url)
  const clipped = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><defs><clipPath id="c"><circle cx="70" cy="50" r="20"/></clipPath></defs><rect width="200" height="100" fill="#eeeeee"/><g clip-path="url(#c)"><rect x="20" y="20" width="60" height="60" fill="#d03030"/><rect x="60" y="20" width="60" height="60" fill="#3050d0"/></g></svg>'
  await second.locator('input[type=file]').setInputFiles({ name: 'clipped.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(clipped) })
  await second.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const count = () => second.locator(DRAWN).count()
  check((await count()) === 3 && (await second.locator('svg[aria-label="Traced SVG"] clipPath').count()) === 1, 'an opened SVG keeps its clip path')
  await second.keyboard.press('v')
  await second.waitForTimeout(600)
  const on = await pointOn(second, await second.locator('path[data-path-id]').nth(1).getAttribute('data-path-id'))
  await second.mouse.click(on.x, on.y, { button: 'right' })
  await second.locator('[data-menu-item="Release mask"]').click({ timeout: 5_000 })
  await second.waitForFunction(() => !document.querySelector('svg[aria-label="Traced SVG"] clipPath'), null, { timeout: 5_000 }).catch(() => {})
  check((await count()) === 4, `Release mask in the right-click menu shows it all, and the mask as a shape (${await count()})`)
  await second.close()
}
