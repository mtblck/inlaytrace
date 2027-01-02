/** The editor part, sixth: adding and removing nodes on a path, with the Pen and the two node tools in its slot. Run by verify.mjs. */
import { check, newPage, pickTool, shot, svgOpened } from './kit.mjs'
import { url } from './args.mjs'

{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  // A square, and two rectangles side by side that share the edge x = 140.
  const file =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><path d="M20 20H60V60H20Z" fill="#d03030"/><path d="M100 20H140V80H100Z" fill="#3050d0"/><path d="M140 20H180V80H140Z" fill="#208040"/></svg>'
  await page.locator('input[type=file]').setInputFiles({ name: 'nodes.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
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
  await until(async () => JSON.stringify(await drawing.boundingBox()), (v) => v === was || ((was = v), false))
  const at = async (x, y) => {
    const b = await drawing.boundingBox()
    return [b.x + (x / 200) * b.width, b.y + (y / 100) * b.height]
  }
  const click = async (x, y) => page.mouse.click(...(await at(x, y)))
  const move = async (x, y) => page.mouse.move(...(await at(x, y)), { steps: 2 })
  const count = async (i) => ((await drawing.locator('path').nth(i).getAttribute('d')).match(/[MLHVCSQ]/gi) ?? []).length
  const sign = () => page.locator('[data-node-sign]').getAttribute('data-node-sign', { timeout: 300 }).catch(() => null)
  const shapes = () => drawing.locator('path').count()

  // The Pen on a selected shape: plus over its outline, minus over a node, and Shift to draw there.
  await page.keyboard.press('v')
  await click(40, 40)
  await page.keyboard.press('p')
  await page.locator('[data-path-nodes="4"]').waitFor({ state: 'attached', timeout: 5_000 })
  await move(40, 20)
  const plus = await until(sign, (v) => v === 'add')
  await shot(page, 'pen-add-node')
  await click(40, 20)
  check(plus === 'add' && (await until(() => count(0), (n) => n === 5)) === 5, `the Pen shows a plus over the selected shape's outline, and a click adds a node (${plus}, ${await count(0)} nodes)`)
  const minus = await until(sign, (v) => v === 'remove')
  await shot(page, 'pen-delete-node')
  await click(40, 20)
  check(minus === 'remove' && (await until(() => count(0), (n) => n === 4)) === 4, `over a node it shows a minus, and a click removes it (${minus}, ${await count(0)} nodes)`)
  await move(40, 30)
  check((await sign()) === null, 'inside the shape the Pen shows neither: it draws')
  await move(40, 20)
  await until(sign, (v) => v === 'add')
  await page.keyboard.down('Shift')
  const held = await until(sign, (v) => v === null)
  await click(40, 20)
  await page.keyboard.up('Shift')
  check(held === null && (await page.locator('[data-pen-node]').count()) === 1 && (await count(0)) === 4, 'with Shift held the Pen draws there instead')
  await page.keyboard.press('Backspace')

  // Add node on a shape that isn't selected, on an edge it shares: both get the node.
  await page.keyboard.press('+')
  check((await page.locator('[data-rail] [data-tool-group~="pen"]').innerText()).startsWith('Add node'), '+ picks Add node, in the Pen’s slot')
  await click(140, 50)
  check((await until(() => count(2), (n) => n === 5)) === 5 && (await count(1)) === 5, `Add node on a shared edge adds it to both shapes (${await count(1)} and ${await count(2)} nodes)`)
  // Alt swaps to removing, and − is Delete node.
  await move(140, 50)
  await page.keyboard.down('Alt')
  const swapped = await until(sign, (v) => v === 'remove')
  await click(140, 50)
  await page.keyboard.up('Alt')
  check(swapped === 'remove' && (await until(() => count(2), (n) => n === 4)) === 4 && (await count(1)) === 4, `Alt turns Add node into Delete node, and both lose it (${await count(1)} and ${await count(2)} nodes)`)
  await page.keyboard.press('-')
  await click(140, 20)
  const note = await until(() => page.locator('[data-node-note]').innerText(), (t) => t !== '')
  check(/where shapes meet/.test(note) && (await count(2)) === 4, `Delete node keeps a node where shapes meet, and says so (${note})`)
  await click(40, 40)
  await click(60, 60)
  check((await until(() => count(0), (n) => n === 3)) === 3 && (await shapes()) === 3, `a click on another shape picks it, and one on its node removes it (${await count(0)} nodes)`)

  // From the keyboard: the crosshair starts in the middle, on no outline; 100, 50 is the blue shape's edge.
  await pickTool(page, 'Add node')
  await click(120, 50)
  const sheet = page.locator('[data-draw-target]')
  await page.keyboard.press('Shift+Tab')
  await sheet.focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await until(sign, (v) => v === 'add')
  await page.keyboard.press('Space')
  check((await until(() => count(1), (n) => n === 5)) === 5, `Space adds a node under the crosshair (${await count(1)} nodes)`)
  check((await until(() => page.locator('[data-node-note]').innerText(), (t) => t.trim() === 'Node added.')).trim() === 'Node added.', 'and the panel says so')
  await page.keyboard.press('Alt+Space')
  check((await until(() => count(1), (n) => n === 4)) === 4, `with Alt held, Space removes it, as a click would (${await count(1)} nodes)`)
  // Pressed on a node and dragged away: a change of mind.
  await page.keyboard.press('-')
  await move(100, 20)
  await page.mouse.down()
  await move(110, 30)
  await page.mouse.up()
  await page.waitForTimeout(200)
  check((await count(1)) === 4, `a press dragged off a node leaves it (${await count(1)} nodes)`)
  // Off the middle of a side, the node goes where the plus was.
  await page.keyboard.press('+')
  await click(108, 20)
  await until(() => count(1), (n) => n === 5)
  const xs = ((await drawing.locator('path').nth(1).getAttribute('d')).match(/-?[\d.]+/g) ?? []).map(Number)
  check(xs.some((v) => Math.abs(v - 108) < 0.5), `a node lands where it was clicked (${xs.join(' ')})`)
  await page.close()

  // On a phone: both tools in Draw's list, a fingertip's reach, and what to tap in the bar along the canvas.
  const phone = await newPage({ width: 390, height: 844 }, 'light', { hasTouch: true, isMobile: true })
  await phone.goto(url)
  await phone.locator('input[type=file]').setInputFiles({ name: 'nodes.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(phone)
  if ((await phone.locator('nav[data-dock]').getAttribute('data-dock')) !== 'edit') await phone.locator('[data-dock-slot=edit]').click()
  const small = phone.locator('svg[aria-label="Traced SVG"]')
  const nodes = async () => ((await small.locator('path').first().getAttribute('d')).match(/[MLHVCSQ]/gi) ?? []).length
  const pick = async (name) => {
    await phone.locator('[data-dock-slot=draw]').click()
    await phone.locator('[data-dock-list=draw]').getByRole('menuitemradio', { name }).click()
    await phone.waitForTimeout(400)
  }
  // `off`: how far off the mark the finger lands, in screen pixels.
  const tap = async (x, y, off) => {
    const b = await small.boundingBox()
    await phone.touchscreen.tap(b.x + (x / 200) * b.width, b.y + (y / 100) * b.height - off)
  }
  await pick('Add node')
  check((await phone.locator('[data-tool-bar=addNode]').innerText()).includes('Tap an outline to add a node'), 'on a phone, Add node says what to tap')
  await tap(40, 40, 0)
  await phone.locator('[data-path-nodes="4"]').waitFor({ state: 'attached', timeout: 5_000 }).catch(() => {})
  await tap(40, 20, 8)
  await phone.waitForFunction(() => document.querySelector('[data-path-nodes="5"]'), null, { timeout: 5_000 }).catch(() => {})
  await shot(phone, 'phone-add-node')
  check((await nodes()) === 5, `a tap near the outline adds a node (${await nodes()} nodes)`)
  await pick('Delete node')
  await tap(40, 20, 8)
  await phone.waitForFunction(() => document.querySelector('[data-path-nodes="4"]'), null, { timeout: 5_000 }).catch(() => {})
  check((await nodes()) === 4, `and with Delete node a tap near one removes it (${await nodes()} nodes)`)
  await phone.close()
}
