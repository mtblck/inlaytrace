/** The phone part: the sample picker, offline, dark theme and phones, and Clean up. Run by verify.mjs. */
import { browser, check, fileMenu, INKS, MOD, newPage, openRow, setMode, shot, traced, trySample } from './kit.mjs'
import { url } from './args.mjs'

// ---- Sample picker: four images, each opening on the look that suits it --------
{
  const sp = await newPage({ width: 1440, height: 900 })
  await sp.goto(url)
  await sp.getByRole('button', { name: 'Try a sample' }).click()
  const loaded = await sp.locator('[data-samples] [data-sample] img').evaluateAll((imgs) => Promise.all(imgs.map((i) => i.decode().then(() => i.naturalWidth > 0, () => false))))
  check(loaded.length === 4 && loaded.every(Boolean), 'Try a sample offers four samples, their pictures loaded')
  await sp.locator('[data-sample="sample-cardinal"]').click()
  await traced(sp)
  check((await sp.getByRole('radio', { name: /^Poster/ }).getAttribute('aria-checked')) === 'true' && (await sp.locator('[data-file-menu] .truncate').first().innerText()) === 'sample-cardinal', 'the cardinal photo opens on Poster')
  await sp.close()

  // A sample's own look is its best guess in Look.
  const sg = await newPage({ width: 1440, height: 900 })
  await sg.goto(url)
  await sg.getByRole('button', { name: 'Try a sample' }).click()
  await sg.locator('[data-sample="sample-night-window"]').click()
  // Look shows once the first trace is in, and this sample's takes about 19 s on one sandbox core (the same before and
  // after the Dec 31 merges). With all five parts at once a CI runner took over a minute, and so did the sandbox on two
  // cores at 10684e8, so this waits up to three.
  const own = sg.locator('[data-section="look"] [data-look="illustration"][aria-checked="true"]')
  await own.waitFor({ timeout: 180_000 })
  check(/best guess/.test((await own.getAttribute('aria-label')) ?? ''), 'the night window sample starts on Smooth colors, its best guess')
  await sg.close()
}

// ---- Installable, and works offline -----------------------------------------
{
  const off = await newPage({ width: 1280, height: 800 })
  await off.goto(url)
  const manifestHref = await off.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = await (await off.request.get(new URL(manifestHref, url).href)).json()
  check(manifest.start_url === '/app/' && manifest.display === 'standalone' && manifest.icons.some((i) => i.sizes === '512x512'), 'the app has a manifest to install from')
  await off.evaluate(() => navigator.serviceWorker.ready)
  await off.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 }).catch(() => {})
  await off.context().setOffline(true)
  await off.reload()
  await trySample(off)
  await traced(off)
  check(true, 'offline after one visit, the app loads from its cache and traces')
  await off.context().setOffline(false)
  await off.close()

  // An ad blocker refuses analytics.js, and the tab's been open through updates: the app is cached all the same, and
  // the last three versions' files stay for it. The counter is refused on the page's own context, so no newPage().
  const context = await browser.newContext()
  await context.route('**/analytics.js', (r) => r.abort())
  await context.route('**/sw.js', (r) => r.abort())
  const old = await context.newPage()
  await old.goto(url)
  await old.evaluate(async () => {
    for (const n of [1, 2, 3, 4]) await (await caches.open(`inlay-shell-old${n}`)).put(`/app/assets/old${n}.js`, new Response('old'))
    await caches.open('inlay-shell-failed') // what an install that failed leaves
  })
  await context.unroute('**/sw.js')
  await old.reload()
  await old.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('no service worker')), 15_000))])).catch(() => {})
  await old.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 }).catch(() => {})
  const kept = await old.evaluate(async () => ({
    shells: (await caches.keys()).filter((k) => k.startsWith('inlay-shell-')).length,
    text: (await (await caches.open((await caches.keys()).findLast((k) => k.startsWith('inlay-shell-')))).keys()).some((r) => r.url.includes('/textRender-')),
    gone: !(await caches.has('inlay-shell-old1')),
    old: await fetch('/app/assets/old2.js').then((r) => r.text()),
  }))
  check(kept.text && kept.shells === 4, `with analytics.js blocked the app is still cached (${JSON.stringify(kept)})`)
  check(kept.gone && kept.old === 'old', 'an open tab from an earlier version still gets its files')
  await context.close()
}

// ---- Dark theme and mobile ------------------------------------------------
{
  const dark = await newPage({ width: 1440, height: 900 }, 'dark')
  await dark.goto(url)
  check((await dark.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'dark preference applied before paint')
  await trySample(dark)
  await traced(dark)
  await shot(dark, '08-dark')
  // Start over forgets the session: empty now, and still empty after a reload.
  await dark.waitForTimeout(800)
  await dark.reload()
  await traced(dark)
  await fileMenu(dark)
  check((await dark.locator('[data-session]').getAttribute('data-session')) === 'restored', 'the restored note shows after a reload')
  await dark.getByRole('button', { name: 'Start over' }).click() // the image menu is open from the check above
  const popup = dark.locator('dialog[open][role="alertdialog"]')
  const box = await popup.boundingBox()
  check((await popup.innerText()).includes('can’t be undone') && !!box && Math.abs(box.x + box.width / 2 - 720) < 2 && Math.abs(box.y + box.height / 2 - 450) < 2, 'Start over asks first, in a popup in the middle of the page')
  await shot(dark, '08b-start-over')
  check((await dark.evaluate(() => document.activeElement?.textContent)) === 'Keep editing', 'Keep editing has focus in the popup')
  const dropped = await dark.evaluate(() => {
    const data = new DataTransfer()
    data.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><path d="M0 0h9v9z"/></svg>'], 'dropped.svg', { type: 'image/svg+xml' }))
    document.querySelector('dialog[open]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }))
    return new Promise((r) => setTimeout(() => r(document.querySelector('[data-file-menu]').textContent.includes('dropped')), 600))
  })
  check(!dropped, 'a file dropped on the popup doesn’t open behind it')
  await dark.keyboard.press('Escape')
  await popup.waitFor({ state: 'detached' })
  check(await dark.evaluate(() => !!document.activeElement?.closest('[data-file-menu]')), 'Esc keeps the image, and focus goes back to its menu')
  await fileMenu(dark)
  await dark.getByRole('button', { name: 'Start over' }).click()
  await dark.getByRole('alertdialog').getByRole('button', { name: 'Start over' }).click()
  await dark.getByRole('button', { name: 'Try a sample' }).waitFor()
  await dark.reload()
  // Long enough for a restore to have landed, if there were anything to restore.
  await dark.waitForTimeout(2500)
  check((await dark.getByRole('button', { name: 'Try a sample' }).count()) === 1, 'Start over clears the saved session: a reload stays empty')
  // A file opened while a restore is still loading wins over the restore.
  await trySample(dark)
  await traced(dark)
  await dark.waitForTimeout(800)
  await dark.reload()
  await dark.locator('input[type=file]').setInputFiles({ name: 'dropped.png', mimeType: 'image/png', buffer: await dark.screenshot({ clip: { x: 0, y: 0, width: 200, height: 120 } }) })
  await traced(dark)
  await dark.waitForTimeout(1500)
  check((await dark.locator('[data-file-menu] .truncate').first().innerText()) === 'dropped', `an image opened during a restore isn't replaced by it (${await dark.locator('[data-file-menu] .truncate').first().innerText()})`)

  const mobile = await newPage({ width: 390, height: 844 })
  await mobile.goto(url)
  await trySample(mobile)
  await traced(mobile)
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check(overflow <= 0, `no horizontal scroll on a phone (${overflow}px)`)
  await shot(mobile, '09-mobile')
  // The phone's dock: in Look and Make, the steps themselves (ADR 0016); the step's panel under the canvas.
  const dock = mobile.locator('nav[data-dock]')
  const slots = async () => (await dock.locator('[data-dock-slot]').allInnerTexts()).map((t) => t.trim()).join()
  check(await dock.isVisible(), 'a phone has the dock at the foot of the screen')
  check((await mobile.locator('[data-step-bar]').count()) === 0 && (await mobile.locator('[data-rail]').count()) === 0, 'and no step bar or tool rail above the canvas')
  check((await slots()) === 'Image,Look,Make,Edit,Export', `Look's dock has Image, Look, Make, Edit and Export (${await slots()})`)
  check((await mobile.locator('[data-step-head="trace"] h2').innerText()) === 'Pick a look' && (await mobile.locator('[data-section="look"] [data-look]').count()) >= 5, 'Look opens on its step: Pick a look, with the looks as tiles')
  check(/Download is just above/.test(await mobile.locator('[data-tip="trace"]').innerText()), 'its first-run tip says where a phone’s Download is')
  check((await mobile.getByRole('radiogroup', { name: 'Image type' }).count()) === 0, 'with no type grid beside the tiles')
  const canvasTop = (await mobile.locator('main > div').first().boundingBox()).y
  await mobile.locator('aside').evaluate((a) => a.scrollTo({ top: 400 }))
  check((await mobile.locator('main > div').first().boundingBox()).y === canvasTop, 'the canvas stays put while the panel scrolls')
  check(await mobile.locator('[data-status-strip] [data-download]').isVisible(), 'Download stays in reach')
  // Make: its cards, and Download follows the card picked.
  await dock.locator('[data-dock-slot=sticker]').click()
  check((await dock.getAttribute('data-dock')) === 'sticker' && (await mobile.locator('[data-make-cards]').isVisible()), 'Make, in the dock, opens the Make cards')
  check((await mobile.locator('aside').evaluate((a) => a.scrollTop)) === 0, 'from the top of the panel')
  await mobile.locator('[data-make-card="plotter"]').click()
  await mobile.locator('[data-status-strip] [data-download="plotter"]').waitFor()
  check((await mobile.locator('[data-status-strip] [data-download]').innerText()).trim() === 'Download DXF', 'picking Pen plotter makes Download save a DXF')
  check(/above the panel/.test(await mobile.locator('[data-make-blurb]').innerText()), 'and the card’s line says where Download is')
  await mobile.locator('[data-make-card="print"]').click()
  await dock.locator('[data-dock-slot=export]').click()
  await mobile.locator('[data-export-dialog][open]').waitFor()
  check(await mobile.locator('[data-export-dialog] [data-export-card="SVG"]').isVisible(), 'Export opens the export dialog, with every file type')
  await mobile.locator('[data-export-dialog]').getByRole('button', { name: 'Close' }).click()
  await dock.locator('[data-dock-slot=trace]').click()
  // The panel's grip: dragged down, the panel tucks away under the canvas, leaving the view row and Download.
  {
    const grip = await mobile.locator('[data-panel-handle]').boundingBox()
    const tall = (await mobile.locator('main > div').first().boundingBox()).height
    await mobile.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await mobile.mouse.down()
    await mobile.mouse.move(grip.x + grip.width / 2, grip.y + 200, { steps: 6 })
    await mobile.mouse.up()
    check((await mobile.locator('aside').getAttribute('data-panel')) === 'gone', 'dragging the panel’s grip down tucks the panel away')
    check(
      (await mobile.locator('main > div').first().boundingBox()).height > tall + 150 &&
        (await mobile.locator('[data-status-strip] [data-download]').isVisible()) &&
        (await mobile.getByRole('radio', { name: 'Vector' }).isVisible()) &&
        (await mobile.locator('[data-section="look"]').isHidden()),
      'the canvas takes the room, with the view row and Download still showing',
    )
    await shot(mobile, '09-mobile-tucked')
    await dock.locator('[data-dock-slot=trace]').click()
    check((await mobile.locator('aside').getAttribute('data-panel')) === null && (await mobile.locator('[data-section="look"]').isVisible()), 'a dock button brings the panel back')
  }
  // A use-case page's link on a phone: the same job as on a wide screen, and the panel says so.
  {
    const gp = await newPage({ width: 390, height: 844 })
    const plotterUrl = new URL(url)
    plotterUrl.searchParams.set('guide', 'plotter')
    await gp.goto(plotterUrl.href)
    await gp.locator('input[type=file]').first().setInputFiles('apps/app/public/samples/blue-jay.webp')
    await traced(gp)
    check((await gp.locator('[data-use="plotter"]').isVisible()) && (await gp.locator('[data-status-strip] [data-download]').innerText()).trim() === 'Download DXF', '?guide=plotter on a phone says what it set up for, and Download saves a DXF')
    await gp.close()
  }
  // Engrave, the Steps list, Image's Download and an opened SVG, on a phone.
  {
    const ep = await newPage({ width: 390, height: 844 })
    await ep.goto(url)
    await trySample(ep)
    await traced(ep)
    const epDock = ep.locator('nav[data-dock]')
    await epDock.locator('[data-dock-slot=sticker]').click()
    await ep.locator('[data-make-card="engrave"]').click()
    await ep.locator('[data-status-strip] [data-download="engrave"]').waitFor()
    check(
      (await ep.getByRole('radiogroup', { name: 'Compare' }).count()) === 0 && (await ep.locator('[data-export-bar] input[type=checkbox]').count()) === 0 && (await ep.locator('[data-status-strip] [data-download]').innerText()).trim() === 'Download engraving',
      'the Engrave card on a phone shows the photo with no views or overlays, and Download saves the engraving',
    )
    await ep.locator('[data-make-card="print"]').click()
    await epDock.locator('[data-dock-slot=edit]').click()
    await ep.locator('[data-mode-button]').click()
    await ep.locator('[data-mode-picker] [data-step="sticker"]').click()
    check((await epDock.getAttribute('data-dock')) === 'sticker' && (await ep.evaluate(() => document.activeElement?.getAttribute('data-dock-slot'))) === 'sticker', 'picking Make in the Steps list goes to Make, with focus on its slot')
    await epDock.locator('[data-dock-slot=clean]').click()
    check((await ep.locator('[data-export-bar] [data-download-png]').innerText()).trim() === 'Download PNG', 'Image’s Download saves the cleaned image as a PNG, as on a wide screen')
    await ep.close()
    const sp = await newPage({ width: 390, height: 844 })
    await sp.goto(url)
    await sp.locator('input[type=file]').first().setInputFiles({ name: 'dot.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="30" fill="#c33"/></svg>') })
    await sp.locator('nav[data-dock]').waitFor()
    await setMode(sp, 'Trace')
    check(await sp.locator('nav[data-dock] [data-dock-slot="clean"]').isDisabled(), 'an opened SVG’s dock has Image dimmed: it has nothing to clean up')
    await sp.close()
  }
  await dock.locator('[data-dock-slot=edit]').click()
  check((await dock.getAttribute('data-dock')) === 'edit', 'Edit, in the dock, switches to Edit shapes')
  check((await dock.locator('[data-dock-slot]').allInnerTexts()).map((t) => t.trim()).join() === 'Select,Direct,Combine,Draw', `Edit's dock has Select, Direct, Combine and Draw (${(await dock.locator('[data-dock-slot]').allInnerTexts()).join()})`)
  check((await mobile.locator('[data-mode-button]').innerText()).trim() === 'Steps', 'with the Steps button at its middle')
  await mobile.locator('[data-mode-button]').click()
  {
    const tops = await mobile.locator('[data-mode-picker] [role=menuitemradio]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
    const names = (await mobile.locator('[data-mode-picker] [role=menuitemradio]').allInnerTexts()).map((t) => t.trim()).join()
    check(names === 'Image,Look,Make,Edit shapes' && new Set(tops).size === 1, `which lists the steps in one row (${names}; ${tops.join()})`)
  }
  await mobile.keyboard.press('Escape')
  await dock.locator('[data-dock-slot=draw]').click()
  check((await mobile.locator('[data-dock-list=draw]').getByRole('menuitemradio').allInnerTexts()).join() === 'Pen,Add node,Delete node,Pencil,Smooth,Width,Shape,Text,Type on a path,Fill,Gradient,Eraser,Scissors,Knife', 'tapping Draw lists its tools')
  {
    const size = mobile.viewportSize()
    await mobile.setViewportSize({ width: 320, height: size.height })
    const boxes = await mobile.locator('[data-dock-list=draw] [role=menuitemradio]').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => [Math.round(r.left), Math.round(r.right)]))
    check(boxes.every(([l, r]) => l >= 0 && r <= 320), `and all of them fit a 320 px phone (${boxes.join(' ')})`)
    await mobile.setViewportSize(size)
  }
  await mobile.locator('[data-dock-list=draw]').getByRole('menuitemradio', { name: 'Shape' }).click()
  check(
    (await mobile.locator('[data-dock-choice=shape]').getByRole('menuitemradio').allInnerTexts()).join() === 'Rectangle,Ellipse,Polygon,Line',
    'picking Shape swaps the list for the shapes',
  )
  await mobile.getByRole('menuitemradio', { name: 'Polygon' }).click()
  check(
    (await mobile.locator('[data-dock-list]').count()) === 0 &&
      (await dock.locator('[data-dock-slot=draw]').innerText()).trim() === 'Draw' &&
      (await dock.locator('[data-dock-slot=draw]').getAttribute('aria-pressed')) === 'true',
    'picking a shape closes the list, and Draw keeps its name',
  )
  check(await mobile.locator('[data-tool-bar=shape]').getByLabel('Sides').isVisible(), 'the canvas’s tool bar shows the polygon’s sides')
  await mobile.locator('[data-tool-more]').click()
  await mobile.waitForTimeout(500)
  check(await mobile.getByRole('radiogroup', { name: 'Shape' }).isVisible(), 'and More opens the panel at the Shape tool’s settings')
  await shot(mobile, '10-mobile-edit')

  // Touch on the edit canvas: two fingers pinch to zoom and one slides to pan, and neither selects; a tap does.
  {
    const tp = await newPage({ width: 390, height: 844 }, 'light', { hasTouch: true, isMobile: true })
    await tp.goto(url)
    await trySample(tp)
    await traced(tp)
    await setMode(tp, 'Edit')
    const cdp = await tp.context().newCDPSession(tp)
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) })
    const selected = () => tp.evaluate(() => Number(document.querySelector('[data-selection-box]')?.getAttribute('data-selection-box') ?? 0))
    const zoom = () => tp.evaluate(() => Number(document.querySelector('.mat').getAttribute('data-zoom')))
    const r = await tp.locator('.mat').boundingBox()
    const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2]
    const z0 = await zoom()
    await touch('touchStart', [[cx - 20, cy]])
    await touch('touchStart', [[cx - 20, cy], [cx + 20, cy]])
    for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 20 - i * 8, cy], [cx + 20 + i * 8, cy]])
    await touch('touchEnd', [])
    await tp.waitForTimeout(200)
    check((await zoom()) > z0 * 2 && (await selected()) === 0, `a pinch on the canvas zooms (${z0}× to ${await zoom()}×) and selects nothing`)
    const scrolled = () => tp.locator('.mat').evaluate((m) => m.scrollLeft + m.scrollTop)
    const s0 = await scrolled()
    await touch('touchStart', [[cx, cy]])
    for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx - i * 10, cy - i * 6]])
    await touch('touchEnd', [])
    await tp.waitForTimeout(200)
    check((await scrolled()) !== s0 && (await selected()) === 0, 'one finger sliding pans the canvas and selects nothing')
    await touch('touchStart', [[cx, cy]])
    await touch('touchEnd', [])
    await tp.waitForTimeout(200)
    check((await selected()) === 1, 'a tap selects the shape under it')
    const undo = tp.getByRole('button', { name: 'Undo' }).first()
    const undoOn = () => undo.isEnabled()
    check(!(await undoOn()), 'and changes nothing')
    // One finger sliding from the selected shape drags it.
    await touch('touchStart', [[cx, cy]])
    for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx + i * 6, cy]])
    await touch('touchEnd', [])
    await tp.waitForTimeout(200)
    check((await undoOn()) && (await selected()) === 1, 'one finger sliding from the selected shape moves it')
    await undo.click()
    await tp.waitForTimeout(200)
    // Clear the selection with a tap where the first pinch landed's margin is, then touch and hold: the press goes through.
    await touch('touchStart', [[r.x + 4, r.y + 4]])
    await touch('touchEnd', [])
    await tp.waitForTimeout(200)
    const before = await selected()
    await touch('touchStart', [[cx, cy]])
    await tp.waitForTimeout(600)
    for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx + i * 6, cy + i * 3]])
    await touch('touchEnd', [])
    await tp.waitForTimeout(200)
    check((await selected()) >= 1 && (await undoOn()), `touch and hold, then slide, works like a mouse drag: it picks up the shape and moves it (${before} → ${await selected()} selected)`)
    // A cancelled touch mid-hold leaves nothing behind.
    await undo.click()
    await tp.waitForTimeout(200)
    await touch('touchStart', [[cx, cy]])
    await touch('touchCancel', [])
    await tp.waitForTimeout(200)
    check(!(await undoOn()), 'a cancelled touch changes nothing')
    await tp.close()
  }
}

// ---- Clean up (#199, #200, #203): edit the image, then trace it --------------
{
  const cp = await newPage({ width: 1280, height: 860 })
  await cp.goto(url)
  await trySample(cp)
  await traced(cp)
  const viewBox = () => cp.evaluate(() => document.querySelector('svg[aria-label="Traced SVG"]')?.getAttribute('viewBox'))
  const size = () => cp.locator('[data-clean-canvas]').getAttribute('data-clean-canvas')
  const traces = () => cp.locator('main').getAttribute('data-traces')
  const first = await viewBox()
  // Fix in image (#208): a shape picked in Edit opens Clean up zoomed on it, its outline picked out.
  await setMode(cp, 'Edit')
  await cp.keyboard.press('v')
  const shape = cp.locator('svg[aria-label="Traced SVG"] path').last()
  // A point on the shape itself: the middle of a notched shape's box can lie just outside it.
  const on = await shape.evaluate((el) => {
    const r = el.getBoundingClientRect()
    for (const fy of [0.35, 0.65, 0.5, 0.2, 0.8])
      for (const fx of [0.35, 0.65, 0.5, 0.2, 0.8]) {
        const x = r.x + r.width * fx
        const y = r.y + r.height * fy
        const at = new DOMPoint(x, y).matrixTransform(el.getScreenCTM().inverse())
        if (el.isPointInFill(at)) return { x, y }
      }
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await cp.mouse.click(on.x, on.y)
  await cp.getByRole('button', { name: 'Fix in image' }).click()
  await cp.locator('[data-clean-canvas]').waitFor()
  await cp.waitForTimeout(300)
  const fz = Number(await cp.locator('[data-clean-canvas]').getAttribute('data-clean-zoom'))
  check(fz > 1, `Fix in image opens Clean up zoomed on the shape (${fz}×)`)
  check((await cp.locator('path[data-focus]').count()) >= 1, 'with its outline picked out')
  const n = await traces()
  await setMode(cp, 'Trace')
  await cp.waitForTimeout(500)
  check((await traces()) === n, 'leaving without a change doesn’t re-trace')
  await setMode(cp, 'Clean up')
  await cp.locator('[data-clean-canvas]').waitFor()
  const rail = cp.locator('[data-rail]')
  check((await rail.getByRole('radio').allInnerTexts()).join() === 'Crop,Straighten,Brush,Eraser,Despeckle,Heal,Fill,Magic wand,Keep,Remove,Detail,Less detail', 'Clean up has Crop, Straighten, Brush, Eraser, Despeckle, Heal, Fill, Magic wand, Keep, Remove, Detail and Less detail in its rail')
  check((await rail.getByRole('radio', { name: 'Keep' }).isDisabled()) && (await rail.getByRole('radio', { name: 'Remove' }).isDisabled()), 'Keep and Remove wait for Remove the background')
  check((await size()) === '640x640', `Clean up shows the image at its own size (${await size()})`)
  // The crop fields are there from the start, showing the whole image, so a crop can be typed.
  const cropW = cp.getByLabel('Crop width')
  check((await cropW.inputValue()) === '640' && (await cp.locator('[data-crop-fields] ~ div').getByRole('button', { name: 'Crop', exact: true }).isDisabled()), 'the crop fields show the whole image before any box is drawn')
  await cropW.fill('320')
  check((await cp.locator('[data-crop-draft]').count()) === 1, 'typing a width makes the crop box')
  await cp.locator('[data-crop-fields] ~ div').getByRole('button', { name: 'Cancel' }).click()
  await cp.getByLabel('Crop left').fill('100')
  check((await cp.getByLabel('Crop left').inputValue()) === '100' && (await cropW.inputValue()) === '540', `typing Left first makes a box from there to the edge (${await cp.getByLabel('Crop left').inputValue()}, ${await cropW.inputValue()} wide)`)
  await cp.locator('[data-crop-fields] ~ div').getByRole('button', { name: 'Cancel' }).click()
  // Crop: draw a box, then apply it.
  const ov = await cp.locator('[data-clean-overlay]').boundingBox()
  await cp.mouse.move(ov.x + ov.width * 0.25, ov.y + ov.height * 0.25)
  await cp.mouse.down()
  await cp.mouse.move(ov.x + ov.width * 0.75, ov.y + ov.height * 0.5, { steps: 4 })
  await cp.mouse.up()
  check((await cp.locator('[data-crop-draft]').count()) === 1, 'dragging on the image draws a crop box')
  await cp.keyboard.press('Enter')
  check((await size()) === '320x160', `Enter crops to the box (${await size()})`)
  await cp.keyboard.press(`${MOD}+z`)
  check((await size()) === '640x640', 'Undo puts the crop back')
  await cp.keyboard.press(`${MOD}+Shift+z`)
  check((await size()) === '320x160', 'Redo crops again')
  await openRow(cp, 'rotate')
  await cp.getByRole('button', { name: '⟳ 90°' }).click()
  check((await size()) === '160x320', 'a quarter turn swaps width and height')
  await openRow(cp, 'levels')
  await cp.getByRole('checkbox', { name: 'Black and white only' }).check()
  // Brush and eraser (#202): a stroke paints, undoes as one step, and the eraser paints the background back.
  const pixel = (fx, fy) =>
    cp.evaluate(
      ([fx, fy]) => {
        const c = document.querySelector('[data-clean-canvas] canvas')
        const d = c.getContext('2d').getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data
        return Array.from(d).join()
      },
      [fx, fy],
    )
  const stroke = async (y) => {
    const box = await cp.locator('[data-clean-overlay]').boundingBox()
    await cp.mouse.move(box.x + box.width * 0.3, box.y + box.height * y)
    await cp.mouse.down()
    await cp.mouse.move(box.x + box.width * 0.7, box.y + box.height * y, { steps: 8 })
    await cp.mouse.up()
  }
  await cp.keyboard.press('b')
  check((await cp.locator('[data-brush-fields="brush"]').count()) === 1, 'B picks the brush, with its size, hardness and color')
  check(!(await cp.locator('[data-brush-bar]').isVisible()), 'the phone’s brush bar stays hidden on a wide screen')
  await cp.locator('[data-brush-fields]').getByLabel('Brush color', { exact: true }).fill('#ff0000')
  const corner = await pixel(0.01, 0.01)
  await stroke(0.5)
  check((await pixel(0.5, 0.5)) === '255,0,0,255', `a brush stroke paints in the brush’s color (${await pixel(0.5, 0.5)})`)
  await cp.keyboard.press(`${MOD}+z`)
  check((await pixel(0.5, 0.5)) !== '255,0,0,255', 'Undo takes the stroke away')
  await cp.keyboard.press(`${MOD}+Shift+z`)
  check((await pixel(0.5, 0.5)) === '255,0,0,255', 'Redo paints it again')
  // Alt-click picks the colour under the pointer.
  const ovb = await cp.locator('[data-clean-overlay]').boundingBox()
  await cp.keyboard.down('Alt')
  await cp.mouse.click(ovb.x + ovb.width * 0.5, ovb.y + ovb.height * 0.5)
  await cp.keyboard.up('Alt')
  check((await cp.locator('[data-brush-colour]').innerText()) === '#ff0000', `Alt-click picks the brush color from the image (${await cp.locator('[data-brush-colour]').innerText()})`)
  await cp.keyboard.press('e')
  for (let i = 0; i < 3; i++) await cp.keyboard.press(']')
  await stroke(0.5)
  check((await pixel(0.5, 0.5)) === corner, `the eraser paints the background color back (${await pixel(0.5, 0.5)} vs ${corner})`)
  // Heal (#206): a red mark painted, then healed away from the pixels round it.
  await cp.keyboard.press('b')
  await stroke(0.3)
  check((await pixel(0.5, 0.3)) === '255,0,0,255', 'a red mark to heal')
  await cp.keyboard.press('j')
  check((await cp.locator('[data-brush-fields="heal"]').count()) === 1, 'J picks Heal')
  await stroke(0.3)
  // The image is black and white here (the threshold), so what heals in is black or white too.
  check(['0,0,0,255', '255,255,255,255'].includes(await pixel(0.5, 0.3)), `Heal fills the mark in from around it (${await pixel(0.5, 0.3)})`)
  await cp.keyboard.press('d')
  check((await cp.locator('[data-brush-fields="despeckle"]').count()) === 1, 'D picks Despeckle')
  // Fill and the magic wand (#205): a click fills the area it's in; the wand selects, then fills.
  const click = async (fx, fy, opts) => {
    const box = await cp.locator('[data-clean-overlay]').boundingBox()
    await cp.mouse.click(box.x + box.width * fx, box.y + box.height * fy, opts)
  }
  await cp.keyboard.press('g')
  await cp.locator('[data-fill-fields]').getByLabel('Brush color', { exact: true }).fill('#00ff00')
  await click(0.02, 0.02)
  check((await pixel(0.02, 0.02)) === '0,255,0,255', `Fill fills the area clicked in the brush color (${await pixel(0.02, 0.02)})`)
  await cp.keyboard.press(`${MOD}+z`)
  check((await pixel(0.02, 0.02)) === corner, 'Undo takes the fill away')
  // The click left the image focused: Space is still the pan, and fills nothing.
  await cp.keyboard.press('Space')
  check((await pixel(0.02, 0.02)) === corner && (await cp.locator('[data-crosshair]').count()) === 0, 'Space after a click fills nothing, and shows no crosshair')
  // From the keyboard: arrows show the crosshair and move it to the corner, Enter fills there.
  for (let i = 0; i < 30; i++) await cp.keyboard.press('Shift+ArrowLeft')
  for (let i = 0; i < 30; i++) await cp.keyboard.press('Shift+ArrowUp')
  check((await cp.locator('[data-crosshair]').getAttribute('data-crosshair')) === '0,0', `the arrows move Fill's crosshair (${await cp.locator('[data-crosshair]').getAttribute('data-crosshair')})`)
  await cp.keyboard.press('Enter')
  check((await pixel(0.02, 0.02)) === '0,255,0,255', `Enter fills under the crosshair (${await pixel(0.02, 0.02)})`)
  await cp.keyboard.press(`${MOD}+z`)
  await cp.keyboard.press('w')
  await click(0.02, 0.02)
  const selected = () => cp.locator('[data-wand-selection]').getAttribute('data-wand-selection').catch(() => null)
  check(Number(await selected()) > 0, `the magic wand selects the area clicked (${await selected()} px)`)
  await cp.keyboard.press('Escape')
  check((await cp.locator('[data-wand-selection]').count()) === 0, 'Esc deselects')
  await click(0.02, 0.02)
  await cp.locator('[data-wand-actions]').getByRole('button', { name: 'Fill', exact: true }).click()
  check((await pixel(0.02, 0.02)) === '0,255,0,255' && (await cp.locator('[data-wand-selection]').count()) === 0, 'Fill fills the selection and puts it away')
  await cp.keyboard.press(`${MOD}+z`)
  // Zoom: the buttons, and Fit back.
  const zoom = () => cp.locator('[data-clean-canvas]').getAttribute('data-clean-zoom').then(Number)
  await cp.getByRole('button', { name: 'Zoom in' }).click()
  check((await zoom()) > 1, `Zoom in enlarges the image (${await zoom()}×)`)
  await cp.getByRole('button', { name: 'Fit', exact: true }).click()
  check((await zoom()) === 1, 'Fit shows the whole image again')
  const download = cp.waitForEvent('download')
  await cp.getByRole('button', { name: 'Download PNG' }).click()
  check((await download).suggestedFilename() === 'sample-badge-cleaned.png', 'Download PNG saves the cleaned image')
  await shot(cp, '20-clean-up')
  // Nothing re-traces until you leave; leaving traces the cleaned image.
  const before = await traces()
  check((await viewBox()) === first, 'the trace waits while you clean up')
  await setMode(cp, 'Trace')
  await cp.waitForFunction((n) => document.querySelector('main')?.dataset.traces !== n, before, { timeout: 30000 }).catch(() => {})
  const [, , w, h] = ((await viewBox()) ?? '').split(' ').map(Number)
  check(h === 2 * w, `leaving Clean up traces the cleaned image (${w} × ${h})`)
  const inks = await cp.locator(INKS).count()
  check(inks > 0 && inks <= 2, `the threshold leaves black and white to trace (${inks} inks)`)
  // The clean-up is saved with the session.
  await cp.waitForTimeout(1500)
  await cp.reload()
  await traced(cp)
  const [, , rw, rh] = ((await viewBox()) ?? '').split(' ').map(Number)
  check(rw === w && rh === h, 'a reload restores the clean-up and traces it again')
  // Over shape edits, the first clean-up change asks, and one Undo brings back both.
  await setMode(cp, 'Edit')
  await cp.keyboard.press(`${MOD}+a`)
  await cp.keyboard.press('Delete')
  const left = await cp.locator('path[data-path-id]').count()
  await setMode(cp, 'Clean up')
  await openRow(cp, 'rotate')
  await cp.getByRole('button', { name: 'Flip ↔' }).click()
  const discard = cp.getByRole('button', { name: 'Discard edits and clean up' })
  check(await discard.isVisible(), 'cleaning up over shape edits asks first')
  await discard.click()
  await cp.keyboard.press(`${MOD}+z`)
  await setMode(cp, 'Edit')
  check((await cp.locator('path[data-path-id]').count()) === left, 'one Undo brings the shape edits back')
  await setMode(cp, 'Clean up')
  await openRow(cp, 'cleaned')
  await cp.getByRole('button', { name: 'Undo all clean-up' }).click()
  const again = cp.getByRole('button', { name: 'Discard edits and clean up' })
  if (await again.isVisible()) await again.click()
  await setMode(cp, 'Trace')
  await cp.waitForFunction((v) => document.querySelector('svg[aria-label="Traced SVG"]')?.getAttribute('viewBox') === v, first, { timeout: 30000 }).catch(() => {})
  check((await viewBox()) === first, 'undoing all clean-up traces the original again')
  await cp.close()

  // On a phone: the brush's settings ride along under the image, and two fingers pinch to zoom.
  const pp = await newPage({ width: 390, height: 844 })
  await pp.goto(url)
  await trySample(pp)
  await traced(pp)
  await setMode(pp, 'Clean up')
  await pp.locator('[data-clean-canvas]').waitFor()
  await pp.locator('[data-dock-slot=brush]').click()
  check(await pp.locator('[data-brush-bar]').isVisible(), 'on a phone the brush’s size, hardness and color sit under the image')
  const pinched = await pp.evaluate(() => {
    const box = document.querySelector('[data-clean-canvas]')
    const r = box.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const fire = (type, id, x) => box.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: cy, button: 0, buttons: 1 }))
    fire('pointerdown', 1, cx - 20)
    fire('pointerdown', 2, cx + 20)
    fire('pointermove', 1, cx - 60)
    fire('pointermove', 2, cx + 60)
    fire('pointerup', 1, cx - 60)
    fire('pointerup', 2, cx + 60)
    // Pointer moves render at React's continuous priority: give them a moment.
    return new Promise((done) => setTimeout(() => done(Number(box.getAttribute('data-clean-zoom'))), 150))
  })
  check(pinched > 2, `a two-finger pinch zooms the image (${pinched}×), and paints nothing`)
  check(await pp.getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' }).isDisabled(), 'the pinch’s first finger left no stroke behind')
  await pp.close()
}

// ---- A short window: a phone held sideways, or a laptop at 200% ------------------------------------------------
{
  const sw = await newPage({ width: 844, height: 390 }, 'light', { hasTouch: true, isMobile: true })
  await sw.goto(url)
  await trySample(sw)
  await traced(sw)
  // The page scrolls instead of squeezing the panel above the dock: its last setting can be brought into view.
  await sw.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight))
  const { panel, dock, top } = await sw.evaluate(() => {
    const aside = document.querySelector('aside')
    const dockEl = document.querySelector('nav[data-dock]')
    const last = [...aside.querySelectorAll('button, input, select')].filter((e) => e.offsetParent).at(-1)
    return { panel: Math.round(aside.getBoundingClientRect().height), dock: Math.round(innerHeight - (dockEl?.getBoundingClientRect().top ?? innerHeight)), top: Math.round(last?.getBoundingClientRect().bottom ?? Infinity) }
  })
  check(panel > 200 && top <= 390 - dock, `on a short screen the settings scroll into view above the dock (panel ${panel} px, last control ends at ${top} px)`)
  // Another step from the dock opens at its top, under the header, though the page was scrolled down.
  await sw.locator('nav[data-dock] [data-dock-slot="sticker"]').click()
  await sw.waitForTimeout(300)
  const panelTop = await sw.evaluate(() => Math.round(document.querySelector('aside').getBoundingClientRect().top))
  check(panelTop >= 56 && panelTop < 390, `a dock step opens at its top on a short screen (panel top at ${panelTop} px)`)
  await sw.close()
}
