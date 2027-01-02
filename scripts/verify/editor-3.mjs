/** The editor part, third: commands previewed before they run, the right-click menu, Tidy and the Shape builder. Run by verify.mjs. */
import { check, MOD, newPage, pointOn, shot, VECTOR } from './kit.mjs'
import { url } from './args.mjs'

{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  // A lumpy circle (every other point pushed out) and two squares that overlap, on a pale ground.
  const lumpy = Array.from({ length: 48 }, (_, i) => {
    const t = (2 * Math.PI * i) / 48
    const r = 30 + (i % 2 ? 1.2 : -1.2)
    return `${i ? 'L' : 'M'}${(60 + r * Math.cos(t)).toFixed(2)} ${(60 + r * Math.sin(t)).toFixed(2)}`
  }).join('')
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120">
  <rect width="240" height="120" fill="#eeeeee"/>
  <path d="${lumpy}Z" fill="#3366cc"/>
  <rect x="120" y="20" width="50" height="50" fill="#e0a030"/>
  <rect x="150" y="45" width="50" height="50" fill="#202020"/>
</svg>`
  await page.locator('input[type=file]').setInputFiles({ name: 'shapes.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await page.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const ds = () => page.locator(VECTOR).evaluateAll((els) => els.map((e) => e.getAttribute('d')))
  const fills = () => page.locator(VECTOR).evaluateAll((els) => els.map((e) => e.getAttribute('fill')))
  const ids = await page.locator('path[data-path-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-path-id')))
  const [, circle, back, front] = ids
  const at = { circle: await pointOn(page, circle), back: await pointOn(page, back), front: await pointOn(page, front) }
  const before = await ds()

  // ---- Hovering Unite draws its result; leaving puts the drawing back; pressing applies it.
  await page.mouse.click(at.back.x, at.back.y)
  await page.keyboard.down('Shift')
  await page.mouse.click(at.front.x, at.front.y)
  await page.keyboard.up('Shift')
  const unite = page.locator('[data-combine]').getByRole('button', { name: 'Unite' })
  await unite.hover()
  await page.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path').length === n, before.length - 1, { timeout: 10_000 }).catch(() => {})
  check((await ds()).length === before.length - 1, 'hovering Unite draws the two squares as one shape')
  await shot(page, 'preview-unite')
  await page.mouse.move(5, 5)
  await page.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path').length === n, before.length, { timeout: 5_000 }).catch(() => {})
  check((await ds()).join() === before.join(), 'moving away puts the drawing back as it was')
  await unite.click()
  await page.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path').length === n, before.length - 1, { timeout: 10_000 }).catch(() => {})
  check((await ds()).length === before.length - 1, 'pressing Unite does what it showed')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  check((await ds()).join() === before.join(), 'one Undo takes it back')

  // ---- The right-click menu: on the circle, with Tidy named and previewed.
  await page.keyboard.press('Escape')
  await page.mouse.click(at.circle.x, at.circle.y, { button: 'right' })
  const menu = page.getByRole('menu', { name: 'Selection' })
  await menu.waitFor({ timeout: 10_000 })
  const tidy = menu.getByRole('menuitem', { name: 'Tidy into a circle' })
  check((await tidy.count()) === 1, 'right-clicking the lumpy circle opens the menu, offering to tidy it into a circle')
  check((await page.locator('[data-selection-outline], [data-selection-box]').count()) > 0, 'and selects it')
  await tidy.hover()
  const nodes = (d) => (d.match(/[LC]/g) ?? []).length
  await page.waitForFunction(() => [...document.querySelectorAll('svg[aria-label="Traced SVG"] path')].some((p) => ((p.getAttribute('d') ?? '').match(/C/g) ?? []).length === 4), null, { timeout: 10_000 }).catch(() => {})
  check((await ds()).some((d) => nodes(d) === 4), 'hovering Tidy draws the circle as four smooth curves')
  await shot(page, 'menu-tidy')
  await page.keyboard.press('Escape')
  check((await menu.count()) === 0 && (await ds()).join() === before.join(), 'Esc closes the menu and the drawing is unchanged')

  // ---- From the keyboard: Shift+F10 opens it with focus inside; arrows move; Enter picks.
  await page.keyboard.press('Shift+F10')
  await menu.waitFor({ timeout: 5_000 })
  check(await menu.evaluate((m) => m.contains(document.activeElement)), 'Shift+F10 opens the menu with focus on its first command')
  await page.keyboard.press('End')
  check((await page.evaluate(() => document.activeElement?.textContent)) === 'Delete', 'End goes to the last command, Delete')
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => [...document.querySelectorAll('svg[aria-label="Traced SVG"] path')].some((p) => ((p.getAttribute('d') ?? '').match(/C/g) ?? []).length === 4), null, { timeout: 10_000 }).catch(() => {})
  check((await menu.count()) === 0 && (await ds()).some((d) => nodes(d) === 4), 'Enter on Tidy tidies the circle and closes the menu')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')

  // ---- The Tidy buttons in the panel mark the closest shape.
  await page.mouse.click(at.circle.x, at.circle.y)
  const best = page.locator('[data-tidy] button.border-\\[var\\(--c-accent\\)\\]')
  check((await best.getAttribute('data-tidy-kind')) === 'circle', 'the panel’s Tidy marks Circle as the closest fit')

  // ---- The Shape builder: a drag from one square to the other merges them, in the first one's color.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Shift+M')
  check((await page.locator('[data-builder-target]').count()) === 1, 'Shift+M picks the Shape builder')
  const fillsBefore = await fills()
  await page.mouse.move(at.front.x, at.front.y)
  await page.mouse.down()
  await page.mouse.move((at.front.x + at.back.x) / 2, (at.front.y + at.back.y) / 2, { steps: 4 })
  await page.mouse.move(at.back.x, at.back.y, { steps: 4 })
  check((await page.locator('[data-builder-shape]').count()) === 2, 'the drag picks out both squares as it crosses them')
  await shot(page, 'builder-drag')
  await page.mouse.up()
  await page.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path').length === n, before.length - 1, { timeout: 10_000 }).catch(() => {})
  const merged = await fills()
  check(merged.length === fillsBefore.length - 1 && merged.includes(fillsBefore[3]) && !merged.includes(fillsBefore[2]), `they merge into one shape in the color the drag began on (${merged.join(' ')})`)
  // With Alt held, a click deletes the shape under it.
  await page.keyboard.down('Alt')
  await page.mouse.click(at.circle.x, at.circle.y)
  await page.keyboard.up('Alt')
  await page.waitForFunction((n) => document.querySelectorAll('svg[aria-label="Traced SVG"] path').length === n, before.length - 2, { timeout: 10_000 }).catch(() => {})
  check(!(await fills()).includes(fillsBefore[1]), 'an Alt-click with the Shape builder deletes the shape under it')
  await page.close()
}

// ---- Outline stroke turns a line into a shape; Offset path puts one border round two shapes ----
{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120">
  <rect width="240" height="120" fill="#eeeeee"/>
  <rect x="30" y="30" width="40" height="40" fill="#3366cc"/>
  <rect x="75" y="30" width="40" height="40" fill="#e0a030"/>
  <path d="M150 60H210" fill="none" stroke="#202020" stroke-width="12" stroke-linecap="round"/>
</svg>`
  await page.locator('input[type=file]').setInputFiles({ name: 'line.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await page.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const shapes = page.locator('path[data-path-id]')
  const ids = await shapes.evaluateAll((els) => els.map((e) => e.getAttribute('data-path-id')))
  const at = []
  for (const id of ids.slice(1)) at.push(await pointOn(page, id))
  const box = (id) => page.locator(`path[data-path-id="${id}"]`).evaluate((el) => (({ x, y, width, height }) => [x, y, width, height].map(Math.round).join())(el.getBBox()))

  await page.mouse.click(at[0].x, at[0].y)
  await page.keyboard.down('Shift')
  await page.mouse.click(at[1].x, at[1].y)
  await page.keyboard.up('Shift')
  const offset = page.locator('[data-offset]')
  await offset.getByLabel('Offset distance').fill('6')
  await offset.getByRole('button', { name: 'Offset' }).click()
  await page.waitForFunction((n) => document.querySelectorAll('path[data-path-id]').length === n, ids.length + 1, { timeout: 10_000 }).catch(() => {})
  const now = await shapes.evaluateAll((els) => els.map((e) => e.getAttribute('data-path-id')))
  const border = now.find((id) => !ids.includes(id))
  const around = border && (await box(border))
  check(now.length === ids.length + 1 && now.indexOf(border) === 1 && around === '24,24,97,52', `Offset path puts one border round both squares, just behind them (${around})`)

  await page.keyboard.press('Escape')
  await page.mouse.click(at[2].x, at[2].y)
  await page.locator('[data-outline-stroke]').click()
  await page.waitForFunction((id) => document.querySelector(`path[data-path-id="${id}"]`)?.getAttribute('d')?.includes('C'), ids[3], { timeout: 10_000 }).catch(() => {})
  const drawn = page.locator(VECTOR).last()
  check((await box(ids[3])) === '144,54,72,12' && (await drawn.getAttribute('fill')) === '#202020' && !(await drawn.getAttribute('stroke')), `Outline stroke makes the line a filled shape as wide as its stroke (${await box(ids[3])})`)
  await page.close()
}

// ---- A line's ends, corners and dashes: on the canvas, in the exported SVG, and as a shape ----
{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><path d="M40 60L220 60L220 140" fill="none" stroke="#aa1111" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  await page.locator('input[type=file]').setInputFiles({ name: 'line.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await page.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  await page.keyboard.press('v')
  await page.keyboard.press(`${MOD}+a`)
  const fields = page.locator('[data-line-style]')
  await fields.waitFor()
  const line = page.locator(VECTOR).first()
  const drawn = () => line.evaluate((e) => ['stroke-linecap', 'stroke-linejoin', 'stroke-dasharray'].map((a) => e.getAttribute(a)).join(' / '))
  check((await drawn()) === 'round / round / ', `a round line opens as one (${await drawn()})`)
  await fields.getByRole('radio', { name: 'Flat' }).click()
  await fields.getByRole('radio', { name: 'Sharp' }).click()
  await fields.locator('[data-dashes]').selectOption('dashed')
  await fields.getByRole('spinbutton', { name: 'Gap' }).fill('20')
  check((await drawn()) === 'butt / miter / 30 20', `its ends, corners and dashes change on the canvas (${await drawn()})`)
  await page.screenshot({ path: '/tmp/line-style.png' })
  await page.locator('[data-outline-stroke]').click()
  await page.waitForFunction((s) => document.querySelector(s)?.getAttribute('fill') === '#aa1111', VECTOR, { timeout: 10_000 }).catch(() => {})
  const bars = ((await line.getAttribute('d')) ?? '').match(/M/g)?.length
  // 260 long, a dash every 50: five whole ones and the start of a sixth.
  check(bars === 6, `Outline stroke makes each dash an area of the shape (${bars})`)
  await page.close()
}

// ---- Smart guides: a moved shape, a resized one and a dragged node line up with what's around them ----
{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><path d="M60 40L120 40L120 90L60 90Z" fill="#aa1111"/><path d="M200 170L290 170L290 235L200 235Z" fill="#1111aa"/></svg>'
  await page.locator('input[type=file]').setInputFiles({ name: 'two.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await page.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  const red = page.locator('svg[aria-label="Traced SVG"] path[fill="#aa1111"]')
  // Measured afresh for each press: opening Edit shapes can still be moving the drawing.
  const at = async (x, y) => {
    const s = await page.locator('svg[aria-label="Traced SVG"]').boundingBox()
    return [s.x + (s.width * x) / 400, s.y + (s.height * y) / 300, s.width / 400]
  }
  const drag = async (from, to, key) => {
    const [x, y] = await at(...from)
    await page.mouse.move(x, y)
    await page.mouse.down()
    if (key) await page.keyboard.down(key)
    const [tx, ty] = await at(...to)
    await page.mouse.move((x + tx) / 2, (y + ty) / 2, { steps: 3 })
    await page.mouse.move(tx, ty, { steps: 3 })
    const lines = await page.locator('[data-smart-guide]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-smart-guide')} ${e.getAttribute('d').replace(/[\d.]+/g, (n) => Math.round(Number(n)))}`))
    await page.mouse.up()
    if (key) await page.keyboard.up(key)
    return lines
  }
  const undo = () => page.keyboard.press(`${MOD}+z`)
  await page.mouse.click(...(await at(90, 65)).slice(0, 2))
  await page.locator('[data-selection-box]').waitFor({ state: 'attached' })
  const px = 3 / (await at(0, 0))[2] // three screen pixels, in the drawing's units
  check(await page.locator('[data-snap-shapes]').isChecked(), 'smart guides are on by default')
  // Left edge 3 px short of the blue one's left edge; nothing near up and down.
  const moved = await drag([90, 65], [230 - px, 77])
  const d = await red.getAttribute('d')
  check(d.startsWith('M200 ') && moved.join() === 'x M200 52V235', `a moved shape lines up with another's edge, with a line over both (${d}; ${moved.join()})`)
  check(!(await page.locator('[data-smart-guide], [data-snap-at]').count()), 'the line goes when the drag ends')
  await undo()
  // The same move with ⌘/Ctrl held goes where the pointer does.
  const free = await drag([90, 65], [230 - px, 77], MOD)
  check(!free.length && !(await red.getAttribute('d')).startsWith('M200 '), `holding ${MOD} moves it free of them (${await red.getAttribute('d')})`)
  await undo()
  // Its bottom right corner, pulled to 3 px inside the blue one's left and bottom edges.
  const sized = await drag([120, 90], [200 + px, 235 - px])
  const big = await red.getAttribute('d')
  check(sized.length === 2 && /L200 235/.test(big), `a resized shape's sides line up too (${big}; ${sized.join()})`)
  await undo()
  // ⇧ keeps the proportions, so no side stops at a guide; unticked, nothing does.
  const even = await drag([120, 90], [200 + px, 235 - px], 'Shift')
  check(!even.length, `⇧ resizes past the guides (${even.join()})`)
  await undo()
  await page.locator('[data-snap-shapes]').uncheck()
  const off = await drag([90, 65], [230 - px, 77])
  check(!off.length && !(await red.getAttribute('d')).startsWith('M200 '), `unticked, edges and centers don't catch (${await red.getAttribute('d')})`)
  await undo()
  await page.locator('[data-snap-shapes]').check()
  // A corner node, pulled out and back to nearly level with its neighbor.
  await page.keyboard.press('a')
  const node = await drag([60, 40], [30, 40 + px])
  const bent = await red.getAttribute('d')
  check(node.some((l) => l.startsWith('y ')) && / 40L120 40/.test(bent), `a dragged node comes level with its neighbor (${bent}; ${node.join()})`)
  // An ⌥-drag's copy stays level with its original.
  await undo()
  await page.keyboard.press('v')
  const copied = await drag([90, 65], [160, 65 + px], 'Alt')
  check(copied.some((l) => l.startsWith('y M')), `a copy lines up with its original (${copied.join()})`)
  await page.close()
}

// ---- Cut a closed line at a node, and close it again ----
{
  const page = await newPage({ width: 1440, height: 900 })
  await page.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><rect width="200" height="120" fill="#eeeeee"/><path d="M60 20L140 20L140 100L60 100Z" fill="none" stroke="#aa1111" stroke-width="6"/></svg>'
  await page.locator('input[type=file]').setInputFiles({ name: 'ring.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await page.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  /** The line once it reads `want`, or what it reads after a few seconds. */
  const reads = async (want) => {
    const line = page.locator(VECTOR).last()
    for (let n = 0; n < 30 && (await line.getAttribute('d')) !== want; n++) await page.waitForTimeout(100)
    return line.getAttribute('d')
  }
  // On the line's left side; clicked again if the drawing was still moving into Edit shapes.
  for (let n = 0; n < 3 && !(await page.locator('[data-join-lines], [data-outline-stroke]').count()); n++) {
    const s = await page.locator('svg[aria-label="Traced SVG"]').boundingBox()
    await page.mouse.click(s.x + s.width * 0.3, s.y + s.height * 0.5)
    await page.locator('[data-outline-stroke]').waitFor({ timeout: 3_000 }).catch(() => {})
  }
  await page.keyboard.press('a')
  await page.keyboard.press(']')
  await page.locator('[data-cut-line]').click()
  const cut = await reads('M60 20L140 20L140 100L60 100L60 20')
  check(cut === 'M60 20L140 20L140 100L60 100L60 20', `Cut line opens a closed line at the node picked (${cut})`)
  await page.keyboard.press('v')
  const join = page.locator('[data-join-lines]')
  check((await join.innerText()) === 'Close line', 'with Select, one open line offers Close line')
  await page.keyboard.press(`${MOD}+j`)
  const closed = await reads('M60 20L140 20L140 100L60 100Z')
  check(closed === 'M60 20L140 20L140 100L60 100Z' && (await join.count()) === 0, `and ${MOD}+J closes it again (${closed})`)
  await page.close()
}
