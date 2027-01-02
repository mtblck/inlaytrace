/** The editor part, fourth: the Text tool. Run by verify.mjs. */
import { check, MOD, newPage, openRow, pointOn, shot, svgOpened, VECTOR } from './kit.mjs'
import { url } from './args.mjs'

{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><rect width="240" height="120" fill="#eeeeee"/></svg>'
  await page.locator('input[type=file]').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(page)
  const drawing = page.locator('svg[aria-label="Traced SVG"]')
  const last = page.locator(VECTOR).last()
  const box = () => last.evaluate((e) => ((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }))(e.getBBox()))
  /** What `read` gives once `ok` likes it, or after a few seconds. */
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
    return [b.x + (x / 240) * b.width, b.y + (y / 120) * b.height]
  }
  await page.keyboard.press('t')
  await page.locator('[data-text-tool]').waitFor()
  // The sheet opens at the drawing's final size: wait for it to hold still.
  let was = ''
  await until(async () => JSON.stringify(await drawing.boundingBox()), (v) => v === was || ((was = v), false))
  await page.mouse.click(...(await at(40, 60)))
  const words = page.locator('[data-text-words]')
  await words.waitFor({ timeout: 10_000 })
  const first = await box()
  check(Math.abs(first.x - 40) < 3 && Math.abs(first.y + first.h - 60) < 2, `a click starts text there (${JSON.stringify(first)})`)
  check(await until(() => words.evaluate((e) => e === document.activeElement && e.selectionEnd - e.selectionStart), (n) => n === 4) === 4, 'its words are selected, ready to type over')
  await page.keyboard.type('Hello, world')
  const typed = await until(box, (b) => b.w > first.w * 2)
  check(typed.w > first.w * 2, `typing sets it again (${first.w.toFixed(1)} to ${typed.w.toFixed(1)} wide)`)
  const d = await last.getAttribute('d')
  await page.locator('[data-text-font]').selectOption('Pacifico')
  check((await until(() => last.getAttribute('d'), (v) => v !== d)) !== d, 'another font draws it in that font')
  check(await page.locator('[data-text-weight]').isDisabled(), 'a font with one weight offers no other')
  const arrow = await page.locator('[data-text-font]').evaluate((e) => ((c) => ({ own: c.appearance === 'none' && c.backgroundImage.startsWith('url('), room: parseFloat(c.paddingRight) }))(getComputedStyle(e)))
  check(arrow.own && arrow.room >= 28, `a dropdown's arrow is drawn in from its edge, with room kept for it (${JSON.stringify(arrow)})`)
  await shot(page, 'text')
  // Moved with the arrows, it can still be typed in where it is.
  const before = await box()
  await page.locator('[data-text-fields] h2, [data-section="text"] h2').first().click()
  await page.locator('[data-draw-target], svg[aria-label="Traced SVG"]').first().evaluate(() => document.activeElement?.blur())
  await page.keyboard.press('Shift+ArrowDown')
  const moved = await until(box, (b) => b.y > before.y + 1)
  const on = await pointOn(page, await page.locator('path[data-path-id]').last().getAttribute('data-path-id'))
  await page.mouse.dblclick(on.x, on.y)
  await until(() => words.evaluate((e) => e === document.activeElement), Boolean)
  await page.keyboard.insertText('Hi')
  const again = await until(box, (b) => b.w < moved.w / 2)
  check(moved.y > before.y + 1 && again.w < moved.w / 2 && Math.abs(again.x - moved.x) < 4, `moved, a double-click types in it again, in its new place (${JSON.stringify({ before, moved, again })})`)
  // With another row of the panel open, typing in it brings its fields back.
  await words.evaluate((e) => e.blur())
  await openRow(page, 'shapes')
  const hidden = !(await words.isVisible())
  const there = await pointOn(page, await page.locator('path[data-path-id]').last().getAttribute('data-path-id'))
  await page.mouse.dblclick(there.x, there.y)
  check(hidden && (await until(() => words.evaluate((e) => e === document.activeElement), Boolean)) && (await words.isVisible()), 'a double-click opens its fields over another row')
  // Reshaped, it's a plain shape.
  await words.evaluate((e) => e.blur())
  const ink = await pointOn(page, await page.locator('path[data-path-id]').last().getAttribute('data-path-id'))
  await page.keyboard.press('a')
  await page.mouse.click(ink.x, ink.y)
  await page.locator('[data-node]').first().waitFor({ timeout: 5_000 })
  await page.keyboard.press(']')
  await page.locator('[data-node-selected]').first().waitFor({ timeout: 5_000 })
  const whole = await last.getAttribute('d')
  await page.keyboard.press('ArrowRight')
  check((await until(() => last.getAttribute('d'), (v) => v !== whole)) !== whole, 'Direct select moves a letter’s node')
  await page.keyboard.press('v')
  check((await until(() => page.locator('[data-text-fields]').count(), (n) => n === 0)) === 0, 'with a node moved, it is a plain shape')
  await page.keyboard.press(`${MOD}+z`)
  check((await until(() => page.locator('[data-text-fields]').count(), (n) => n === 1)) === 1, 'and Undo makes it text again')
  // Without a mouse: Space puts a text at the crosshair.
  const count = await page.locator(VECTOR).count()
  await page.keyboard.press('t')
  await page.locator('[data-draw-target]').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  check((await until(() => words.evaluateAll((e) => e[0] === document.activeElement && !!e[0]), Boolean)) && (await page.locator(VECTOR).count()) === count + 1, 'Space on the crosshair puts one there and takes its words')
  await page.close()

  // On a phone, the words are in view above the dock.
  const phone = await newPage({ width: 390, height: 844 }, 'light', { hasTouch: true, isMobile: true })
  await phone.goto(url)
  await phone.locator('input[type=file]').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(phone)
  await phone.locator('[data-dock-slot=draw]').click()
  await phone.locator('[data-dock-list=draw]').getByRole('menuitemradio', { name: 'Text' }).click()
  const sheet = await phone.locator('svg[aria-label="Traced SVG"]').boundingBox()
  await phone.touchscreen.tap(sheet.x + sheet.width / 4, sheet.y + sheet.height / 2)
  await phone.locator('[data-text-words]').waitFor({ timeout: 10_000 })
  await phone.waitForTimeout(600)
  const [field, dock] = [await phone.locator('[data-text-words]').boundingBox(), await phone.locator('[data-dock]').boundingBox()]
  const [heading, bar] = [await phone.locator('[data-section="text"] h2').boundingBox(), await phone.locator('[data-export-bar]').boundingBox()]
  check(heading.y >= bar.y + bar.height && field.y + field.height <= dock.y, `on a phone, the words and their heading are between the panel's bar and the dock (${[bar.y + bar.height, heading.y, field.y + field.height, dock.y].map(Math.round).join()})`)
  await shot(phone, 'text-phone')
  await phone.close()
}
