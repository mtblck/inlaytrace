/** The editor part, fourth: the Text tool and Type on a path. Run by verify.mjs. */
import { check, MOD, newPage, openRow, pickTool, pointOn, shot, svgOpened, VECTOR } from './kit.mjs'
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

// ---- Type on a path ----
{
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><rect width="240" height="120" fill="#eeeeee"/><circle cx="60" cy="60" r="36" fill="#2060c0"/><path d="M130 80C160 20 200 20 230 80" fill="none" stroke="#b03030" stroke-width="2"/></svg>'
  const open = async (page) => {
    await page.goto(url)
    await page.locator('input[type=file]').setInputFiles({ name: 'badge.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
    await svgOpened(page)
    const drawing = page.locator('svg[aria-label="Traced SVG"]')
    const until = async (read, ok) => {
      let v = await read()
      for (let n = 0; n < 50 && !ok(v); n++) {
        await page.waitForTimeout(100)
        v = await read()
      }
      return v
    }
    let was = ''
    const still = () => until(async () => JSON.stringify(await drawing.boundingBox()), (v) => v === was || ((was = v), false))
    const at = async (x, y) => ((b) => [b.x + (x / 240) * b.width, b.y + (y / 120) * b.height])(await drawing.boundingBox())
    const d = () => page.locator(VECTOR).last().getAttribute('d')
    /** How near to and how far from the circle's middle the last shape's nodes are. */
    const ring = async () => {
      const r = [...(await d()).replace(/[CQ]/g, 'L').matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => Math.hypot(m[1] - 60, m[2] - 60))
      return [Math.min(...r), Math.max(...r)]
    }
    return { until, still, at, d, ring, words: page.locator('[data-text-words]'), handle: page.locator('[data-text-handle]') }
  }
  const page = await newPage({ width: 1440, height: 900 })
  const { until, still, at, d, ring, words, handle } = await open(page)
  const circle = await page.locator(VECTOR).nth(1).getAttribute('d')
  await pickTool(page, 'Type on a path')
  await page.locator('[data-text-path-tool]').waitFor()
  await still()
  await page.mouse.click(...(await at(60, 60)))
  check(/^No line or edge there/.test(await until(() => page.locator('[data-text-path-note]').textContent(), Boolean)), 'Type on a path says when there is no line where you click')
  await page.mouse.move(...(await at(60, 24)))
  check((await until(() => page.locator('[data-path-caret]').count(), (n) => n === 1)) === 1, 'over a shape’s edge, a caret shows where the words would start')
  await shot(page, 'text-path-caret')
  await page.mouse.click(...(await at(60, 24)))
  await words.waitFor({ timeout: 10_000 })
  await until(() => words.evaluate((e) => e === document.activeElement), Boolean)
  const first = await d()
  await page.keyboard.type('round and round')
  await until(d, (v) => v.length > first.length * 2)
  await page.waitForTimeout(150)
  const outside = await ring()
  check(outside[0] > 36 && outside[1] > 40, `words go round the outside of a circle (${outside.map((v) => v.toFixed(1)).join(' to ')} from its middle, its edge at 36)`)
  check((await page.locator(VECTOR).nth(1).getAttribute('d')) === circle, 'and the circle stays as it is')
  await shot(page, 'text-path')
  // The handle slides them: a quarter of the way round in one drag, and one undo.
  const before = await d()
  const grip = await page.locator('[data-text-grip]').boundingBox()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  const [cx, cy] = await at(60, 60)
  const r = cy - (grip.y + grip.height / 2)
  for (let k = 1; k <= 12; k++) await page.mouse.move(cx + r * Math.sin((k * Math.PI) / 24), cy - r * Math.cos((k * Math.PI) / 24))
  await shot(page, 'text-path-slide')
  await page.mouse.up()
  const now = await until(() => handle.getAttribute('aria-valuenow'), (v) => v === '0' || v === '100')
  await until(d, (v) => v !== before)
  check(['0', '100'].includes(now) && (await d()) !== before, `dragged by their handle, they slide round it (to ${now}%)`)
  await page.waitForTimeout(300)
  await page.keyboard.press(`${MOD}+z`)
  check((await until(d, (v) => v === before)) === before, 'and one Undo brings them back')
  // Let go of in the middle of a quick drag, they stay where they were let go.
  {
    const g = await page.locator('[data-text-grip]').boundingBox()
    const off = Math.hypot(g.x + g.width / 2 - cx, g.y + g.height / 2 - cy)
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
    await page.mouse.down()
    for (let k = 1; k <= 40; k++) await page.mouse.move(cx + off * Math.sin((k * Math.PI) / 60), cy - off * Math.cos((k * Math.PI) / 60))
    await page.mouse.up()
    await page.waitForTimeout(500)
    const e = await page.locator('[data-text-grip]').boundingBox()
    const turn = (Math.atan2(e.x + e.width / 2 - cx, cy - e.y - e.height / 2) * 180) / Math.PI
    check(Math.abs(turn - 120) < 2, `let go of at 120°, they stay at ${turn.toFixed(1)}°`)
    await page.keyboard.press(`${MOD}+z`)
    await until(d, (v) => v === before)
  }
  // Flipped, they run inside; moved, they're still words on their path.
  await page.locator('[data-text-along]').getByRole('button').click()
  const inside = await until(ring, ([, max]) => max < 36)
  check(inside[1] < 36, `flipped, they run inside it (${inside.map((v) => v.toFixed(1)).join(' to ')})`)
  await shot(page, 'text-path-flipped')
  await handle.focus()
  await page.keyboard.press('Enter')
  check((await until(ring, ([min]) => min > 36))[0] > 36, 'Enter on the handle puts them back outside')
  const edge = await d()
  await page.keyboard.press('ArrowRight')
  check((await until(d, (v) => v !== edge)) !== edge, 'and the arrow keys slide them')
  // By keyboard, along a line: the crosshair starts in the middle.
  const count = await page.locator(VECTOR).count()
  await pickTool(page, 'Type on a path')
  await page.locator('[data-draw-target]').focus()
  const cross = async () => (await page.locator('[data-crosshair]').getAttribute('data-crosshair')).split(',').map(Number)
  await page.keyboard.press('ArrowRight')
  for (let n = 0; n < 80 && (await cross())[0] < 180; n++) await page.keyboard.press('Shift+ArrowRight')
  for (let n = 0; n < 200 && !(await page.locator('[data-path-caret]').count()); n++) await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  check((await until(() => page.locator(VECTOR).count(), (n) => n === count + 1)) === count + 1, 'Space puts words on the line under the crosshair')
  await until(() => words.evaluate((e) => e === document.activeElement), Boolean)
  const on = await page.locator(VECTOR).last().evaluate((e) => ((b) => [b.x, b.y, b.width])(e.getBBox()))
  check(on[0] > 130 && on[1] > 5 && on[1] < 60, `standing on it (${on.map(Math.round).join()})`)
  await shot(page, 'text-path-line')
  await page.close()

  const phone = await newPage({ width: 390, height: 844 }, 'light', { hasTouch: true, isMobile: true })
  const p = await open(phone)
  await phone.locator('[data-dock-slot=draw]').click()
  await phone.locator('[data-dock-list=draw]').getByRole('menuitemradio', { name: 'Type on a path' }).click()
  const bar = phone.locator('[data-tool-bar=textPath]')
  await bar.waitFor()
  await p.still()
  await shot(phone, 'text-path-phone-bar')
  await phone.touchscreen.tap(...(await p.at(60, 24)))
  await p.words.waitFor({ timeout: 10_000 })
  const around = await p.ring()
  check(around[0] > 36, `on a phone, a tap on a shape’s edge sets words along it (${around.map((v) => v.toFixed(1)).join(' to ')})`)
  await shot(phone, 'text-path-phone')
  await phone.close()
}
