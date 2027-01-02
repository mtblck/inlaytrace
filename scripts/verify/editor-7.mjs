/** The editor part, seventh: the tools Illustrator has that came after the first set (Magic wand, Scissors, Pencil, Smooth, Width, Transform again). Run by verify.mjs. */
import { check, MOD, newPage, pickTool, shot, svgOpened, VECTOR } from './kit.mjs'
import { url } from './args.mjs'

/** Open a drawing 200 by 100 and give back its places on screen. */
async function opened(page, shapes) {
  await page.goto(url)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">${shapes}</svg>`
  await page.locator('input[type=file]').setInputFiles({ name: 'tools.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(page)
  const drawing = page.locator('svg[aria-label="Traced SVG"]')
  let was = ''
  await until(async () => JSON.stringify(await drawing.boundingBox()), (v) => v === was || ((was = v), false))
  const at = async (x, y) => {
    const b = await drawing.boundingBox()
    return [b.x + (x / 200) * b.width, b.y + (y / 100) * b.height]
  }
  return { drawing, at, click: async (x, y) => page.mouse.click(...(await at(x, y))) }
}

/** Read until it's as it should be, or five seconds have gone. */
async function until(read, ok) {
  let v = await read()
  for (let n = 0; n < 50 && !ok(v); n++) {
    await new Promise((r) => setTimeout(r, 100))
    v = await read()
  }
  return v
}

// ---- Magic wand ----
{
  const reds = '<path d="M10 10H40V40H10Z" fill="#d03030"/><path d="M60 10H90V40H60Z" fill="#c83838"/><path d="M10 60H40V90H10Z" fill="#3050d0"/><path d="M60 60H90V90H60Z" fill="#902020"/>'
  const page = await newPage({ width: 1440, height: 900 })
  const { drawing, at, click } = await opened(page, reds)
  const boxed = async () => Number(await page.locator('[data-selection-box]').getAttribute('data-selection-box', { timeout: 300 }).catch(() => 0))
  await page.keyboard.press('y')
  check((await page.locator('[data-rail] [data-tool-group~="wand"]').innerText()).startsWith('Magic wand'), 'Y picks the Magic wand, in Select’s slot')
  await click(25, 25)
  check((await until(boxed, (n) => n === 2)) === 2, `a click with the wand selects both close reds, not the dark one or the blue (${await boxed()} shapes)`)
  await shot(page, 'magic-wand')
  await page.locator('[data-wand-fields] input').fill('80')
  check((await until(boxed, (n) => n === 3)) === 3, `a wider tolerance takes in the dark red too (${await boxed()} shapes)`)
  await page.keyboard.down('Shift')
  await click(25, 75)
  await page.keyboard.up('Shift')
  check((await until(boxed, (n) => n === 4)) === 4, `Shift-click adds the blue (${await boxed()} shapes)`)
  // A right-click on one of them is for the menu: the selection stays as it is.
  await page.mouse.click(...(await at(25, 25)), { button: 'right' })
  const menu = page.getByRole('menu')
  await menu.waitFor({ timeout: 5_000 }).catch(() => {})
  check((await menu.count()) === 1 && (await boxed()) === 4, `a right-click opens the menu on the whole selection (${await boxed()} shapes)`)
  await page.keyboard.press('Escape')
  await page.keyboard.down('Alt')
  await click(25, 25)
  await page.keyboard.up('Alt')
  check((await until(boxed, (n) => n === 1)) === 1, `Alt-click takes the reds out (${await boxed()} shape)`)
  await page.keyboard.press('Delete')
  check((await until(() => drawing.locator('path').count(), (n) => n === 3)) === 3, 'what the wand picked can be deleted')
  // Clicking one of several already picked picks again, rather than narrowing to that one.
  await click(25, 25)
  await until(boxed, (n) => n === 3)
  await click(75, 25)
  await page.waitForTimeout(200)
  check((await boxed()) === 3, `a click on a picked shape picks its color again (${await boxed()} shapes)`)
  await click(120, 50)
  check((await until(boxed, (n) => n === 0)) === 0, 'a click on empty canvas deselects')
  await page.close()

  const phone = await newPage({ width: 390, height: 844 }, 'light', { hasTouch: true, isMobile: true })
  const small = await opened(phone, reds)
  if ((await phone.locator('nav[data-dock]').getAttribute('data-dock')) !== 'edit') await phone.locator('[data-dock-slot=edit]').click()
  await phone.locator('[data-dock-slot=select]').click()
  await phone.locator('[data-dock-list=select]').getByRole('menuitemradio', { name: 'Magic wand' }).click()
  await phone.waitForTimeout(400)
  await phone.touchscreen.tap(...(await small.at(25, 25)))
  const on = phone.locator('[data-selection-box]')
  const tapped = await until(() => on.getAttribute('data-selection-box', { timeout: 300 }).catch(() => null), (v) => v === '2')
  await shot(phone, 'phone-magic-wand')
  await phone.locator('[data-tool-bar=wand] input').fill('0')
  const exact = await until(() => on.getAttribute('data-selection-box', { timeout: 300 }).catch(() => null), (v) => v === '1')
  check(tapped === '2' && exact === '1', `on a phone a tap picks the color, and the bar sets the tolerance (${tapped}, then ${exact})`)
  await phone.close()
}

// ---- Scissors ----
{
  const page = await newPage({ width: 1440, height: 900 })
  const { at, click } = await opened(page, '<path d="M10 20H90" fill="none" stroke="#3050d0" stroke-width="3"/><path d="M110 10H190V90H110Z" fill="#d03030"/>')
  const count = () => page.locator(VECTOR).count()
  const note = () => page.locator('[data-node-note]').innerText()
  await page.keyboard.press('c')
  check((await page.locator('[data-rail] [data-tool-group~="scissors"]').innerText()).startsWith('Scissors'), 'C picks the Scissors, in the Eraser’s slot')
  await click(50, 20)
  check((await until(count, (n) => n === 3)) === 3, `a click on a line cuts it there, between its nodes (${await count()} shapes: ${await note()})`)
  await click(150, 10)
  check((await until(() => page.locator('[data-cut-from]').count(), (n) => n === 1)) === 1 && (await count()) === 3, `the first cut on a filled shape is only marked (${await note()})`)
  await page.mouse.move(...(await at(150, 90)))
  await until(() => page.locator('[data-node-sign=cut]').count(), (n) => n === 1)
  await shot(page, 'scissors')
  await page.keyboard.press('Escape')
  check((await until(() => page.locator('[data-cut-from]').count(), (n) => n === 0)) === 0 && (await page.locator('[data-path-nodes]').count()) === 1, 'Esc drops it, and the shape stays selected')
  await click(150, 10)
  await click(150, 90)
  check((await until(count, (n) => n === 4)) === 4, `the second cut parts the shape (${await count()} shapes: ${await note()})`)
  await page.keyboard.press(`${MOD}+z`)
  check((await until(count, (n) => n === 3)) === 3, 'one Undo puts it back')
  await opened(page, '<path d="M10 50H190" fill="none" stroke="#3050d0" stroke-width="3"/>')
  await page.keyboard.press('c')
  await page.locator('[data-draw=scissors] rect[tabindex]').focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Space')
  check((await until(count, (n) => n === 2)) === 2, 'with the arrow keys and Space, the Scissors cut without a pointer')
  await page.close()
}

// ---- Pencil ----
{
  const page = await newPage({ width: 1440, height: 900 })
  const { at } = await opened(page, '<path d="M150 20H190V60H150Z" fill="#d03030"/>')
  const count = () => page.locator(VECTOR).count()
  const last = () => page.locator(VECTOR).last().getAttribute('d')
  /** Drag through places in the drawing. */
  const stroke = async (...places) => {
    for (const [i, p] of places.entries()) {
      await page.mouse.move(...(await at(...p)), { steps: i ? 6 : 1 })
      if (!i) await page.mouse.down()
    }
  }
  await page.keyboard.press('n')
  await stroke([10, 50], [25, 20], [45, 60], [65, 30])
  check((await page.locator('[data-track=pencil]').count()) === 1, 'N picks the Pencil, and its line shows as it’s drawn')
  await page.mouse.up()
  const line = await until(last, (d) => d.includes('C') && !/Z/i.test(d))
  check((await count()) === 2 && line.startsWith('M') && line.length < 260, `a drag draws a line of a few curves (${line.slice(0, 120)})`)
  await stroke([65, 30], [85, 40], [110, 20])
  await page.mouse.up()
  const longer = await until(last, (d) => d !== line)
  check((await count()) === 2 && longer.length > line.length, 'from the selected line’s end, it carries the line on')
  await shot(page, 'pencil')
  await stroke([100, 70], [130, 70], [130, 90], [100, 90])
  const before = await page.locator('[data-closes]').count()
  await page.mouse.move(...(await at(100, 72)), { steps: 6 })
  check(before === 0 && (await page.locator('[data-closes]').count()) === 1, 'near its start, the line fills: letting go closes it')
  await page.mouse.up()
  check((await until(count, (n) => n === 3)) === 3 && /Z$/i.test(await last()), 'ended where it began, it closes into a filled shape')
  await page.keyboard.press(`${MOD}+z`)
  check((await until(count, (n) => n === 2)) === 2, 'and one Undo takes it back')
  await page.locator('[data-draw-target]').focus()
  const arrows = async (n) => {
    for (let i = 0; i < n; i++) await page.keyboard.press(i % 2 ? 'Shift+ArrowDown' : 'Shift+ArrowRight')
  }
  await arrows(1)
  await page.keyboard.press('Space')
  await arrows(4)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await arrows(4)
  await page.keyboard.press('Space')
  check((await until(count, (n) => n === 3)) === 3, 'from the keyboard: Space starts a line, arrows draw it, Space ends it, and Esc drops one')
  await page.close()

  const phone = await newPage({ width: 390, height: 844 }, 'light', { hasTouch: true, isMobile: true })
  await opened(phone, '<path d="M150 20H190V60H150Z" fill="#d03030"/>')
  if ((await phone.locator('nav[data-dock]').getAttribute('data-dock')) !== 'edit') await phone.locator('[data-dock-slot=edit]').click()
  await phone.locator('[data-dock-slot=draw]').click()
  await phone.locator('[data-dock-list=draw]').getByRole('menuitemradio', { name: 'Pencil' }).click()
  const bar = phone.locator('[data-tool-bar=pencil]')
  await phone.setViewportSize({ width: 320, height: 640 })
  check((await bar.getByLabel('Smooth').count()) === 1 && (await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)), 'on a phone the Pencil’s color, width and smoothness fit its bar')
  await shot(phone, 'phone-pencil')
  await phone.close()
}

// ---- Smooth ----
{
  const page = await newPage({ width: 1440, height: 900 })
  const zigzag = Array.from({ length: 34 }, (_, i) => `L${15 + i * 5} ${50 + (i % 2 ? 3 : -3)}`).join('')
  const { at } = await opened(page, `<path d="M10 90L10 50${zigzag}L190 50L190 90Z" fill="#2060c0"/>`)
  const d = () => page.locator(VECTOR).first().getAttribute('d')
  const nodes = (s) => s.match(/[LCHVSQ]/gi).length
  const along = async (mod) => {
    if (mod) await page.keyboard.down(mod)
    await page.mouse.move(...(await at(50, 50)))
    await page.mouse.down()
    await page.mouse.move(...(await at(100, 50)), { steps: 12 })
    await page.mouse.move(...(await at(150, 50)), { steps: 12 })
    if (!mod) await shot(page, 'smooth-drag')
    await page.mouse.up()
    if (mod) await page.keyboard.up(mod)
  }
  const before = await d()
  await pickTool(page, 'Smooth')
  await along()
  const after = await until(d, (now) => now !== before)
  check(nodes(after) < nodes(before) - 10 && (await page.locator('[data-smooth-fields] [role=status]').textContent()) === 'Smoothed.', `Smooth evens out the stretch dragged along (${nodes(before)} to ${nodes(after)} nodes)`)
  await shot(page, 'smooth')
  await page.keyboard.press(`${MOD}+z`)
  check((await until(d, (now) => now === before)) === before, 'one Undo brings the wobble back')
  await page.keyboard.press('n')
  await along('Alt')
  check((await until(d, (now) => now !== before)) !== before && (await page.locator(VECTOR).count()) === 1, 'with the Pencil, Alt smooths instead of drawing')
  // From the keyboard, along the wobble and back to rest; then a phone's bar, and Alt the other way round.
  await page.keyboard.press(`${MOD}+z`)
  await until(d, (now) => now === before)
  await pickTool(page, 'Smooth')
  await page.locator('[data-draw-target]').focus()
  for (const key of ['ArrowRight', 'Space', ...Array(5).fill('Shift+ArrowRight'), 'Space']) await page.keyboard.press(key)
  check((await until(d, (now) => now !== before)) !== before, 'the crosshair smooths from the keyboard')
  await along('Alt')
  check((await until(() => page.locator(VECTOR).count(), (n) => n === 2)) === 2, 'with Smooth, Alt draws a line')
  await pickTool(page, 'Smooth')
  await page.setViewportSize({ width: 320, height: 640 })
  const bar = page.locator('[data-tool-bar]')
  await bar.getByLabel('Strength').waitFor()
  check(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth), 'on a phone Smooth’s strength fits its bar')
  await page.close()
}

// ---- Transform again ----
{
  const page = await newPage({ width: 1440, height: 900 })
  const { at, click } = await opened(page, '<path d="M10 10H30V30H10Z" fill="#2060c0"/>')
  const lefts = () => page.locator(VECTOR).evaluateAll((els) => els.map((el) => Math.round(el.getBBox().x)).sort((a, b) => a - b))
  await page.keyboard.press('v')
  await click(20, 20)
  check((await page.locator('[data-again]').count()) === 0, 'with nothing to repeat there’s no Transform again')
  // ⌥-drag a copy 40 to the right, snapping off.
  await page.mouse.move(...(await at(20, 20)))
  await page.keyboard.down(MOD)
  await page.mouse.down()
  await page.mouse.move(...(await at(60, 20)), { steps: 8 })
  await page.keyboard.up(MOD)
  await page.keyboard.down('Alt')
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const two = await until(lefts, (l) => l.length === 2)
  await page.keyboard.press(`${MOD}+d`)
  await until(lefts, (l) => l.length === 3)
  await page.locator('[data-again]').click()
  const four = await until(lefts, (l) => l.length === 4)
  const gaps = four.slice(1).map((x, i) => x - four[i])
  check(four.length === 4 && gaps.every((g) => Math.abs(g - (two[1] - two[0])) <= 1), `an Alt-drag copy, then ${MOD}+D and the panel’s button, make an evenly spaced row (${four})`)
  await shot(page, 'again')
  await page.close()
}

// ---- Width ----
{
  const page = await newPage({ width: 1440, height: 900 })
  const { at, click } = await opened(page, '<path d="M20 30H180" fill="none" stroke="#2060c0" stroke-width="4"/><path d="M20 60H60V90H20Z" fill="#d03030"/>')
  const line = () => page.locator(VECTOR).evaluateAll((els) => els.map((el) => ({ h: Math.round(el.getBBox().height * 10) / 10, filled: el.getAttribute('fill') !== 'none' }))[0])
  const note = () => page.locator('[data-width-note]').textContent()
  const drag = async (from, to, mod) => {
    await page.mouse.move(...(await at(...from)))
    await page.mouse.down()
    if (mod) await page.keyboard.down(mod)
    await page.mouse.move(...(await at(...to)), { steps: 8 })
    const preview = await page.locator('[data-width-preview]').count()
    await shot(page, 'width-drag')
    await page.mouse.up()
    if (mod) await page.keyboard.up(mod)
    return preview
  }
  await page.keyboard.press('Shift+W')
  await page.mouse.move(...(await at(100, 30)))
  check((await page.locator('[data-width-mark=spot]').count()) === 1, '⇧W picks Width, and a diamond shows on the line under the pointer')
  const preview = await drag([100, 30], [100, 18])
  const wide = await until(line, (l) => l.filled)
  check(preview === 1 && wide.filled && Math.abs(wide.h - 28) < 0.5, `dragged 12 out, the line is 28 wide there (${wide.h})`)
  check((await page.locator('#width-all').inputValue()) === '28', 'and the panel has that as a number')
  await drag([100, 42], [100, 50], 'Alt')
  const one = await until(line, (l) => l.h > wide.h + 1)
  check(Math.abs(one.h - 36) < 0.5, `with Alt, one side alone (${one.h})`)
  await page.locator('#width-all').fill('10')
  check(Math.abs((await until(line, (l) => l.h < 11)).h - 10) < 0.5, 'a number in the panel sets it')
  await drag([100, 30], [140, 31])
  const slid = await until(() => page.locator('[data-width-mark=picked]').getAttribute('data-at'), (v) => !v.startsWith('100'))
  check(Math.abs(Number(slid.split(',')[0]) - 140) < 2, `by its diamond, the point slides along the line (${slid})`)
  await shot(page, 'width')
  await page.keyboard.press('Delete')
  const plain = await until(line, (l) => !l.filled)
  check(!plain.filled && (await page.locator(VECTOR).count()) === 2, `Delete takes the point out, and the line is plain again (${await note()})`)
  await page.keyboard.press(`${MOD}+z`)
  check((await until(line, (l) => l.filled)).filled, 'one Undo brings it back')
  await click(40, 75)
  check(/^No line there/.test(await note()), 'on a filled shape it says there’s no line')
  // By keyboard, from the middle of the drawing up to the line, then out from it.
  const before = await line()
  await page.locator('[data-width-target]').focus()
  for (const key of ['ArrowUp', 'Shift+ArrowUp', 'Shift+ArrowUp', 'Space', 'Shift+ArrowUp', 'Shift+ArrowUp', 'Space']) await page.keyboard.press(key)
  check((await until(line, (l) => l.h > before.h + 4)).h > before.h + 4, 'the crosshair widens a line from the keyboard')
  // Esc puts the point down; a click on it picks it, and one elsewhere on the line adds one.
  const points = () => page.locator('[data-width-mark=point], [data-width-mark=picked]').count()
  const had = await points()
  await page.keyboard.press('Escape')
  check((await until(() => page.locator('#width-all').count(), (n) => !n)) === 0, 'Esc puts the width point down')
  await click(140, 30)
  check((await until(() => page.locator('#width-all').count(), (n) => n === 1)) === 1, 'a click on a width point picks it')
  await click(40, 30)
  check((await until(points, (n) => n === had + 1)) === had + 1, 'a click elsewhere on the line adds one')
  await page.setViewportSize({ width: 320, height: 640 })
  const bar = page.locator('[data-tool-bar=width]')
  await bar.getByLabel('Width').waitFor()
  check(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth), 'on a phone the point’s width and Remove fit the bar')
  await shot(page, 'phone-width')
  await page.close()
}
