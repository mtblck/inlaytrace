/** The desktop part: the sample traced on a wide screen, settings, exports, exact shapes and gradients. Run by verify.mjs. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { alphaAt, check, closeExport, editorChecks, exportSvg, fileMenu, fixturePng, INKS, MOD, modeOf, newPage, openRow, pickTool, pointOn, chooseLook, retrace, rulerMenu, SCRIPTS, setMode, setView, shot, traced, trySample, VECTOR } from './kit.mjs'
import { shots, url } from './args.mjs'

// ---- Desktop, sample image ------------------------------------------------
{
  const page = await newPage({ width: 1440, height: 900 })
  // Inlay is free (ADR 0004): the app has no reason to call its API.
  const apiRequests = []
  page.on('request', (r) => new URL(r.url()).pathname.startsWith('/api/') && apiRequests.push(new URL(r.url()).pathname))
  const response = await page.goto(url)
  check(response?.ok(), `page loads (${response?.status()})`)
  const csp = response?.headers()['content-security-policy'] ?? ''
  check(!csp.includes("'wasm-unsafe-eval'"), "the app page's CSP allows no WebAssembly (only the AI worker may)")
  check(/worker-src[^;]*'self'/.test(csp) && !csp.includes("'sha256-"), "the app gets its own CSP (workers allowed), not the site's")
  check((await page.getByRole('link', { name: 'Inlay', exact: true }).getAttribute('href')) === '/', 'the Inlay wordmark leads to the landing page')
  const privacyLink = page.getByRole('navigation', { name: 'About Inlay' }).getByRole('link', { name: 'Privacy' })
  check((await privacyLink.getAttribute('href')) === '/privacy/' && (await privacyLink.getAttribute('target')) === '_blank', 'the app links to the privacy page, in a new tab')
  check((await page.getByRole('navigation', { name: 'About Inlay' }).getByRole('link', { name: /Support/ }).count()) === 0, 'the sidebar footer leaves Support to the header')
  await shot(page, '01-empty')

  await trySample(page)
  await traced(page)
  check(await page.evaluate(() => !!document.activeElement?.closest('[data-stage-region]')), 'after a sample opens, focus is on the drawing, not the page')
  const pathCount = await page.locator(VECTOR).count()
  check(pathCount > 3, `sample traced into ${pathCount} paths`)
  const inkCount = await page.locator(INKS).count()
  check(inkCount >= 5 && inkCount <= 8, `logo preset found ${inkCount} inks (5 in the art, cap 8)`)
  await shot(page, '02-split')

  // Rulers: drag a guide out of the top ruler; it soft-snaps to the center, and dropping it back on the ruler removes it.
  {
    await rulerMenu(page, 'Show rulers')
    const top = page.locator('[data-ruler="top"]')
    const t = await top.boundingBox()
    const mid = await page.locator('[data-ruler="left"] [data-ruler-center]').boundingBox()
    const cy = mid.y + mid.height / 2
    await page.mouse.move(t.x + 200, t.y + 10)
    await page.mouse.down()
    await page.mouse.move(t.x + 200, cy - 60, { steps: 4 })
    await page.mouse.move(t.x + 200, cy + 4, { steps: 2 })
    await page.mouse.up()
    const guide = page.getByRole('slider', { name: 'Horizontal guide' })
    check((await guide.getAttribute('aria-valuetext')) === 'Center', `a guide dragged out of the top ruler snaps to the center (${await guide.getAttribute('aria-valuetext')})`)
    await guide.focus()
    await page.keyboard.press('Shift+ArrowDown')
    check((await guide.getAttribute('aria-valuetext')) === 'Y 330', `Shift ↓ moves the guide 10 px (${await guide.getAttribute('aria-valuetext')})`)
    const g = await guide.boundingBox()
    await page.mouse.move(t.x + 300, g.y + g.height / 2)
    await page.mouse.down()
    await page.mouse.move(t.x + 300, t.y + 6, { steps: 4 })
    await page.mouse.up()
    check((await page.locator('[data-guide-id]').count()) === 0, 'dropping a guide on its ruler removes it')
    // The Rulers dropdown: hide the guides, clear them, and read the rulers in inches at the export size (640 px = 6.67 in).
    await page.locator('[data-ruler="top"]').focus()
    await page.keyboard.press('Enter')
    check((await page.locator('[data-guide-id]').count()) === 1, 'Enter on a ruler adds a guide (for the checks below)')
    await rulerMenu(page, 'Show guides')
    check((await page.locator('[data-guide-id]').count()) === 0 && (await page.locator('[data-guides]').getAttribute('data-guides')) === '1', 'Show guides, unticked, hides the guides and keeps them')
    await rulerMenu(page, 'Show guides')
    check((await page.locator('[data-guide-id]').count()) === 1, 'and ticked again shows them')
    await rulerMenu(page, 'Clear guides')
    check((await page.locator('[data-guides]').getAttribute('data-guides')) === '0', 'Clear guides removes them')
    const numbers = async () => (await top.locator('text').allTextContents()).map(Number)
    const pxMax = Math.max(...(await numbers()))
    await rulerMenu(page, 'Inches')
    const inMax = Math.max(...(await numbers()))
    check(pxMax >= 400 && inMax > 3 && inMax < 12, `the rulers read in inches at the export size (up to ${pxMax} in pixels, ${inMax} in inches)`)
    await rulerMenu(page, 'Pixels')
    await rulerMenu(page, 'Show rulers')
    check((await top.count()) === 0, 'Show rulers, unticked, hides the rulers again')
  }

  // The view: Split to compare, then Vector once editing starts, unless you chose.
  const viewIs = async (name) => (await page.getByRole('radiogroup', { name: 'Compare' }).getByRole('radio', { name, exact: true }).getAttribute('aria-checked')) === 'true'
  check(await viewIs('Split'), 'a new image opens on Split')
  // The studio's steps (ADR 0016): Image, Look and Make in the header, Edit shapes a toggle over the canvas.
  const steps = (await page.locator('[data-step-bar]').getAttribute('data-steps')).split(' ')
  check(steps.join() === 'clean,trace,sticker' && (await page.locator('[data-step-bar] [aria-current="step"]').getAttribute('data-step')) === 'trace', `the header's steps are Image, Look and Make, on Look (${steps.join(', ')})`)
  check((await page.locator('[data-rail]').count()) === 0 && (await page.locator('[data-context-bar]').count()) === 0 && (await page.locator('[data-panel-toggle]').count()) === 0, 'Look has no tool rail, context bar or icon rail')
  check((await page.locator('[data-step-head]').getByText('Step 2 of 3').count()) === 1 && (await page.locator('[data-step-next="sticker"]').isVisible()), 'the panel says which step this is and leads on to Make')
  await setMode(page, 'Edit')
  check(await viewIs('Vector'), 'starting to edit switches to Vector, hiding the original')
  check((await modeOf(page)) === 'edit' && (await page.locator('[data-step-bar] [aria-current="step"]').getAttribute('data-step')) === 'trace', 'Edit shapes keeps Look lit in the steps')
  const rail = page.locator('[data-rail]')
  {
    const r = await rail.boundingBox()
    const st = await page.locator('[data-stage]').boundingBox()
    check(r && st && Math.abs(st.x - (r.x + r.width)) < 1, `the canvas starts where the docked rail ends (${r && r.x + r.width} vs ${st && st.x})`)
  }
  check((await rail.getByRole('radio').count()) === 11 && (await rail.getByRole('button', { name: 'Undo' }).count()) === 0, 'Edit shapes shows the tool rail: Select (with Direct select and the lassos in its slot), Builder, Mirror, Fill, Gradient, Pen, Pencil, Width, Shape, Text and Eraser (with the Scissors and the Knife)')
  {
    // The rail shows icons with names, or icons only; the tools keep their names either way.
    const named = (await rail.boundingBox()).width
    await rail.getByRole('button', { name: 'Icons only' }).click()
    const slim = (await rail.boundingBox()).width
    check(slim < 60 && named > 150 && (await rail.getByRole('radio', { name: 'Select', exact: true }).count()) === 1, `the rail names its tools, and Icons only narrows it (${named} -> ${slim} px)`)
    await rail.getByRole('button', { name: 'Show tool names' }).click()
    check((await rail.boundingBox()).width === named, 'Show tool names widens it again')
  }
  // Over the canvas while editing: Undo and Redo, the rulers, and Done editing.
  check((await page.locator('[data-stage]').getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' }).count()) === 1 && (await page.locator('[data-edit-done]').isVisible()), 'Undo, Redo and Done editing float over the canvas')
  {
    // Select's slot holds Direct select and the lassos: a held press opens them, and letting go over one picks it.
    const slot = rail.locator('[data-tool-group~="select"]')
    const b = await slot.boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(500)
    const menu = page.locator('[data-tool-menu]')
    const names = await menu.getByRole('menuitemradio').allInnerTexts()
    check(names.map((t) => t.trim()).join(', ') === 'Select, Direct select, Lasso, Node lasso, Magic wand', `holding Select offers its tools (${names.join(', ')})`)
    const lassoItem = await menu.getByRole('menuitemradio', { name: 'Lasso', exact: true }).boundingBox()
    await page.mouse.move(lassoItem.x + 20, lassoItem.y + lassoItem.height / 2, { steps: 4 })
    await page.mouse.up()
    check((await menu.count()) === 0 && (await rail.getByRole('radio', { name: 'Lasso', exact: true }).getAttribute('aria-checked')) === 'true', 'letting go over Lasso picks it, and the slot shows it')
    await slot.click({ button: 'right' })
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    check((await rail.getByRole('radio', { name: 'Node lasso', exact: true }).getAttribute('aria-checked')) === 'true', 'a right-click opens the list too, and the arrows and Enter pick from it')
    await page.keyboard.press('Escape')
  }
  await pickTool(page, 'Direct select')
  check((await page.locator('#panel-edit h2').first().innerText()) === 'Direct select', 'the panel follows the rail’s tool')
  // Leaving Edit puts its tools away: back on Select, nothing selected, so Delete can't act unseen.
  await page.keyboard.press(`${MOD}+a`)
  const shapesBefore = await page.locator('path[data-path-id]').count()
  check((await page.locator('[data-selection-box]').count()) > 0, 'a selection in Edit mode (for the check below)')
  await setMode(page, 'Trace')
  check((await page.locator('[data-rail]').getByRole('radio', { name: 'Select', exact: true }).count()) === 0 && (await page.locator('[data-selection-box]').count()) === 0, 'leaving Edit puts its tools away and clears the selection')
  await page.keyboard.press('Delete')
  check((await page.locator('path[data-path-id]').count()) === shapesBefore, 'Delete in Trace mode removes nothing')
  await setMode(page, 'Edit')
  check((await rail.getByRole('radio', { name: 'Select', exact: true }).getAttribute('aria-checked')) === 'true', 'coming back to Edit starts on Select')
  await setView(page, 'Split')
  await setMode(page, 'Trace')
  await setMode(page, 'Edit')
  check(await viewIs('Split'), 'a view picked afterwards sticks')
  await setMode(page, 'Trace')

  for (const mode of ['Difference', 'Vector']) {
    await setView(page, mode)
    await shot(page, `03-${mode.toLowerCase()}`)
  }
  await setView(page, 'Split')

  // The Look step: five looks as tiles, Centerline, Pixel art and Low-poly behind More looks, every name in full.
  const lookTiles = await page.getByRole('radiogroup', { name: 'Look' }).getByRole('radio').evaluateAll((els) => els.map((e) => e.dataset.look).join())
  check(lookTiles === 'logo,illustration,outline,lineart,photo' && (await page.locator('[data-more-looks]').isVisible()), `the Look step shows five looks, Outline art among them, and More looks for the rest (${lookTiles})`)
  await page.locator('[data-more-looks]').click()
  const focusedLook = await page.waitForFunction(() => document.activeElement?.dataset.look, null, { timeout: 2000 }).then((h) => h.jsonValue()).catch(() => null)
  check(focusedLook === 'centerline' && (await page.locator('[data-look="pixel"]').count()) === 1 && (await page.locator('[data-look="lowpoly"]').count()) === 1, `More looks adds Centerline, Pixel art and Low-poly, with focus on the first (${focusedLook})`)
  const cutNames = await page.locator('[data-look] > span:last-child').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))
  check(cutNames.length === 0, `every look's name fits its tile (${cutNames.join(', ') || 'none cut off'})`)
  // Preset change re-traces.
  await chooseLook(page, /Line art/)
  check((await page.locator(INKS).count()) === 1, 'line art traces to a single ink')
  await chooseLook(page, /Pixel art/)
  {
    // Pixel art goes through Inlay's staircase: every coordinate a whole pixel, only straight lines.
    const ds = await page.locator(VECTOR).evaluateAll((els) => els.map((e) => e.getAttribute('d')))
    const fractional = ds.join(' ').match(/\d+\.\d+/g) ?? []
    check(ds.length > 3 && fractional.length === 0 && !ds.some((d) => /[CQSA]/i.test(d)), `pixel art is drawn on whole pixels with straight lines (${ds.length} paths)`)
  }
  await chooseLook(page, /^Poster/)
  {
    // Poster is Inlay too (#53): a quantized palette, stacked by default (cut out loses accuracy on photos); Cut out re-traces with holes cut.
    const stacked = await page.locator(VECTOR).count()
    check(stacked > 3, `Poster traces with Inlay, no WebAssembly (${stacked} paths)`)
    await openRow(page, 'adjust')
    const shapes = page.getByRole('radiogroup', { name: 'Shapes' })
    check((await shapes.getByRole('radio', { name: 'Stacked' }).getAttribute('aria-checked')) === 'true', 'Poster stacks shapes by default')
    await retrace(page, () => shapes.getByRole('radio', { name: 'Cut out' }).click())
    const subpaths = await page.locator(VECTOR).evaluateAll((els) => els.reduce((n, e) => n + (e.getAttribute('d').match(/M/g) ?? []).length, 0))
    check(subpaths > stacked, `Cut out gives shapes with holes (${subpaths} subpaths in ${await page.locator(VECTOR).count()} paths)`)
  }
  await chooseLook(page, /^Logo/)

  // ---- Colours: replace and remove ------------------------------------------
  await setMode(page, 'Edit')
  const firstInk = page.locator(INKS).first()
  const bgHex = await firstInk.getAttribute('data-ink')
  await openRow(page, 'colors')
  // A color change is an ink edit over the same trace (lib/doc.ts): no retrace, every shape where it was. A retrace
  // would give the same shapes, so what's watched is the status line: "Tracing…" never shows (components/Tracing.tsx).
  const geometry = () => page.locator(VECTOR).evaluateAll((els) => els.map((e) => e.getAttribute('d')).join('|'))
  const geometryBefore = await geometry()
  await page.evaluate(() => {
    window.__retraced = false
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (/Tracing/.test(n.textContent ?? '')) window.__retraced = true
    }).observe(document.body, { childList: true, subtree: true, characterData: true })
  })
  await page.locator(INKS).nth(1).locator('input[type=color]').fill('#123456')
  check((await page.locator(`${VECTOR}[fill="#123456"]`).count()) > 0, 'replacing a color updates the preview')
  await page.waitForTimeout(800)
  check(!(await page.evaluate(() => window.__retraced)) && (await geometry()) === geometryBefore, 'and only recolors: no retrace, every shape unchanged')
  // The hex and shape count select every shape traced in that color, recolored or not, and light its row.
  const secondInk = page.locator(INKS).nth(1)
  const pick = secondInk.locator('[data-select-ink]')
  const inkShapes = Number((await pick.innerText()).match(/(\d+) shapes?/)?.[1])
  await pick.click()
  const picked = Number(await page.locator('[data-selection-box]').getAttribute('data-selection-box').catch(() => 0))
  check(picked === inkShapes && (await secondInk.getAttribute('aria-current')) === 'true', `clicking a color's hex selects all its shapes (${picked} of ${inkShapes})`)
  await firstInk.getByRole('button', { name: /^Remove/ }).click()
  await page.getByText('Restore all').waitFor()
  check((await page.locator(`${VECTOR}[fill="${bgHex}"]`).count()) === 0, `removing ${bgHex} drops its shapes`)
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Restore '), null, { timeout: 3000 }).catch(() => {})
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)
  check(focused === `Restore ${bgHex}`, `focus moves to Restore where Remove was, not to the page (${focused})`)
  await shot(page, '04-colours-edited')

  // Export.
  await page.getByText(/Traced in [\d,]+ ms$/).waitFor() // optimised numbers are in
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()])
  const svg = readFileSync(await download.path(), 'utf8')
  check(download.suggestedFilename() === 'sample-badge.svg', `download named ${download.suggestedFilename()}`)
  check(/<svg[^>]*viewBox="0 0 640 640"/.test(svg), 'exported SVG has a viewBox')
  check(svg.includes('#123456'), 'export carries the replaced color')
  const corner = await alphaAt(page, svg, 2, 2)
  check(corner === 0, `removed background exports as transparent (corner alpha ${corner})`)
  const sizeShown = await page.locator('[data-stat="size"]').innerText()
  console.log(`         exported ${svg.length.toLocaleString()} bytes, panel shows ${sizeShown}`)

  await openRow(page, 'export')
  const [zip] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download layers' }).click()])
  check(zip.suggestedFilename() === 'sample-badge-layers.zip', 'layers download is a zip')
  await closeExport(page)

  // ---- Background: behind everything, shows where a colour was removed ---------
  await openRow(page, 'colors')
  await page.getByRole('button', { name: 'Add background' }).click()
  await page.getByLabel('Background color').fill('#ff00ff')
  check((await page.locator('svg[aria-label="Traced SVG"] rect[data-background]').getAttribute('fill')) === '#ff00ff', 'background shows in the preview')
  await setView(page, 'Vector')
  await shot(page, '04c-background')
  const withBg = await exportSvg(page)
  // SVGO may write the rect as a path and shorten the colour; either way it comes first.
  check(/<svg[^>]*>\s*<(rect|path)[^>]*fill="#(ff00ff|f0f)"/.test(withBg), 'background exports as the first element')
  check((await alphaAt(page, withBg, 2, 2)) === 255, 'the removed color now shows the background')
  await page.keyboard.press('Control+z')
  check((await page.locator('svg[aria-label="Traced SVG"] rect[data-background]').getAttribute('fill')) === '#ffffff', 'Undo reverts the color first')
  await page.keyboard.press('Control+z')
  await page.getByRole('button', { name: 'Add background' }).waitFor()
  check((await page.locator('rect[data-background]').count()) === 0, 'then takes the background away')

  // ---- Eyedropper and merge ------------------------------------------------------
  {
    const hexOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
    const apart = (a, b) => Math.max(...hexOf(a).map((v, i) => Math.abs(v - hexOf(b)[i])))
    // Pick, for ink 3, the colour under the middle of an ink-4 shape.
    const target = page.locator(INKS).nth(2)
    const targetHex = await target.getAttribute('data-ink')
    const sourceHex = await page.locator(INKS).nth(3).getAttribute('data-ink')
    const sourceId = await page.locator(`${VECTOR}[fill="${sourceHex}"]`).first().evaluate((el) => {
      const i = [...el.parentNode.querySelectorAll('path')].indexOf(el)
      return document.querySelectorAll('path[data-path-id]')[i].dataset.pathId
    })
    const spot = await pointOn(page, sourceId)
    await target.getByRole('button', { name: /Pick a color/ }).click()
    await page.locator('[data-picking]').waitFor()
    await page.keyboard.press('Escape')
    check((await page.locator('[data-picking]').count()) === 0, 'Esc puts the eyedropper away')
    // From the keyboard (#223): arm it, Tab to the image, Esc; focus goes back to the pipette, not the page.
    const pipette = target.getByRole('button', { name: /Pick a color/ })
    await pipette.focus()
    await page.keyboard.press('Enter')
    await page.locator('[data-picker]').focus()
    await page.keyboard.press('Escape')
    check(await pipette.evaluate((el) => el === document.activeElement), 'putting the eyedropper away from the image hands focus back to its button')
    await target.getByRole('button', { name: /Pick a color/ }).click()
    await page.mouse.click(spot.x, spot.y)
    const shown = (await target.locator('.font-mono').first().innerText()).trim()
    check(shown !== targetHex && apart(shown, sourceHex) <= 24, `the eyedropper picks from the original: ${targetHex} → ${shown} (the ${sourceHex} area)`)
    await page.keyboard.press('Control+z')
    check((await target.locator('.font-mono').first().innerText()).trim() === targetHex, 'one Undo takes the picked color back')

    // Merge ink 4 into ink 3: one fewer colour, listed as merged, and Unmerge brings it back.
    const before = await page.locator(INKS).count()
    await retrace(page, async () => {
      await page.locator(INKS).nth(3).getByRole('button', { name: /^Merge/ }).click()
      await page.getByRole('button', { name: `Merge into ${targetHex}` }).click()
    })
    const after = await page.locator(INKS).count()
    check(after === before - 1 && (await page.locator(`[data-merged="${sourceHex}"]`).count()) === 1, `merging re-traces with one color fewer (${before} → ${after})`)
    check((await page.locator(`${VECTOR}[fill="${sourceHex}"]`).count()) === 0, 'and no shape keeps the merged color')
    await shot(page, '04f-merged')
    await retrace(page, () => page.getByRole('button', { name: `Unmerge ${sourceHex}` }).click())
    check((await page.locator(INKS).count()) === before, 'Unmerge brings the color back')
  }
  await setView(page, 'Split')

  // ---- Export size and formats ------------------------------------------------------
  {
    await openRow(page, 'export')
    await shot(page, '04g-export-options')
    await page.getByLabel('Export unit').selectOption('mm')
    const w = page.getByLabel('Export width')
    const h = page.getByLabel('Export height')
    check(Math.abs(Number(await w.inputValue()) - (640 * 25.4) / 96) < 0.02, `switching to mm converts the size (${await w.inputValue()} mm for 640 px)`)
    await w.fill('100')
    check(Number(await h.inputValue()) === 100, 'height follows the drawing’s proportions (100 × 100 mm)')
    const svgMm = await exportSvg(page)
    check(/^<svg[^>]* width="100mm" height="100mm"/.test(svgMm) && /viewBox="0 0 640 640"/.test(svgMm), 'the SVG opens at 100 mm and keeps its viewBox')
    const grab = async (name) => {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name, exact: true }).click()])
      const buf = readFileSync(await dl.path())
      if (shots) writeFileSync(join(shots, dl.suggestedFilename()), buf)
      return { buf, name: dl.suggestedFilename() }
    }
    const pdf = await grab('Download PDF')
    const pdfText = pdf.buf.toString('latin1')
    const pt = Math.round(((100 * 72) / 25.4) * 1000) / 1000
    check(pdf.name === 'sample-badge.pdf' && pdfText.startsWith('%PDF-1.4') && pdfText.includes(`/MediaBox [0 0 ${pt} ${pt}]`), `PDF downloads as a ${pt} pt page (100 mm)`)
    const eps = await grab('Download EPS')
    check(eps.name === 'sample-badge.eps' && eps.buf.toString().startsWith('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 284 284'), 'EPS downloads with a 100 mm bounding box')
    const dxf = await grab('Download DXF')
    const dxfText = dxf.buf.toString()
    check(dxf.name === 'sample-badge.dxf' && dxfText.includes('$ACADVER\n1\nAC1009') && dxfText.includes('$INSUNITS\n70\n4') && /\nLAYER\n2\nINK_[0-9A-F]{6}\n/.test(dxfText) && dxfText.trimEnd().endsWith('EOF'), 'DXF downloads in mm, one layer per color')
    const cutSvg = await grab('Download SVG for laser cutting')
    const cutText = cutSvg.buf.toString()
    check(
      cutSvg.name === 'sample-badge-cut.svg' && /^<svg[^>]* width="100mm" height="100mm"/.test(cutText) && cutText.includes('<g id="Cut" fill="none" stroke="#ff0000"') && !/fill="#/.test(cutText),
      'the laser cut SVG is red hairlines with no fills, at 100 mm',
    )
    const cutDxf = await grab('Download DXF for laser cutting')
    check(cutDxf.name === 'sample-badge-cut.dxf' && cutDxf.buf.toString().includes('\nLAYER\n2\nCUT\n70\n0\n62\n1\n') && !cutDxf.buf.toString().includes('INK_'), 'the laser cut DXF has a red CUT layer and no color layers')
    await page.getByLabel('PNG resolution').selectOption('150')
    const png = await grab(/^PNG/)
    const dims = [png.buf.readUInt32BE(16), png.buf.readUInt32BE(20)]
    check(png.buf.subarray(1, 4).toString() === 'PNG' && dims[0] === 591 && dims[1] === 591, `PNG renders at 150 dpi: ${dims.join(' × ')} px for 100 mm`)
    await page.getByRole('button', { name: 'Reset to the traced size' }).click()
    check((await w.inputValue()) === '640' && (await page.getByLabel('Export unit').inputValue()) === 'px', 'Reset goes back to the traced size')
    await closeExport(page)
  }

  // ---- The session survives a reload ------------------------------------------------
  {
    // A change, then a reload straight away: the save that waits 600 ms for
    // more changes is written as the page unloads (a quick reload lost it).
    await setMode(page, 'Edit')
    await openRow(page, 'colors')
    await page.locator(INKS).nth(2).locator('input[type=color]').fill('#654321')
    await page.reload()
    await traced(page)
    await fileMenu(page)
    check((await page.locator('[data-session]').getAttribute('data-session')) === 'restored', 'a reload restores the session, and says so')
    check((await page.locator('[data-file-menu] .truncate').first().innerText()) === 'sample-badge' && (await page.locator(`${VECTOR}[fill="#123456"]`).count()) > 0, 'with the same image and its color edits')
    check((await page.locator(`${VECTOR}[fill="#654321"]`).count()) > 0, 'including a change made just before the reload')
    // Each tab keeps its own work: a second one starts empty while this one is open, so neither writes over the other.
    const other = await page.context().newPage()
    await other.goto(page.url())
    await other.getByRole('button', { name: 'Try a sample' }).waitFor()
    await other.waitForTimeout(1500) // long enough for a restore to have landed, if it were going to
    check((await other.getByRole('button', { name: 'Try a sample' }).count()) === 1, 'a second tab starts empty while the first is open')
    await other.close()
    await page.keyboard.press('Escape') // shut the image menu
    await setView(page, 'Split')
  }

  // Keyboard: the split handle is a real slider.
  const handle = page.getByRole('slider', { name: /Comparison split/ })
  await handle.focus()
  await page.keyboard.press('End')
  check((await handle.getAttribute('aria-valuenow')) === '100', 'split handle responds to the keyboard')
  await handle.blur()

  // The shortcuts panel: ? opens it, Esc closes it.
  await page.keyboard.press('Shift+Slash')
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  /** Pick an item in the studio's More menu. */
  const more = async (name) => {
    await page.locator('[data-more-menu] > button').click()
    await page.getByRole('menu', { name: 'More' }).getByRole('menuitem', { name }).click()
  }
  await dialog.waitFor()
  check((await dialog.locator('kbd').count()) > 15, `? opens the shortcuts panel (${await dialog.locator('kbd').count()} keys listed)`)
  check((await dialog.locator('[data-shortcuts-mode]').evaluateAll((els) => els.map((e) => e.dataset.shortcutsMode))).join() === 'Clean up mode,Edit mode,Every mode', 'the shortcuts panel lists shortcuts per mode')
  await shot(page, '04d-shortcuts')
  await page.keyboard.press('Escape')
  const closed = await dialog.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false)
  check(closed, 'Esc closes the shortcuts panel')

  // One-letter shortcuts can be turned off (WCAG 2.1.4): then ? and V do nothing, and the header button still opens the list.
  {
    const modeNow = () => modeOf(page)
    await more('Keyboard shortcuts')
    await dialog.locator('[data-single-keys]').uncheck()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    const before = await modeNow()
    await page.keyboard.press('v')
    await page.keyboard.press('Shift+Slash')
    const opened = await dialog.waitFor({ timeout: 800 }).then(() => true, () => false)
    check(!opened && (await modeNow()) === before, `with one-letter shortcuts off, ? and V do nothing (${before})`)
    await more('Keyboard shortcuts')
    await dialog.locator('[data-single-keys]').check()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }

  // The Look step: every look as a small trace of the image, with the guess marked, the look in use described in full, then Fine-tune.
  const looks = page.getByRole('radiogroup', { name: 'Look' })
  await page.waitForFunction(() => document.querySelectorAll('[data-look][data-look-ready]').length >= 5, null, { timeout: 60_000 })
  check((await looks.getByRole('radio', { name: /best guess$/ }).count()) === 1, 'each look has its own small trace, and one is marked the best guess')
  check((await page.locator('[data-look-hint]').innerText()).length > 20 && (await page.locator('[data-section="fine-tune"]').getByRole('slider').count()) >= 2, 'the look in use is described, and Fine-tune has its sliders')
  check(
    (await page.getByRole('radiogroup', { name: 'Image type' }).count()) === 0 && (await page.locator('[data-row="adjust"]').count()) === 1 && (await page.getByRole('slider', { name: 'Ignore specks' }).count()) === 1,
    'no type grid beside them, Prepare and Adjust under All settings, and each Fine-tune slider only once',
  )

  // Inlay is free: the header has a tip button (tipjar) opening a menu of Ko-fi and the GitHub repo, each in a new tab, and nothing to sign in to or buy.
  const tip = page.locator('header button.tipjar')
  await tip.click()
  const tipLinks = await page.locator('.tipjar-list a').evaluateAll((els) => els.map((a) => `${a.getAttribute('href')} ${a.getAttribute('target')}`))
  check(
    (await tip.innerText()).includes('Support') && tipLinks.join() === 'https://ko-fi.com/mtblck _blank,https://github.com/mtblck/inlaytrace _blank' && (await page.locator('.tipjar-list').isVisible()),
    `the header's Support button opens Ko-fi and the GitHub repo, in new tabs (${tipLinks.join(', ')})`,
  )
  await page.keyboard.press('Escape')
  check(apiRequests.length === 0, `the app never calls /api: no sign-in, credits or HD (${apiRequests.join(', ') || 'no calls'})`)

  // The studio's More menu holds the shortcuts and the theme (the header's icons before a trace), with the links out.
  await more('Keyboard shortcuts')
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const back = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  check(back === 'More', `the More menu opens the shortcuts panel, and closing it puts focus back on More (${back})`)
  await more('Use dark theme')
  const themed = await page.evaluate(() => document.documentElement.dataset.theme)
  await shot(page, '04e-dark-header')
  await more('Use light theme')
  check(themed === 'dark' && (await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark', 'the More menu switches to dark, then back to light')
  await page.locator('[data-more-menu] > button').click()
  const privacy = page.getByRole('menu', { name: 'More' }).getByRole('menuitem', { name: 'Privacy' })
  check((await privacy.getAttribute('href')) === '/privacy/' && (await privacy.getAttribute('target')) === '_blank', 'and links to the privacy page, in a new tab')
  await page.keyboard.press('Escape')

  // ---- Zoom ---------------------------------------------------------------------
  {
    const readout = () => page.locator('[data-zoom-readout]').innerText()
    const scale = async () => Number(await page.locator('[data-zoom]').getAttribute('data-zoom'))
    const fitPct = await readout()
    check((await page.getByRole('button', { name: 'Fit' }).getAttribute('aria-pressed')) === 'true', `opens at fit (${fitPct})`)
    await page.getByRole('button', { name: '100%' }).click()
    check((await scale()) === 1 && (await readout()) === '100%', '100% shows one image pixel per screen pixel')
    // + steps by √2, but stops at fit when a step would cross it.
    const fit = Number(fitPct.replace('%', '')) / 100
    await page.getByRole('button', { name: 'Zoom in' }).click()
    const stepped = await scale()
    const expected = fit > 1 && fit < Math.SQRT2 ? fit : Math.SQRT2
    check(Math.abs(stepped - expected) < 0.01, `+ steps by √2, stopping at fit if it crosses it (100% → ${await readout()})`)
    await page.getByRole('slider', { name: 'Zoom' }).fill('2')
    check((await readout()) === '400%', `slider sets the zoom (${await readout()})`)
    const sheetW = (await page.locator('[data-zoom] .checker').boundingBox()).width
    check(Math.abs(sheetW - 640 * 4) <= 1, `sheet is drawn at 400% (${Math.round(sheetW)} px for a 640 px image)`)

    // Wheel with Ctrl (what a trackpad pinch sends) zooms around the cursor.
    await page.getByRole('button', { name: 'Fit' }).click()
    const mat = await page.locator('[data-zoom]').boundingBox()
    const cx = mat.x + mat.width * 0.3
    const cy = mat.y + mat.height * 0.35
    const fracAt = async () => {
      const b = await page.locator('[data-zoom] .checker').boundingBox()
      return [(cx - b.x) / b.width, (cy - b.y) / b.height]
    }
    await page.mouse.move(cx, cy)
    const before = await fracAt()
    const s0 = await scale()
    await page.mouse.wheel(0, 10) // plain scroll: no zoom
    check((await scale()) === s0, 'plain scrolling over the canvas does not zoom')
    await page.keyboard.down('Control')
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -40)
    await page.keyboard.up('Control')
    await page.waitForTimeout(100)
    const after = await fracAt()
    const drift = Math.max(Math.abs(after[0] - before[0]), Math.abs(after[1] - before[1])) * 100
    const s1 = await scale()
    check(s1 > s0 * 2, `ctrl+wheel (trackpad pinch) zooms in (${Math.round(s0 * 100)}% → ${Math.round(s1 * 100)}%)`)
    check(drift < 0.5, `the point under the cursor stays put (${drift.toFixed(2)}% drift)`)
    await shot(page, '04b-zoomed')

    // Keyboard: Ctrl+- steps out, Ctrl+0 fits, with the pointer over the canvas.
    await page.keyboard.press('Control+Minus')
    check((await scale()) < s1, 'Ctrl+− zooms out')
    await page.keyboard.press('Control+0')
    check((await page.getByRole('button', { name: 'Fit' }).getAttribute('aria-pressed')) === 'true', 'Ctrl+0 returns to fit')
  }

  // ---- Editor: overlays, node drag, undo/redo, mirror ------------------------
  await editorChecks(page, 'sample', '05')

  // Opening another image clears history, so the prompt must not promise Undo.
  await page.locator('input[type=file]').setInputFiles({ name: 'other.png', mimeType: 'image/png', buffer: await page.screenshot() })
  const prompt = await page.getByRole('alertdialog').innerText()
  check(!/\bundo\b/i.test(prompt) && /can.t be undone/i.test(prompt), `opening an image after edits warns it can't be undone`)
  await page.getByRole('button', { name: 'Keep editing' }).click()
  check((await page.locator('[data-file-menu] .truncate').first().innerText()) === 'sample-badge', 'Keep editing keeps the current image')

  // A file that isn't an image is refused before the prompt, and the reason shows over the work.
  await page.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') })
  const refused = page.getByRole('alert').filter({ hasText: 'That’s a text file' })
  check((await refused.isVisible({ timeout: 5000 }).catch(() => false)) && (await page.getByRole('alertdialog').count()) === 0, 'a text file is refused with a reason, before any discard prompt')
  await page.getByRole('button', { name: 'Dismiss' }).click().catch(() => {})

  // A colour changed while a discard prompt is open survives confirming it.
  await setMode(page, 'Trace')
  await retrace(page, async () => {
    await page.locator('[data-section="fine-tune"]').getByRole('slider', { name: 'Ignore specks' }).fill('9')
    await page.getByRole('alertdialog').waitFor()
    await setMode(page, 'Edit')
    await openRow(page, 'colors')
    await page.locator(INKS).nth(1).locator('input[type=color]').fill('#00ff7f')
    await page.getByRole('button', { name: 'Discard edits and re-trace' }).click()
  })
  check((await page.locator(`${VECTOR}[fill="#00ff7f"]`).count()) > 0, 'a color changed while the prompt was open survives confirming it')
  check((await page.locator('[data-edited]').count()) === 0, 'confirming re-attaches the drawing to the trace')
}

// ---- Optional real-world fixture ------------------------------------------
if (process.env.FIXTURE) {
  // A fresh page, so the sample's edits don't trigger the discard prompt.
  const fx = await newPage({ width: 1440, height: 900 })
  await fx.goto(url)
  await fx.locator('input[type=file]').setInputFiles(process.env.FIXTURE)
  await traced(fx)
  await chooseLook(fx, /Line art/)
  const light = await fx.getByRole('radio', { name: 'Light on dark' }).getAttribute('aria-checked')
  console.log(`         fixture: ${(await fileMenu(fx), await fx.locator('[data-image-info]').innerText())}, light ink auto-selected: ${light}`)
  await fx.keyboard.press('Escape')
  await shot(fx, '06-fixture')
  await editorChecks(fx, 'fixture', '07')
}

// ---- Exact shapes: on by default for flat art, and can be turned off -------
{
  const ex = await newPage({ width: 1440, height: 900 })
  await ex.goto(url)
  await trySample(ex)
  await traced(ex)
  // Paths that are, or hold, a loop of exactly four curves.
  const circles = async () => (await ex.locator(`${VECTOR}`).evaluateAll((ps) => ps.map((p) => p.getAttribute('d')))).filter((d) => /^M[\d. ]+(C[\d. ]+){4}Z/.test(d) || /Z\s*M[\d. ]+(C[\d. ]+){4}Z/.test(d))
  await openRow(ex, 'adjust')
  check((await ex.getByRole('radiogroup', { name: 'Exact shapes' }).getByRole('radio', { name: 'On' }).getAttribute('aria-checked')) === 'true', 'Exact shapes is on for Logo')
  const exact = await circles()
  check(exact.length > 0, "the sample's big disc is drawn as an exact circle (four curves)")
  await retrace(ex, () => ex.getByRole('radiogroup', { name: 'Exact shapes' }).getByRole('radio', { name: 'Off' }).click())
  // Fitted from the outline it may still come out as four arcs (round stretches are drawn as arcs), but not as the same circle.
  const fitted = await ex.locator(`${VECTOR}`).evaluateAll((ps) => ps.map((p) => p.getAttribute('d')))
  check(exact.length > 0 && !exact.some((d) => fitted.includes(d)), 'turning Exact shapes off fits it as traced')
  await ex.close()
}

// ---- Gradients by themselves: Logo draws a shaded image's shades, until told not to -------
{
  const gr = await newPage({ width: 1440, height: 900 })
  // A shaded drawing as a PNG: the score's gradient fixture, pictured in the page.
  await gr.setContent(`<body style="margin:0">${readFileSync(new URL('./fixtures/gradients.svg', SCRIPTS), 'utf8').replace('<svg ', '<svg width="640" height="640" ')}</body>`)
  const png = await gr.locator('svg').screenshot()
  await gr.goto(url)
  await gr.locator('input[type=file]').first().setInputFiles({ name: 'shaded.png', mimeType: 'image/png', buffer: png })
  await traced(gr)
  await openRow(gr, 'adjust')
  const group = gr.getByRole('radiogroup', { name: 'Gradients' })
  const fills = () => gr.locator(`svg[aria-label="Traced SVG"] linearGradient, svg[aria-label="Traced SVG"] radialGradient`).count()
  const on = async () => (await group.getByRole('radio', { name: 'On' }).getAttribute('aria-checked')) === 'true'
  // A new image opens on Logo, whose Gradients setting is off: on here is the tracer's doing.
  check((await on()) && (await fills()) > 0, `Logo turns Gradients on by itself for a shaded image (${await fills()} gradient fills)`)
  check(/On by itself/.test(await group.locator('xpath=..').innerText()), 'and says that it did')
  await retrace(gr, () => group.getByRole('radio', { name: 'Off' }).click())
  check(!(await on()) && (await fills()) === 0, 'turning Gradients off traces the shades as flat bands')
  await gr.close()
}

// ---- Soft shading as gradients -------------------------------------------------
{
  const gr = await newPage({ width: 1440, height: 900 })
  await gr.goto(url)
  await gr.locator('input[type=file]').setInputFiles({ name: 'shaded.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(gr, 'shaded.svg'), 'base64') })
  await traced(gr)
  await chooseLook(gr, /^Illustration/)
  const shaded = () => gr.locator(VECTOR).evaluateAll((ps) => ps.filter((p) => /^url\(#/.test(p.getAttribute('fill') ?? '')).length)
  check((await shaded()) === 3, `Illustration draws the sky, hill and ball with gradients (${await shaded()})`)
  const exported = await exportSvg(gr)
  check((exported.match(/<(linear|radial)Gradient/g) ?? []).length === 3 && /fill="url\(#[\w-]+\) #[0-9a-f]{3,6}"/.test(exported), 'the export keeps them, each with its color as the fallback')
  await openRow(gr, 'adjust')
  check((await gr.getByRole('radiogroup', { name: 'Shapes' }).getByRole('radio', { name: 'Cut out' }).getAttribute('aria-checked')) === 'true', 'cut out, as Illustration is by default')
  await retrace(gr, () => gr.getByRole('radiogroup', { name: 'Shapes' }).getByRole('radio', { name: 'Stacked' }).click())
  check((await shaded()) === 3, `stacked, still drawn with gradients (${await shaded()})`)
  await retrace(gr, () => gr.getByRole('radiogroup', { name: 'Gradients' }).getByRole('radio', { name: 'Off' }).click())
  check((await shaded()) === 0, 'Gradients off, every fill is flat')
  await gr.close()
}
