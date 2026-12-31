/** The editor part, first half: groups and paint order, opening SVGs, the fill, pen and shape tools, shared edges and separate areas. Run by verify.mjs. */
import { check, exportSvg, fileMenu, fixturePng, MOD, modeOf, newPage, openRow, pointOn, chooseLook, retrace, setMode, traced, trySample, VECTOR, viewOf } from './kit.mjs'
import { url } from './args.mjs'

// ---- Groups and paint order ------------------------------------------------
{
  const gp = await newPage({ width: 1440, height: 900 })
  await gp.goto(url)
  await trySample(gp)
  await traced(gp)
  await setMode(gp, 'Edit')
  const ids = await gp.locator('path[data-path-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-path-id')))
  // Select two shapes with shift-click, via their hit targets.
  for (const [i, id] of [ids[1], ids[2]].entries()) {
    const at = await pointOn(gp, id)
    if (i) await gp.keyboard.down('Shift')
    await gp.mouse.click(at.x, at.y)
    if (i) await gp.keyboard.up('Shift')
  }
  check((await gp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '2', 'two shapes selected')
  await gp.keyboard.press(`${MOD}+g`)
  await gp.keyboard.press('Escape')
  const one = await pointOn(gp, ids[1])
  await gp.mouse.click(one.x, one.y)
  check((await gp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '2', 'after grouping, clicking one shape selects the group')
  // A group whose shapes share a color carries the fill itself (<g id="g1" fill="…">): any attributes after the id.
  check(/<g id="g\d+"[\s>]/.test(await exportSvg(gp)), 'the group exports as a <g>')
  const before = await gp.locator(`${VECTOR}`).evaluateAll((els) => els.map((e) => e.getAttribute('d')))
  await gp.getByRole('button', { name: 'To front' }).click()
  // The click returns before React repaints, so wait for the order to change before reading it.
  await gp.waitForFunction(
    ({ sel, was }) => [...document.querySelectorAll(sel)].map((e) => e.getAttribute('d')).join('|') !== was,
    { sel: VECTOR, was: before.join('|') },
    { timeout: 5_000 },
  ).catch(() => {})
  const after = await gp.locator(`${VECTOR}`).evaluateAll((els) => els.map((e) => e.getAttribute('d')))
  check(after.slice(-2).join() === [before[1], before[2]].join() || after.slice(-2).sort().join() === [before[1], before[2]].sort().join(), 'To front paints the group last')
  await gp.keyboard.press(`${MOD}+z`)
  check((await gp.locator(`${VECTOR}`).evaluateAll((els) => els.map((e) => e.getAttribute('d')))).join() === before.join(), 'one Undo puts the order back')
  await gp.close()
}

// ---- Opening an SVG to edit ---------------------------------------------------
{
  const sv = await newPage({ width: 1440, height: 900 })
  await sv.goto(url)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <defs><linearGradient id="sky"><stop offset="0" stop-color="#3366cc"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs>
  <rect width="200" height="100" fill="url(#sky)"/>
  <g transform="translate(100 50)"><circle r="30" fill="#e0a030"/><path d="M-10 -10a10 10 0 0 1 20 0z" fill="#202020"/></g>
  <text x="10" y="90">Hello</text>
  <script>window.__ran = true</script>
</svg>`
  await sv.locator('input[type=file]').setInputFiles({ name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await sv.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  check((await modeOf(sv)) === 'edit', 'an SVG opens straight into the Edit tab')
  check((await viewOf(sv)) === 'vector', 'and in the Vector view: there is nothing to compare it with')
  check((await sv.locator(VECTOR).count()) === 3, `its three shapes are the drawing (${await sv.locator(VECTOR).count()})`)
  check((await sv.locator('svg[aria-label="Traced SVG"] linearGradient').count()) === 1, 'the gradient is drawn as a gradient')
  await setMode(sv, 'Trace')
  const notes = await sv.locator('[data-svg-opened]').innerText()
  check(/text/.test(notes) && !/gradient/.test(notes), 'what it couldn’t keep is listed (text), and the gradient isn’t in it')
  check((await sv.evaluate(() => window.__ran)) !== true, 'the SVG’s own script never runs')
  const exported = await exportSvg(sv)
  check((exported.match(/<path/g) ?? []).length === 3 && /<linearGradient[^>]*>.*(#3366cc|#36c).*(#ffffff|#fff|white).*<\/linearGradient>/is.test(exported), 'the export has its shapes, and the gradient as a gradient')
  await retrace(sv, () => sv.getByRole('button', { name: 'Trace it as an image instead' }).click())
  check((await sv.locator('[data-svg-opened]').count()) === 0, 'and it can be traced as an image instead')
  await sv.close()
}

// ---- An SVG with shapes outside its artboard, sized in inches -------------------------
{
  const so = await newPage({ width: 1440, height: 900 })
  await so.goto(url)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="2in" height="2in">
  <rect x="10" y="10" width="80" height="80" fill="#2c7490"/>
  <path d="M20 50H80" fill="none" stroke="#000000" stroke-width="1"/>
  <rect x="-60" y="-40" width="30" height="30" fill="#ffe700"/>
</svg>`
  await so.locator('input[type=file]').setInputFiles({ name: 'spare-parts.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  const ask = so.locator('[data-svg-outside]')
  await ask.waitFor({ timeout: 15_000 })
  check((await ask.getAttribute('data-svg-outside')) === '1' && (await ask.getAttribute('role')) === 'alertdialog', 'a shape outside the artboard is found and asked about')
  let exported = await exportSvg(so)
  check(/^<svg[^>]* width="2in" height="2in"/.test(exported), 'an SVG sized in inches exports at its own size')
  check(/stroke-width="1"/.test(exported), 'a 1 px stroke keeps its stroke-width="1"')
  await so.getByRole('button', { name: 'Keep and grow the artboard' }).click()
  await ask.waitFor({ state: 'detached', timeout: 15_000 })
  await so.locator(VECTOR).nth(2).waitFor({ state: 'attached' })
  check((await so.locator(VECTOR).count()) === 3, 'kept, all three shapes are in the drawing')
  exported = await exportSvg(so)
  check(/viewBox="0 0 160 140"/.test(exported) && /width="3.2in" height="2.8in"/.test(exported), `kept, the artboard grows round them at the same scale (${/<svg[^>]*>/.exec(exported)?.[0]})`)
  await so.reload()
  await so.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  check((await ask.count()) === 0 && (await so.locator(VECTOR).count()) === 3, 'the choice is kept on reload, without asking again')
  await fileMenu(so)
  await so.getByRole('button', { name: 'Start over' }).click()
  await so.getByRole('alertdialog').getByRole('button', { name: 'Start over' }).click()
  await so.locator('input[type=file]').setInputFiles({ name: 'spare-parts.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await ask.waitFor({ timeout: 15_000 })
  await so.getByRole('button', { name: /^Delete/ }).click()
  await ask.waitFor({ state: 'detached', timeout: 15_000 })
  // The drawing is redrawn a moment after the dialog goes: give it time to settle on two shapes.
  for (let i = 0; i < 50 && (await so.locator(VECTOR).count()) !== 2; i++) await so.waitForTimeout(100)
  check((await so.locator(VECTOR).count()) === 2, 'deleted, the drawing keeps only what was on the artboard')
  await so.close()
}

// ---- Fill tool (#193): colour in a traced line drawing ---------------------------------
{
  const fp = await newPage({ width: 1440, height: 900 })
  await fp.goto(url)
  await fp.locator('input[type=file]').setInputFiles({ name: 'colouring.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(fp, 'colouring.svg'), 'base64') })
  await traced(fp)
  await chooseLook(fp, /Line art/)
  await setMode(fp, 'Edit')
  const before = await fp.locator(VECTOR).count()
  await fp.keyboard.press('k')
  check((await fp.locator('[data-bucket-fields]').count()) === 1, 'K picks the Fill tool')
  await fp.getByLabel('Fill tool color').fill('#33aa55')
  // Inside the circle (centre 70, 70 of 200): the paper there, which Line art leaves undrawn.
  const sheet = await fp.locator('svg[aria-label="Traced SVG"]').boundingBox()
  await fp.mouse.click(sheet.x + sheet.width * 0.35, sheet.y + sheet.height * 0.35)
  await fp.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path').length > n, before, { timeout: 15000 }).catch(() => {})
  check((await fp.locator(VECTOR).count()) === before + 1, `clicking the paper inside an outline adds a fill there (${before} → ${await fp.locator(VECTOR).count()})`)
  const first = await fp.locator(VECTOR).first().getAttribute('fill')
  check(first === '#33aa55', `the fill is painted at the back, under the line (${first})`)
  const box = await fp.locator(VECTOR).first().boundingBox()
  check(box.width < sheet.width * 0.5 && box.width > sheet.width * 0.35, `it fills the circle and stops at its line (${Math.round(box.width)} of ${Math.round(sheet.width)} px)`)
  const svg = await exportSvg(fp)
  check(/#33aa55|#3a5/i.test(svg), 'the fill exports')
  await fp.keyboard.press(`${MOD}+z`)
  check((await fp.locator(VECTOR).count()) === before, 'Undo takes the fill away')
  // The same fill from the keyboard (#223): focus the image, steer the crosshair into the circle, Enter.
  await fp.locator('[data-fill-target]').focus()
  const startAt = await fp.locator('[data-crosshair]').getAttribute('data-crosshair').catch(() => null)
  check(startAt !== null, `focusing the image shows a crosshair (${startAt})`)
  for (let i = 0; i < 3; i++) {
    await fp.keyboard.press('Shift+ArrowLeft')
    await fp.keyboard.press('Shift+ArrowUp')
  }
  const aimed = await fp.locator('[data-crosshair]').getAttribute('data-crosshair')
  const [ax, ay] = aimed.split(',').map(Number)
  const [sx, sy] = startAt.split(',').map(Number)
  check(ax < sx && ay < sy, `arrow keys move the crosshair (${startAt} → ${aimed})`)
  await fp.keyboard.press('Enter')
  await fp.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path').length > n, before, { timeout: 15000 }).catch(() => {})
  check((await fp.locator(VECTOR).count()) === before + 1 && (await fp.locator(VECTOR).first().getAttribute('fill')) === '#33aa55', 'Enter fills under the crosshair')
  await fp.close()
}

// ---- Pen and Shape tools (#210): draw new shapes ----------------------------------------
{
  const dp = await newPage({ width: 1440, height: 900 })
  await dp.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#eeeeee"/><rect x="20" y="20" width="40" height="40" fill="#113388"/></svg>'
  await dp.locator('input[type=file]').setInputFiles({ name: 'blank.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await dp.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const sheet = await dp.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const at = (fx, fy) => [sheet.x + sheet.width * fx, sheet.y + sheet.height * fy]
  const drag = async (from, to, mods = []) => {
    for (const m of mods) await dp.keyboard.down(m)
    await dp.mouse.move(...at(...from))
    await dp.mouse.down()
    await dp.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 3 })
    await dp.mouse.move(...at(...to), { steps: 3 })
    await dp.mouse.up()
    for (const m of mods) await dp.keyboard.up(m)
  }
  const nodesOf = (d) => (d.match(/[MLCZ]/gi) ?? []).filter((c) => !/[MZ]/i.test(c)).length
  await dp.keyboard.press('u')
  check((await dp.locator('[data-draw-fields="shape"]').count()) === 1, 'U picks the Shape tool')
  await dp.getByLabel('Drawing color').fill('#dd2255')
  await drag([0.5, 0.5], [0.9, 0.7])
  check((await dp.locator(VECTOR).count()) === 3, `a drag draws a rectangle (${await dp.locator(VECTOR).count()} shapes)`)
  const rect = dp.locator(VECTOR).last()
  check((await rect.getAttribute('fill')) === '#dd2255', `in the drawing color, on top (${await rect.getAttribute('fill')})`)
  const rb = await rect.boundingBox()
  check(Math.abs(rb.width - sheet.width * 0.4) < 3 && Math.abs(rb.height - sheet.height * 0.2) < 3, `the size of the drag (${Math.round(rb.width)} × ${Math.round(rb.height)})`)
  await dp.keyboard.press('v')
  check((await dp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '1', 'the new shape is selected')
  await dp.keyboard.press('u')
  // ⇧: a circle; it lands just above the selected rectangle.
  await dp.locator('[data-draw-fields]').getByRole('radio', { name: 'Ellipse' }).click()
  await drag([0.1, 0.6], [0.3, 0.95], ['Shift'])
  const eb = await dp.locator(VECTOR).last().boundingBox()
  check(Math.abs(eb.width - eb.height) < 2 && Math.abs(eb.width - sheet.width * 0.35) < 3, `⇧ draws a circle (${Math.round(eb.width)} × ${Math.round(eb.height)})`)
  check(nodesOf(await dp.locator(VECTOR).last().getAttribute('d')) === 4, 'an ellipse is four nodes')
  // The Pen: three clicks and the first node again close a filled triangle.
  await dp.keyboard.press('p')
  check((await dp.locator('[data-draw-fields="pen"]').count()) === 1, 'P picks the Pen')
  await dp.mouse.click(...at(0.6, 0.1))
  await dp.mouse.click(...at(0.9, 0.1))
  await drag([0.75, 0.4], [0.85, 0.45])
  check((await dp.locator('[data-pen-node]').count()) === 3, 'each click or drag puts down a node')
  await dp.mouse.click(...at(0.6, 0.1))
  check((await dp.locator(VECTOR).count()) === 5 && (await dp.locator('[data-pen-node]').count()) === 0, 'clicking the first node closes the shape')
  const tri = await dp.locator(VECTOR).last().getAttribute('d')
  check(/z\s*$/i.test(tri) && /C/i.test(tri), `closed, with a curve where the Pen dragged (${tri})`)
  // Two clicks and Esc: an open path, drawn as a line.
  await dp.locator('[data-draw-fields]').getByLabel('Line width').fill('6')
  await dp.mouse.click(...at(0.1, 0.1))
  await dp.mouse.click(...at(0.4, 0.3))
  await dp.keyboard.press('Escape')
  const line = dp.locator(VECTOR).last()
  check((await dp.locator(VECTOR).count()) === 6 && (await line.getAttribute('fill')) === 'none' && (await line.getAttribute('stroke-width')) === '6', 'Esc ends an open path as a line, the width asked')
  check((await dp.locator('[data-draw-fields="pen"]').count()) === 1, 'Esc with a path under way doesn’t put the Pen away')
  const svg = await exportSvg(dp)
  // The optimiser merges the three same-coloured fills into one path; the line stays a stroke.
  check(/fill="#d25"/.test(svg) && /stroke="#d25"[^>]*stroke-width="6"/.test(svg), 'drawn shapes export, the line as a stroke')
  await dp.keyboard.press(`${MOD}+z`)
  check((await dp.locator(VECTOR).count()) === 5, 'Undo takes the line away')
  // Without a keyboard: the panel's Finish line ends an open path.
  await dp.mouse.click(...at(0.1, 0.4))
  await dp.mouse.click(...at(0.3, 0.45))
  await dp.locator('[data-draw-fields]').getByRole('button', { name: 'Finish line' }).click()
  await dp.waitForFunction(() => document.querySelectorAll('[data-pen-node]').length === 0, null, { timeout: 5000 }).catch(() => {})
  check((await dp.locator(VECTOR).count()) === 6 && (await dp.locator(VECTOR).last().getAttribute('fill')) === 'none', `Finish line in the panel ends the path as a line (${await dp.locator(VECTOR).count()}, ${await dp.locator(VECTOR).last().getAttribute('fill')})`)
  await dp.keyboard.press(`${MOD}+z`)

  // Closing on the first node with a drag shapes the closing curve (#245 review).
  await dp.mouse.click(...at(0.1, 0.4))
  await dp.mouse.click(...at(0.3, 0.4))
  await dp.mouse.click(...at(0.2, 0.55))
  await drag([0.1, 0.4], [0.1, 0.3])
  await dp.waitForFunction(() => document.querySelectorAll('[data-pen-node]').length === 0, null, { timeout: 5000 }).catch(() => {})
  const closedD = await dp.locator(VECTOR).last().getAttribute('d')
  check((await dp.locator(VECTOR).count()) === 6 && /^M[^LC]*C/.test(closedD) && /Z$/.test(closedD), `a drag from the first node closes the path with a curve there (${closedD})`)
  await dp.keyboard.press(`${MOD}+z`)

  // ---- The Pen, Shape and Knife from the keyboard (audit): the crosshair, and Space to act ----
  const keys = async (...list) => {
    for (const k of list) await dp.keyboard.press(k)
  }
  const times = (k, n) => Array(n).fill(k)
  const target = dp.locator('[data-draw-target]')
  // The Pen is still out: three nodes, then back onto the first, which closes the shape.
  // Focused by script (as after a click), the keys wait until an arrow shows the crosshair.
  await target.focus()
  await keys('ArrowLeft', 'ArrowRight', 'Space', ...times('ArrowRight', 5), 'Space', ...times('ArrowDown', 5), 'Space', ...times('ArrowUp', 5), ...times('ArrowLeft', 5), 'Space')
  await dp.waitForFunction(() => document.querySelectorAll('[data-pen-node]').length === 0, null, { timeout: 5000 }).catch(() => {})
  check((await dp.locator(VECTOR).count()) === 6 && /Z$/.test(await dp.locator(VECTOR).last().getAttribute('d')), 'the Pen draws a closed shape from the keyboard')
  await dp.keyboard.press(`${MOD}+z`)
  await dp.keyboard.press('u')
  await target.focus()
  await keys('ArrowLeft', 'ArrowRight', 'Space', ...times('ArrowRight', 6), ...times('ArrowDown', 4))
  check((await target.getAttribute('data-draw-start')) !== null && (await dp.locator('[data-draw-preview]').count()) === 1, 'Space sets a shape’s first corner, and the arrows preview it')
  await keys('Space')
  check((await dp.locator(VECTOR).count()) === 6 && (await target.getAttribute('data-draw-start')) === null, 'and Space again draws it')
  await dp.keyboard.press(`${MOD}+z`)
  await dp.locator('[data-draw-fields]').getByRole('button', { name: 'Add shape' }).click()
  check((await dp.locator(VECTOR).count()) === 6, 'Add shape draws one without a pointer')
  await dp.keyboard.press(`${MOD}+z`)

  // ---- Knife and Eraser (#211) ----
  await dp.keyboard.press('Escape')
  await dp.keyboard.press('c')
  check((await dp.locator('[data-cut-fields="knife"]').count()) === 1, 'C picks the Knife')
  // Right through the blue square (20–60 of 200), not through the background.
  await drag([0.05, 0.2], [0.4, 0.2])
  await dp.waitForFunction(() => document.querySelectorAll('svg[aria-label="Traced SVG"] path[fill="#113388"]').length === 2, null, { timeout: 15000 }).catch(() => {})
  const blues = dp.locator('svg[aria-label="Traced SVG"] path[fill="#113388"]')
  const halves = await Promise.all([0, 1].map((i) => blues.nth(i).boundingBox()))
  check((await blues.count()) === 2 && halves.every((b) => Math.abs(b.height - sheet.height * 0.1) < 2), `the Knife cuts the square into two halves of its color (${halves.map((b) => b && Math.round(b.height)).join(', ')} px tall)`)
  check((await dp.locator(VECTOR).count()) === 6, 'and leaves the background, which it didn’t cross, whole')
  await dp.keyboard.press('e')
  check((await dp.locator('[data-cut-fields="erase"]').count()) === 1, 'E picks the Eraser')
  await dp.locator('[data-cut-fields]').getByLabel('Eraser width').fill('10')
  // Across the pink rectangle (100–180 × 100–140), through its middle.
  await drag([0.45, 0.6], [0.95, 0.6])
  await dp.waitForFunction(() => (document.querySelectorAll('svg[aria-label="Traced SVG"] path[fill="#dd2255"]')[0]?.getAttribute('d').match(/M/g) ?? []).length === 2, null, { timeout: 15000 }).catch(() => {})
  const rubbed = await dp.locator('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').first().getAttribute('d')
  check((rubbed.match(/M/g) ?? []).length === 2, `the Eraser rubs a band out of the rectangle, leaving two pieces (${rubbed.slice(0, 80)}…)`)
  await dp.keyboard.press(`${MOD}+z`)
  const back = await dp.locator('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').first().getAttribute('d')
  check((back.match(/M/g) ?? []).length === 1, 'one Undo puts it back')
  // From the keyboard: the crosshair starts in the middle (100, 100); go to just left of the rectangle at y 120, then across it.
  const kbUnit = 200 / sheet.width
  const goTo = async (x, y) => {
    const at = (await dp.locator('[data-crosshair]').getAttribute('data-crosshair').catch(() => null))?.split(',').map(Number) ?? [100, 100]
    const n = (d) => Math.round(Math.abs(d) / (8 * kbUnit))
    await keys(...times(x < at[0] ? 'ArrowLeft' : 'ArrowRight', n(x - at[0])), ...times(y < at[1] ? 'ArrowUp' : 'ArrowDown', n(y - at[1])))
  }
  await target.focus()
  await goTo(90, 120)
  await keys('Space')
  await goTo(190, 120)
  check((await dp.locator('[data-erase-track]').count()) === 1, 'the Eraser’s keyboard stroke shows as it goes')
  await keys('Space')
  await dp.waitForFunction(() => (document.querySelectorAll('svg[aria-label="Traced SVG"] path[fill="#dd2255"]')[0]?.getAttribute('d').match(/M/g) ?? []).length === 2, null, { timeout: 15000 }).catch(() => {})
  const keyed = await dp.locator('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').first().getAttribute('d')
  check((keyed.match(/M/g) ?? []).length === 2, 'the Eraser rubs a band out from the keyboard too')
  await dp.keyboard.press(`${MOD}+z`)
  const pinks = () => dp.locator('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').evaluateAll((els) => els.map((el) => (el.getAttribute('d').match(/M/g) ?? []).length).join())
  // The shapes drawn above are this pink too: the rectangle is the first.
  const pinkCount = await dp.locator('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').count()
  check((await pinks()).split(',').every((n) => n === '1'), `and Undo puts it back (${await pinks()})`)
  await dp.keyboard.press('c')
  await target.focus()
  await goTo(90, 120)
  await keys('Space')
  check((await target.getAttribute('data-draw-start')) !== null, 'Space starts a cut')
  await keys('Escape')
  check((await target.getAttribute('data-draw-start')) === null, 'and Esc drops it')
  await keys('Space')
  await goTo(190, 120)
  await keys('Space')
  await dp.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').length === n, pinkCount + 1, { timeout: 15000 }).catch(() => {})
  check((await dp.locator('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').count()) === pinkCount + 1, `the Knife cuts the rectangle in two from the keyboard (${pinkCount} → ${await dp.locator('svg[aria-label="Traced SVG"] path[fill="#dd2255"]').count()} pink shapes)`)
  await dp.close()
}

// ---- Shared edges (#212): a node moved on an edge two shapes share moves in both ----------
{
  const ep = await newPage({ width: 1440, height: 900 })
  await ep.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><path d="M20 20L100 20L100 100L20 100Z" fill="#cc3333"/><path d="M100 20L180 20L180 100L100 100Z" fill="#3333cc"/></svg>'
  await ep.locator('input[type=file]').setInputFiles({ name: 'pair.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await ep.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const sheet = await ep.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const at = (x, y) => [sheet.x + (sheet.width * x) / 200, sheet.y + (sheet.height * y) / 120]
  const red = ep.locator('svg[aria-label="Traced SVG"] path[fill="#cc3333"]')
  const blue = ep.locator('svg[aria-label="Traced SVG"] path[fill="#3333cc"]')
  await ep.mouse.click(...at(60, 60))
  await ep.keyboard.press('a')
  check(await ep.locator('[data-share-edges]').isChecked(), 'Nodes moves shared edges with neighbors by default')
  await ep.mouse.move(...at(100, 20))
  await ep.mouse.down()
  await ep.mouse.move(...at(105, 30), { steps: 3 })
  await ep.mouse.move(...at(110, 40), { steps: 3 })
  await ep.mouse.up()
  const [rd, bd] = [await red.getAttribute('d'), await blue.getAttribute('d')]
  const moved = rd.match(/L(1[01]\d(?:\.\d+)?) (\d+(?:\.\d+)?)/)
  check(moved && bd.startsWith(`M${moved[1]} ${moved[2]}`), `dragging the shared corner moves both shapes’ copy, so no gap opens (${rd} / ${bd})`)
  await ep.keyboard.press(`${MOD}+z`)
  check((await blue.getAttribute('d')) === 'M100 20L180 20L180 100L100 100Z' && (await red.getAttribute('d')) === 'M20 20L100 20L100 100L20 100Z', 'one Undo puts both back')
  // Untick it, and the same drag reshapes the red square only.
  await ep.locator('[data-share-edges]').uncheck()
  await ep.mouse.move(...at(100, 20))
  await ep.mouse.down()
  await ep.mouse.move(...at(105, 30), { steps: 3 })
  await ep.mouse.move(...at(110, 40), { steps: 3 })
  await ep.mouse.up()
  check((await red.getAttribute('d')) !== 'M20 20L100 20L100 100L20 100Z' && (await blue.getAttribute('d')) === 'M100 20L180 20L180 100L100 100Z', 'with it off, only the edited shape moves')
  await ep.close()
}

// ---- Separate areas: an SVG's compound path opens as a shape per area; Break apart splits one ----
{
  const bp = await newPage({ width: 1440, height: 900 })
  await bp.goto(url)
  // One path, two squares far apart (as SVGO's mergePaths used to write a trace's same-colored neighbors).
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><path d="M20 20H50V50H20ZM150 60H180V90H150Z" fill="#aa1111"/></svg>'
  await bp.locator('input[type=file]').setInputFiles({ name: 'merged.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await bp.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const shapes = bp.locator('path[data-path-id]')
  check((await shapes.count()) === 2, `a path of two separate squares opens as two shapes (${await shapes.count()})`)
  const sheet = await bp.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const at = (x, y) => [sheet.x + (sheet.width * x) / 200, sheet.y + (sheet.height * y) / 120]
  await bp.mouse.click(...at(35, 35))
  check((await bp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '1', 'clicking one square selects only it')
  check(await bp.locator('[data-break-apart]').isDisabled(), 'Break apart is off for a shape with one area')
  // Unite the two (they don't overlap, so one shape of two areas), then Break apart.
  await bp.keyboard.down('Shift')
  await bp.mouse.click(...at(165, 75))
  await bp.keyboard.up('Shift')
  await openRow(bp, 'tool')
  await bp.getByRole('group', { name: 'Combine' }).getByRole('button', { name: 'Unite' }).click()
  await bp.waitForFunction(() => document.querySelectorAll('path[data-path-id]').length === 1, null, { timeout: 10000 }).catch(() => {})
  check((await shapes.count()) === 1 && (await bp.locator('[data-break-apart]').isEnabled()), 'after Unite, one shape of two areas, and Break apart is on')
  await bp.locator('[data-break-apart]').click()
  // Break apart runs as a command, loaded with the first one: wait for it.
  await bp.waitForFunction(() => document.querySelectorAll('path[data-path-id]').length === 2, null, { timeout: 10000 }).catch(() => {})
  check((await shapes.count()) === 2 && (await bp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '2', 'Break apart makes it two shapes, both selected')
  await bp.mouse.click(...at(100, 110))
  await bp.mouse.click(...at(165, 75))
  check((await bp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '1', 'and each selects on its own')
  await bp.keyboard.press(`${MOD}+z`)
  check((await shapes.count()) === 1, 'one Undo joins them again')
  await bp.close()
}
