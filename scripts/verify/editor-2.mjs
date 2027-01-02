/** The editor part, second half: align and snap, the rail's rows, group by object, layers, the gradient tool, the shapes list and AI preparation. Run by verify.mjs. */
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { alphaAt, check, closeExport, exportSvg, failures, fixturePng, MOD, modeOf, newPage, openRow, pointOn, retrace, SCRIPTS, setMode, shot, svgOpened, traced, trySample, VECTOR } from './kit.mjs'
import { url } from './args.mjs'

// ---- Align, distribute and snap (#213) ------------------------------------------------
{
  const al = await newPage({ width: 1440, height: 900 })
  await al.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><path d="M20 20L50 20L50 50L20 50Z" fill="#aa1111"/><path d="M80 40L110 40L110 70L80 70Z" fill="#11aa11"/><path d="M150 60L170 60L170 80L150 80Z" fill="#1111aa"/></svg>'
  await al.locator('input[type=file]').setInputFiles({ name: 'three.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(al)
  const shape = (fill) => al.locator(`svg[aria-label="Traced SVG"] path[fill="${fill}"]`)
  const sheet = await al.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const at = (x, y) => [sheet.x + (sheet.width * x) / 200, sheet.y + (sheet.height * y) / 120]
  await al.mouse.click(...at(35, 35))
  // A marquee from the margin to (90, 55) holds the red square whole and the green one's corner.
  const sweep = async (mod) => {
    await al.keyboard.press('Escape')
    await al.mouse.move(sheet.x - 12, sheet.y - 12)
    await al.mouse.down()
    await al.mouse.move(...at(60, 40), { steps: 3 })
    if (mod) await al.keyboard.down(mod)
    await al.mouse.move(...at(90, 55), { steps: 3 })
    const how = await al.locator('[data-marquee]').getAttribute('data-marquee')
    await al.mouse.up()
    if (mod) await al.keyboard.up(mod)
    return [Number((await al.locator('[data-selection-box]').getAttribute('data-selection-box').catch(() => 0)) ?? 0), how]
  }
  const touch = await sweep(null)
  check(touch[0] === 2 && touch[1] === 'touch', `a marquee selects the shapes it touches: the red square and the green one it reaches into (${touch})`)
  const contain = await sweep(MOD)
  check(contain[0] === 1 && contain[1] === 'contain', `with ${MOD} held, only the red square wholly inside it (${contain})`)
  await al.mouse.click(...at(35, 35))
  await al.keyboard.press(`${MOD}+a`)
  await al.locator('[data-align="top"]').click()
  const tops = await Promise.all(['#aa1111', '#11aa11', '#1111aa'].map(async (f) => (await shape(f).getAttribute('d')).match(/^M[\d.]+ ([\d.]+)/)[1]))
  check(tops.every((t) => t === '20'), `Align top lines the three up on the highest (${tops.join(', ')})`)
  await al.locator('[data-distribute="horizontal"]').click()
  // 20..50, 80..110, 150..170: 150 of span, 80 of shapes, so gaps of 35 put the middle one at 85.
  check((await shape('#11aa11').getAttribute('d')).startsWith('M85 20'), `Space across evens the gaps (${await shape('#11aa11').getAttribute('d')})`)
  await al.keyboard.press(`${MOD}+z`)
  await al.keyboard.press(`${MOD}+z`)
  check((await shape('#11aa11').getAttribute('d')) === 'M80 40L110 40L110 70L80 70Z', 'each is one undo step')
  // Snap: drag the red square so its corner comes within a few pixels of the green one's; it lands exactly.
  check(await al.locator('[data-snap-nodes]').isChecked(), 'snapping to nodes is on by default')
  await al.mouse.click(...at(35, 35))
  await al.mouse.move(...at(35, 35))
  await al.mouse.down()
  await al.mouse.move(...at(50, 40), { steps: 4 })
  await al.mouse.move(...at(64.6, 55.7), { steps: 4 })
  const ring = await al.locator('[data-snap-at]').count()
  // Mid-drag the shape is drawn where it's going (the canvas shows the move before the drawing takes it).
  const midway = await shape('#aa1111').getAttribute('d')
  await al.mouse.up()
  check(!midway.startsWith('M20 20L'), `the shape follows the pointer during the drag (${midway})`)
  check((await shape('#aa1111').getAttribute('d')).startsWith('M50 40L80 40'), `a dragged shape snaps its corner onto a neighbor’s (${await shape('#aa1111').getAttribute('d')}, ring ${ring})`)
  await al.keyboard.press(`${MOD}+z`)
  // With ⌘/Ctrl held, the same drag doesn't snap.
  await al.mouse.move(...at(35, 35))
  await al.keyboard.down(MOD)
  await al.mouse.down()
  await al.mouse.move(...at(50, 40), { steps: 4 })
  await al.mouse.move(...at(64.6, 55.7), { steps: 4 })
  await al.mouse.up()
  await al.keyboard.up(MOD)
  check(!(await shape('#aa1111').getAttribute('d')).startsWith('M50 40L'), `holding ${MOD} turns snapping off for the drag (${await shape('#aa1111').getAttribute('d')})`)
  await al.close()
}

// ---- The rail's rows: one open at a time, the tool row follows the tool, the page never grows ----------
{
  const rp = await newPage({ width: 1280, height: 720 })
  await rp.goto(url)
  await trySample(rp)
  await traced(rp)
  const open = () => rp.locator('aside [data-row][data-open]').evaluateAll((els) => els.map((e) => e.dataset.row).join())
  check((await open()) === '' && (await rp.locator('[data-section="look"]').isVisible()), `Look opens on the looks and Fine-tune, All settings' rows folded (${await open() || 'none open'})`)
  check((await rp.locator('[data-row="adjust"] [data-row-summary]').innerText()).includes('colors'), 'a folded row sums up its settings')
  await openRow(rp, 'adjust')
  check((await open()) === 'adjust', 'opening a row folds the one that was open')
  // The step's panel sits beside the canvas, always open: its title, its rows, then the way on.
  const openStage = await rp.locator('[data-stage]').boundingBox()
  const openPanel = await rp.locator('[data-studio-panel]').boundingBox()
  check(openStage.x + openStage.width <= openPanel.x + 1, `the panel sits beside the canvas, not over it (stage ends at ${Math.round(openStage.x + openStage.width)}, panel starts at ${Math.round(openPanel.x)})`)
  await openRow(rp, 'prepare')
  // Make, the third step: a card for what the drawing is for, which names what Download saves. No tools of its own.
  await rp.locator('[data-step-next="sticker"]').click()
  await rp.locator('[data-make-cards]').waitFor()
  const cards = await rp.locator('[data-make-card]').evaluateAll((els) => els.map((e) => e.dataset.makeCard).join())
  const download = () => rp.locator('header [data-download]').first()
  check(
    (await modeOf(rp)) === 'sticker' && cards === 'print,sticker,cricut,laser,stencil,plotter,screen-print,engrave,shading,tumbler,print3d' && (await rp.locator('[data-rail]').count()) === 0 && (await rp.locator('[data-row="export"]').count()) === 0,
    `Next leads to Make, with its cards and no rows of file types (${cards})`,
  )
  check((await rp.locator('[data-make-card="print"]').getAttribute('aria-checked')) === 'true' && (await download().innerText()) === 'Download SVG' && (await rp.locator('[data-step="sticker"] [data-step-note]').innerText()) === 'Print or web', 'it starts on Print or web: Download SVG, and the step bar says so')
  await rp.locator('[data-make-card="laser"]').click()
  await rp.locator('[data-outlines]').first().waitFor({ timeout: 15_000 }).catch(() => {})
  check((await download().innerText()) === 'Download cut file' && (await rp.locator('[data-outlines]').count()) > 0, 'Laser cut makes Download save the cut file, and shows the outlines it cuts on the canvas')
  // Laser cut can show the cut on a material, in place of the trace, and go back.
  await rp.locator('[data-row="laser"][data-open]').waitFor()
  await rp.getByLabel('Show on').selectOption('birch')
  await rp.locator('[data-cut-stage] [data-cut-preview]').waitFor()
  check((await rp.locator('[data-views]').count()) === 0 && /Birch plywood, \d+ × \d+ mm/.test(await rp.locator('[data-cut-stage]').innerText()), 'Laser cut shows the cut on birch plywood at the export size, without the trace’s views')
  await rp.getByLabel('Show on').selectOption('off')
  await rp.locator('[data-cut-stage]').waitFor({ state: 'detached' })
  check((await rp.locator('[data-outlines]').count()) > 0, 'and back to the outlines over the trace')
  // Its Cutting row: a kerf, and parts too thin to cut circled on the canvas.
  await openRow(rp, 'cut-checks')
  await rp.locator('[data-mm="thin"]').fill('3')
  await rp.locator('[data-thin-note]', { hasText: 'circled on the canvas' }).waitFor({ state: 'attached', timeout: 15_000 })
  check((await rp.locator('[data-thin-marks]').count()) === 1 && (await rp.locator('[data-thin-marks] circle').count()) > 0, 'Too thin to cut circles the badge’s thin ring at 3 mm')
  await rp.locator('[data-mm="thin"]').fill('0.5')
  await rp.locator('[data-mm="kerf"]').fill('0.2')
  const [kerfed] = await Promise.all([rp.waitForEvent('download'), download().click()])
  const kerfText = readFileSync(await kerfed.path(), 'utf8')
  check(kerfed.suggestedFilename().endsWith('-cut.svg') && kerfText.includes('id="Cut"') && kerfText.split('<path').length - 1 >= 12, `with a kerf, the cut file has every piece whole (${kerfText.split('<path').length - 1} outlines)`)
  await rp.locator('[data-mm="kerf"]').fill('0')
  // Stencil: two colors, the dark parts cut from a sheet, the middles held by bridges, shown in place of the trace.
  await rp.locator('[data-make-card="stencil"]').click()
  await rp.locator('[data-stencil-stage] p', { hasText: 'Stencil,' }).waitFor({ timeout: 60_000 })
  check(/\d+ middles? held by \d+ bridges?/.test(await rp.locator('[data-stencil-stage]').innerText()) && (await download().innerText()) === 'Download stencil SVG', `Stencil shows the sheet and its bridges (${await rp.locator('[data-stencil-stage] p').first().innerText()})`)
  const [stencilFile] = await Promise.all([rp.waitForEvent('download'), download().click()])
  check(stencilFile.suggestedFilename().endsWith('-stencil.svg') && readFileSync(await stencilFile.path(), 'utf8').includes('id="Cut"'), 'and Download saves it as a cut file')
  // Pen plotter draws single strokes, and leaving it goes back to the look before.
  await rp.locator('[data-make-card="plotter"]').click()
  await rp.locator('[data-step="trace"] [data-step-note]', { hasText: 'Centerline' }).waitFor({ timeout: 30_000 })
  check((await download().innerText()) === 'Download DXF', 'Pen plotter traces it as Centerline and Download saves a DXF')
  await rp.locator('[data-make-card="cricut"]').click()
  await rp.locator('header [data-download="cricut"]').waitFor()
  check(!/Centerline/.test(await rp.locator('[data-step="trace"] [data-step-note]').innerText()) && (await download().innerText()) === 'Download layers (.zip)', 'leaving Pen plotter goes back to the look before; Cricut saves the layers zip')
  // Tumbler wrap bends the drawing to the cup and saves it with the outline to cut along; Engrave needs a photo, which an opened SVG isn't.
  await rp.locator('[data-make-card="tumbler"]').click()
  await rp.locator('[data-tumbler-preview]').waitFor()
  check((await download().innerText()) === 'Download wrap SVG' && (await rp.locator('[data-row="tumbler"][data-open]').count()) === 1, 'Tumbler wrap opens its sizes and a preview, and Download saves the wrap')
  const [wrapFile] = await Promise.all([rp.waitForEvent('download'), download().click()])
  const wrapText = readFileSync(await wrapFile.path(), 'utf8')
  check(wrapFile.suggestedFilename().endsWith('-wrap.svg') && /width="[\d.]+mm"/.test(wrapText) && wrapText.includes('id="wrap-outline"'), `the wrap is an SVG in mm with its outline (${wrapFile.suggestedFilename()})`)
  await rp.getByLabel('Art height').fill('500')
  await rp.locator('[data-wrap-note]', { hasText: 'taller than the band' }).waitFor()
  check((await rp.getByLabel('Art height').getAttribute('aria-invalid')) === 'true', 'art taller than the band says so, beside the field it is about')
  await rp.getByLabel('Art height').fill('80')
  // 3D print stands the drawing up as a relief, a cookie cutter or a keychain, saved as 3MF or STL.
  await rp.locator('[data-make-card="print3d"]').click()
  await rp.locator('[data-print3d-preview]').waitFor({ timeout: 30_000 })
  check((await download().innerText()) === 'Download 3D file' && (await rp.locator('[data-row="print3d"][data-open]').count()) === 1, '3D print opens its options and a preview, and Download saves the model')
  const [reliefFile] = await Promise.all([rp.waitForEvent('download', { timeout: 60_000 }), download().click()])
  const relief = readFileSync(await reliefFile.path())
  check(reliefFile.suggestedFilename().endsWith('-relief.3mf') && relief[0] === 0x50 && relief[1] === 0x4b, `the relief is a 3MF, a zip (${reliefFile.suggestedFilename()}, ${relief.length} bytes)`)
  await rp.getByLabel('Make', { exact: true }).selectOption('cutter')
  await rp.getByLabel('File', { exact: true }).selectOption('stl')
  await rp.getByLabel('Height', { exact: true }).waitFor()
  const [cutterFile] = await Promise.all([rp.waitForEvent('download', { timeout: 60_000 }), download().click()])
  const cutter = readFileSync(await cutterFile.path())
  check(cutterFile.suggestedFilename().endsWith('-cutter.stl') && cutter.length === 84 + 50 * cutter.readUInt32LE(80), `the cookie cutter is a binary STL (${cutterFile.suggestedFilename()})`)
  // Engrave works from the image itself: the canvas shows it engraved on the material, and the trace's views step aside.
  await rp.locator('[data-make-card="engrave"]').click()
  await rp.locator('[data-engrave-stage] [data-engrave-preview]').waitFor()
  check((await download().innerText()) === 'Download engraving' && (await download().isEnabled()) && (await rp.locator('[data-views]').count()) === 0, 'Engrave shows the image engraved on the canvas, without the trace’s views, and Download saves it')
  const [engraving] = await Promise.all([rp.waitForEvent('download'), download().click()])
  const png = readFileSync(await engraving.path())
  check(engraving.suggestedFilename().endsWith('-engrave.png') && png.includes(Buffer.from('pHYs')), `the engraving is a PNG with its resolution in it (${engraving.suggestedFilename()})`)
  await rp.locator('[data-make-card="sticker"]').click()
  await rp.locator('[data-row="sticker"]').waitFor()
  check((await download().innerText()) === 'Download sticker SVG' && (await rp.locator('[data-row="sticker"] [role=switch]').first().isChecked()), 'the Sticker card turns the sticker on, with its options under the cards')
  check(await rp.evaluate(() => document.documentElement.scrollHeight <= innerHeight), 'with Sticker on, the page stays the window’s height: the panel scrolls on its own')
  check(await download().isVisible(), 'and Download stays in view, in the header')
  // Make has Undo and Redo where every step keeps them, the same height as Edit shapes beside them; Edit shapes from Make goes back to Make.
  const histH = await rp.getByRole('group', { name: 'History' }).evaluate((e) => e.getBoundingClientRect().height)
  const editH = await rp.locator('[data-edit-toggle]').evaluate((e) => e.getBoundingClientRect().height)
  check(Math.abs(histH - editH) < 0.5 && (await rp.getByRole('button', { name: 'Undo' }).isEnabled()), `Make has Undo, as tall as Edit shapes (${histH} and ${editH} px)`)
  await rp.locator('[data-edit-toggle]').click()
  check(await rp.evaluate(() => document.activeElement?.hasAttribute('data-edit-done')), 'Edit shapes hands focus to Done editing')
  const rowH = await rp.evaluate(() => ['[data-stage] [aria-label="History"]', '[data-ruler-menu] > button', '[data-edit-done]'].map((q) => document.querySelector(q)?.getBoundingClientRect().height))
  check(rowH.every((h) => h === 36), `in Edit shapes, Undo and Redo, the rulers and Done editing are all 36 px tall (${rowH.join(', ')})`)
  await rp.locator('[data-edit-done]').click()
  check((await modeOf(rp)) === 'sticker' && (await rp.evaluate(() => document.activeElement?.hasAttribute('data-edit-toggle'))), 'Done editing goes back to Make, with focus on Edit shapes')
  await rp.locator('[data-step-back]').click()
  check((await modeOf(rp)) === 'trace', 'Back goes from Make to Look')
  await rp.locator('[data-step-next="sticker"]').click()
  // Cut line options: round the art (a kiss cut), in cyan, named CutContour for print shops.
  await rp.getByRole('switch', { name: 'Add a cut line' }).check()
  await rp.getByRole('radiogroup', { name: 'Cut along' }).getByRole('radio', { name: 'Around the art' }).click()
  await rp.getByRole('button', { name: 'Cyan' }).click()
  await rp.waitForTimeout(800)
  const cutSvg = await exportSvg(rp)
  check(/<g id="CutContour">\s*<path id="cut-line"[^>]*stroke="#00aeef"/.test(cutSvg), 'a cut round the art exports in its color, on a CutContour layer')
  await setMode(rp, 'Edit')
  await openRow(rp, 'colors')
  await rp.locator('[data-rail]').getByRole('radio', { name: 'Pen', exact: true }).click()
  check((await open()) === 'tool', 'picking a tool opens its row')
  await setMode(rp, 'Trace')
  check((await open()) === 'prepare', 'each mode keeps the row it had open')
  // The swatch under the tools: the draw color with nothing selected, the selected shape's color once one is, and a way to change it.
  await setMode(rp, 'Edit')
  const swatch = rp.locator('[data-rail] [data-fill-swatch]')
  check((await swatch.getAttribute('data-fill-swatch')) === '#f2c14e' && (await swatch.getByLabel('Draw color').count()) === 1, 'the tool box ends in a swatch of the draw color')
  const shapeId = await rp.locator('path[data-path-id]').nth(3).getAttribute('data-path-id')
  const at = await pointOn(rp, shapeId)
  await rp.mouse.click(at.x, at.y)
  const picked = await rp.locator('[data-style-fill]').innerText()
  check(/^#[0-9a-f]{6}$/.test(picked) && (await swatch.getAttribute('data-fill-swatch')) === picked, `clicking a shape shows its color in the swatch (${picked})`)
  await swatch.getByLabel('Selection color').fill('#112233')
  check((await rp.locator('svg[aria-label="Traced SVG"] path[fill="#112233"]').count()) === 1 && (await swatch.getAttribute('data-fill-swatch')) === '#112233', 'and a color picked there recolors the shape')
  // Export: the arrow beside Download opens every format in one dialog.
  await rp.locator('[data-export-open]').click()
  const exportCards = await rp.locator('[data-export-dialog] [data-export-card]').evaluateAll((els) => els.map((e) => e.dataset.exportCard).join())
  check(exportCards === 'SVG,PDF,EPS,DXF,Laser cut,PNG,ZIP,ZIP,Swatches' && (await rp.locator('[data-row="export"]').count()) === 0, `Export is a dialog of format cards, no longer a row (${exportCards})`)
  await closeExport(rp)
  // A line over the canvas's foot on the tool in hand, where the context bar was.
  check((await rp.locator('[data-canvas-hint]').innerText()).startsWith('Click a shape to select it'), 'a line over the canvas says what the tool does')
  await rp.locator('[data-edit-done]').click()
  check((await modeOf(rp)) === 'trace', 'Done editing goes back to the step it was opened from (Look)')
  // Look's keys: Zoom zooms where you click, Move drags the view, the Eyedropper picks into the draw color.
  await setMode(rp, 'Trace')
  const zoomNow = async () => Number(await rp.locator('.mat[data-zoom]').getAttribute('data-zoom'))
  const st = await rp.locator('[data-stage]').boundingBox()
  const mid = [st.x + st.width / 2 - 100, st.y + st.height / 2]
  const fitZoom = await zoomNow()
  await rp.keyboard.press('z')
  check((await rp.locator('[data-canvas-hint]').innerText()).startsWith('Click to zoom in'), 'Z picks the Zoom tool, and the line over the canvas says so')
  await rp.mouse.click(...mid)
  await rp.mouse.click(...mid)
  check((await zoomNow()) > fitZoom, `a click with Zoom zooms in (${fitZoom} -> ${await zoomNow()})`)
  await rp.keyboard.press('h')
  const scrollNow = () => rp.locator('.mat[data-zoom]').evaluate((m) => m.scrollLeft)
  const before = await scrollNow()
  await rp.mouse.move(...mid)
  await rp.mouse.down()
  await rp.mouse.move(mid[0] - 80, mid[1], { steps: 4 })
  await rp.mouse.up()
  check((await scrollNow()) === before + 80, `a drag with Move moves the view (${before} -> ${await scrollNow()})`)
  await rp.keyboard.press('i')
  check(await rp.locator('[data-picking]').isVisible(), 'I picks the Eyedropper, which says what a click does')
  await rp.mouse.click(...mid)
  await rp.keyboard.press('Escape')
  check(await rp.locator('[data-picking]').waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false), 'Esc puts the Eyedropper down')
  await setMode(rp, 'Edit')
  await rp.keyboard.press('Escape')
  const pickedNow = await rp.locator('[data-rail] [data-fill-swatch]').getAttribute('data-fill-swatch')
  check(pickedNow !== '#112233' && /^#[0-9a-f]{6}$/.test(pickedNow), `the Eyedropper's pick is the draw color in Edit shapes (${pickedNow})`)
  // The same keys over a drawing being edited, as in Illustrator: the tool on the rail waits, and nothing under the pointer is picked.
  const boxes = () => rp.locator('[data-selection-box]').count()
  const railOn = () => rp.locator('[data-rail] [role="radio"][aria-checked="true"]').count()
  await rp.keyboard.press('h')
  const from = await scrollNow()
  await rp.mouse.move(...mid)
  await rp.mouse.down()
  await rp.mouse.move(mid[0] - 40, mid[1], { steps: 4 })
  await rp.mouse.up()
  check((await scrollNow()) === from + 40 && (await boxes()) === 0 && (await railOn()) === 0, `H drags the view in Edit shapes and selects nothing (${from} -> ${await scrollNow()})`)
  await rp.keyboard.press('Escape')
  await rp.mouse.click(...mid)
  check((await railOn()) === 1 && (await boxes()) === 1, 'Esc gives the tool back, and a click selects again')
  const nodesOn = () => rp.locator('[data-tool-group]').first().getAttribute('aria-checked')
  await rp.keyboard.press('z')
  await rp.mouse.dblclick(...mid)
  check((await rp.locator('.mat[data-zoom]').getAttribute('data-view')) === 'zoom' && (await boxes()) === 1, 'two quick clicks with Zoom leave the selection and its tool alone')
  await rp.keyboard.press('Escape')
  check((await nodesOn()) === 'true', 'and Select is still in hand after')
  // The Eyedropper colors the selection, in one undo step.
  const fillNow = () => rp.locator('[data-rail] [data-fill-swatch]').getAttribute('data-fill-swatch')
  const fills = () => rp.locator(VECTOR).evaluateAll((all) => all.map((p) => p.getAttribute('fill')).join())
  const wasFills = await fills()
  await rp.keyboard.press('i')
  const far = await rp.locator('[data-stage]').boundingBox()
  // The sky, over the mountain that is selected.
  await rp.mouse.click(far.x + far.width / 2, far.y + far.height / 2 - 100)
  const pickedFill = await fillNow()
  const recolored = await fills()
  await rp.keyboard.press(`${MOD}+z`)
  check(recolored !== wasFills && recolored.includes(pickedFill) && (await fills()) === wasFills, `I colors the selected shape from the image, and one Undo takes it back (${pickedFill})`)
  // H over a half-drawn Pen path: Esc gives the Pen back and the path waits.
  const penNodes = () => rp.locator('[data-pen-node]').count()
  await rp.keyboard.press('p')
  await rp.mouse.click(mid[0], mid[1])
  await rp.mouse.click(mid[0] + 60, mid[1] + 20)
  await rp.keyboard.press('h')
  await rp.keyboard.press('Escape')
  check((await penNodes()) === 2 && (await railOn()) === 1, `Esc puts the Hand down and keeps the Pen's path (${await penNodes()} nodes)`)
  for (let i = 0; i < 2; i++) await rp.keyboard.press('Backspace')
  // The same for a shape started from the keyboard: nothing draws under the Hand, and the start is still there after Esc.
  await rp.keyboard.press('m')
  const sheet = rp.locator('[data-draw-target]')
  await sheet.focus()
  await rp.keyboard.press('ArrowLeft')
  await rp.keyboard.press(' ')
  const begun = await sheet.getAttribute('data-draw-start')
  await rp.keyboard.press('h')
  for (const k of ['Shift+ArrowRight', 'Shift+ArrowDown', ' ']) await rp.keyboard.press(k)
  const underHand = await sheet.getAttribute('data-draw-start')
  await rp.keyboard.press('Escape')
  check(!!begun && underHand === begun && (await sheet.getAttribute('data-draw-start')) === begun && (await railOn()) === 1, `Esc puts the Hand down and keeps a shape started from the keyboard (${begun})`)
  await rp.keyboard.press('Escape')
  await rp.keyboard.press('v')
  await rp.mouse.click(...mid)
  const shapesNow = () => rp.locator('path[data-path-id]').count()
  const all = await shapesNow()
  await rp.keyboard.press(`${MOD}+3`)
  check((await shapesNow()) < all && (await boxes()) === 0, `⌘/Ctrl 3 hides the selection (${all} -> ${await shapesNow()} shapes)`)
  await rp.keyboard.press(`${MOD}+Alt+3`)
  check((await shapesNow()) === all, 'and with Alt it shows everything again')
  await rp.keyboard.press(`${MOD}+a`)
  const boxed = await boxes()
  await rp.keyboard.press(`${MOD}+Shift+a`)
  check(boxed === 1 && (await boxes()) === 0, '⇧⌘/Ctrl A deselects')
  await rp.close()
}

// ---- Hand and Zoom with a finger on a wide touch screen: no shape under it moves ----------
{
  const tp = await newPage({ width: 1280, height: 800 }, 'light', { hasTouch: true })
  await tp.goto(url)
  await trySample(tp)
  await traced(tp)
  await setMode(tp, 'Edit')
  const st = await tp.locator('[data-stage]').boundingBox()
  const at = [st.x + st.width / 2 - 100, st.y + st.height / 2]
  await tp.touchscreen.tap(...at)
  const view = () => tp.locator('.mat[data-zoom]').evaluate((m) => ({ zoom: m.dataset.zoom, left: m.scrollLeft }))
  const state = async () => `${await tp.locator('[data-selection-box]').count()} ${await tp.locator(VECTOR).evaluateAll((all) => all.map((p) => p.getAttribute('d') + p.getAttribute('transform')).join())}`
  const was = await state()
  const fit = await view()
  await tp.keyboard.press('z')
  for (let i = 0; i < 3; i++) await tp.touchscreen.tap(...at)
  const near = await view()
  check(was.startsWith('1 ') && Number(near.zoom) > Number(fit.zoom) && (await state()) === was, `a tap with Zoom zooms in and leaves the selection alone (${fit.zoom} -> ${near.zoom})`)
  await tp.keyboard.press('h')
  const cdp = await tp.context().newCDPSession(tp)
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) })
  await touch('touchStart', [at])
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[at[0] - i * 10, at[1]]])
  await touch('touchEnd', [])
  check((await view()).left > near.left && (await state()) === was, `a finger's slide with the Hand moves the view, not the shape (${near.left} -> ${(await view()).left})`)
  await tp.close()
}

// ---- Group by object (#195): an icon sheet comes apart into one group per icon ----------
{
  const ob = await newPage({ width: 1440, height: 900 })
  await ob.goto(url)
  await ob.locator('input[type=file]').setInputFiles({ name: 'icons.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(ob, 'icons.svg'), 'base64') })
  await traced(ob)
  // Each object as its own SVG, without grouping first: the two-colour badge, the triangle, and the three bars as one word.
  await openRow(ob, 'export')
  const [oz] = await Promise.all([ob.waitForEvent('download'), ob.locator('[data-objects-zip]').click()])
  check(oz.suggestedFilename() === 'icons-objects.zip', `objects download is a zip (${oz.suggestedFilename()})`)
  await closeExport(ob)
  const objects = Object.entries(unzipSync(readFileSync(await oz.path())))
  check(objects.length === 3, `one SVG per icon, the bars kept as one (${objects.map(([n]) => n).join(', ')})`)
  const first = new TextDecoder().decode(objects[0]?.[1] ?? new Uint8Array())
  check(/viewBox="(\d+) (\d+) /.test(first) && !/viewBox="0 0 /.test(first), `each is cropped to its object (${first.match(/viewBox="[^"]*"/)?.[0]})`)
  await setMode(ob, 'Edit')
  await ob.keyboard.press('v')
  await openRow(ob, 'tool')
  await ob.locator('[data-group-objects]').click()
  const note = await ob.locator('[data-objects-note]').textContent()
  check(/^3 objects, each now a group/.test(note), `Group by object finds the three icons (${note})`)
  const svg = await exportSvg(ob)
  // The optimiser merges the word's three same-colour bars into one path, so only the two-colour badge keeps its <g>.
  check(/<g\b/.test(svg), 'the badge exports as a group')
  // Clicking one bar selects the whole word.
  const sheet = await ob.locator('svg[aria-label="Traced SVG"]').boundingBox()
  await ob.mouse.click(sheet.x + sheet.width * (55 / 200), sheet.y + sheet.height * (145 / 200))
  const sel = (await ob.getByText(/\d+ shapes selected/).textContent().catch(() => '')).match(/\d+/)?.[0]
  check(Number(sel) >= 3, `clicking a bar selects its whole word (${sel} shapes)`)
  await ob.keyboard.press(`${MOD}+z`)
  await ob.close()
}

// ---- Layers: an opened SVG keeps its layers, groups and names ----
{
  const ly = await newPage({ width: 1440, height: 900 })
  await ly.goto(url)
  const r = (x, y, c) => `<rect x="${x}" y="${y}" width="30" height="30" fill="${c}"/>`
  const file =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g id="Layer_1" data-name="Background"><rect width="200" height="200" fill="#eeeeee"/></g>` +
    `<g id="Art_x20_work"><g id="Pair">${r(20, 20, '#cc3311')}${r(60, 20, '#113388')}</g><path id="Lone_x20_star" d="M120 20L150 20L150 50Z" fill="#00aa00"/></g></svg>`
  await ly.locator('input[type=file]').setInputFiles({ name: 'layers.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(ly)
  await openRow(ly, 'shapes')
  const tree = ly.locator('[data-layers]')
  const names = await tree.locator('> [data-layer-row="layer"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-layer-name')))
  check(names.join() === 'Art work,Background', `an opened SVG lists its layers, the front first (${names.join()})`)
  const art = tree.locator('[data-layer-name="Art work"]')
  check((await art.locator('[data-layer-row="group"][data-layer-name="Pair"]').count()) === 1 && (await art.getByText('Lone star', { exact: true }).count()) === 1, 'with its group and its named shape inside the layer')
  // A click on the drawing picks the group, never the whole layer.
  const sheet = await ly.locator('svg[aria-label="Traced SVG"]').boundingBox()
  await ly.mouse.click(sheet.x + sheet.width * (35 / 200), sheet.y + sheet.height * (35 / 200))
  const picked = Number(await ly.locator('[data-selection-box]').getAttribute('data-selection-box'))
  check(picked === 2, `clicking a shape selects its group, not its layer (${picked} shapes)`)
  // Direct select (A) picks the one shape inside the group, as in Illustrator; V goes back to whole groups.
  await ly.keyboard.press('a')
  await ly.mouse.click(sheet.x + sheet.width * (35 / 200), sheet.y + sheet.height * (35 / 200))
  const single = Number(await ly.locator('[data-selection-outline]').getAttribute('data-selection-outline'))
  check(single === 1 && (await ly.locator('[data-node]').count()) > 0, `Direct select picks one shape inside a group and shows its nodes (${single} shapes)`)
  await ly.keyboard.press('v')
  // Picking a tool opens its row in the panel: back to the Layers list.
  await openRow(ly, 'shapes')
  // Shift-click takes every row between: the shape's row down to the Background layer's.
  await tree.getByText('Lone star', { exact: true }).click()
  const count = async () => Number(await ly.locator('[data-selection-box]').getAttribute('data-selection-box'))
  check((await count()) === 1, 'a row picks its one shape')
  await tree.locator('[data-layer-name="Background"] button[aria-pressed]').first().click({ modifiers: ['Shift'] })
  check((await count()) === 4, `Shift-click selects every row from the last one clicked to this one (${await count()} shapes)`)
  await tree.locator('[data-layer-name="Art work"] button[aria-pressed]').first().click({ modifiers: ['Shift'] })
  check((await count()) === 3, `and the range follows the click the other way, from the same first row (${await count()} shapes)`)
  const out = await exportSvg(ly)
  check(/id="Art_x20_work"/.test(out) && /id="Pair"/.test(out) && /id="Lone_x20_star"/.test(out) && /<g id="Background"/.test(out), 'the export keeps the layers, the group and the names')
  await ly.close()
}

// ---- Gradient tool: add one, draw its line, add a stop, go radial ----
{
  const gp = await newPage({ width: 1440, height: 900 })
  await gp.goto(url)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#eeeeee"/><rect id="Card" x="40" y="40" width="120" height="120" fill="#203b4e"/></svg>`
  await gp.locator('input[type=file]').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(gp)
  await gp.keyboard.press('g')
  const sheet = await gp.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const at = (x, y) => [sheet.x + (sheet.width * x) / 200, sheet.y + (sheet.height * y) / 200]
  // The middle of the card.
  await gp.mouse.click(...at(70, 100))
  const fields = gp.locator('[data-gradient-fields]')
  // The panel's tool row has the gradient: add one, and its Angle turns the line about its middle.
  await openRow(gp, 'tool')
  for (let n = 0; n < 3 && !(await fields.locator('[data-gradient-add]').waitFor({ timeout: 5_000 }).then(() => true, () => false)); n++) await gp.mouse.click(...at(70, 100))
  await fields.locator('[data-gradient-add]').click()
  await fields.locator('[data-gradient-angle]').fill('90')
  const turned = /<linearGradient[^>]*>/.exec(await exportSvg(gp))?.[0] ?? ''
  check(/x1="100"/.test(turned) && /x2="100"/.test(turned) && /y1="40"/.test(turned) && /y2="160"/.test(turned), `the panel adds a gradient and its Angle turns the line about its middle (${turned})`)
  await fields.locator('[data-gradient-remove]').click()
  await openRow(gp, 'tool')
  await fields.locator('[data-gradient-add]').click()
  check((await gp.locator('[data-gradient-handle]').count()) === 2 && (await fields.locator('[data-gradient-stop]').count()) === 2, 'Add a gradient gives the shape one, with its line on the drawing and two stops')
  let out = await exportSvg(gp)
  check(/<linearGradient[^>]*x1="40"[^>]*x2="160"/.test(out) && /fill="url\(#/.test(out), 'it exports as a linear gradient across the shape')
  // Drag down the card: the line follows, as one undo step.
  await gp.mouse.move(...at(60, 50))
  await gp.mouse.down()
  await gp.mouse.move(...at(60, 100), { steps: 4 })
  await gp.mouse.move(...at(60, 150), { steps: 4 })
  await gp.mouse.up()
  out = await exportSvg(gp)
  const line = /<linearGradient[^>]*>/.exec(out)?.[0] ?? ''
  const num = (k) => Number(new RegExp(` ${k}="([-\\d.]+)"`).exec(line)?.[1])
  check(Math.abs(num('y1') - 50) < 2 && Math.abs(num('y2') - 150) < 2 && Math.abs(num('x1') - num('x2')) < 1, `a drag on the drawing sets where the gradient runs (${line})`)
  // A click on the bar adds a stop; Radial keeps the stops.
  const bar = await fields.locator('[data-gradient-bar]').boundingBox()
  await gp.mouse.click(bar.x + bar.width / 2, bar.y + bar.height / 2)
  check((await fields.locator('[data-gradient-stop]').count()) === 3, 'a click on the bar adds a stop')
  await fields.getByRole('radio', { name: 'Radial', exact: true }).click()
  out = await exportSvg(gp)
  check(/<radialGradient/.test(out) && (out.match(/<stop /g) ?? []).length === 3, 'Radial keeps the three stops')
  await gp.keyboard.press(`${MOD}+z`)
  await gp.keyboard.press(`${MOD}+z`)
  await gp.keyboard.press(`${MOD}+z`)
  out = await exportSvg(gp)
  check(/<linearGradient[^>]*x1="40"[^>]*x2="160"/.test(out), 'the drag undoes as one step')
  await openRow(gp, 'tool')
  await fields.locator('[data-gradient-remove]').click()
  check(!/Gradient/.test(await exportSvg(gp)), 'Remove gradient leaves the shape flat')
  await gp.close()
}

// ---- Gradient along a line: draw a curve across the shape, the colors follow it ----
{
  const ap = await newPage({ width: 1440, height: 900 })
  await ap.goto(url)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#eeeeee"/><rect id="Card" x="40" y="40" width="120" height="120" fill="#203b4e"/></svg>`
  await ap.locator('input[type=file]').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(ap)
  await ap.keyboard.press('g')
  // Measured again until the click lands: opening Edit shapes can still be moving the drawing (seen on a loaded CI runner).
  let sheet
  const at = (x, y) => [sheet.x + (sheet.width * x) / 200, sheet.y + (sheet.height * y) / 200]
  const pick = async () => {
    sheet = await ap.locator('svg[aria-label="Traced SVG"]').boundingBox()
    await ap.mouse.click(...at(70, 100))
  }
  await pick()
  const fields = ap.locator('[data-gradient-fields]')
  await openRow(ap, 'tool')
  // A click that lands while the drawing is still settling selects nothing (seen on a loaded CI runner): click again.
  for (let n = 0; n < 3 && !(await fields.locator('[data-gradient-add]').waitFor({ timeout: 5_000 }).then(() => true, () => false)); n++) await pick()
  await fields.locator('[data-gradient-add]').click()
  // Linear, with its angle box: the style row keeps Reverse in the panel.
  const fits = await fields.locator('[data-gradient-style-row]').evaluate((el) => el.scrollWidth <= el.clientWidth)
  check(fits, 'the style row, with three styles, the angle and Reverse, fits the panel')
  await fields.getByRole('radio', { name: 'Along', exact: true }).click()
  check((await ap.locator('[data-gradient-line="along"]').count()) === 1 && (await ap.locator('[data-gradient-handle]').count()) === 0, 'Along shows the line it follows, with no end handles')
  // An arc from the card's lower left, over the top, to its lower right.
  await ap.mouse.move(...at(50, 150))
  await ap.mouse.down()
  for (let k = 1; k <= 24; k++) await ap.mouse.move(...at(100 - 50 * Math.cos((k / 24) * Math.PI), 150 - 100 * Math.sin((k / 24) * Math.PI)))
  await ap.mouse.up()
  check((await ap.locator('[data-along-gradient]').count()) === 1, 'the drawing paints the shape along the drawn line')
  const out = await exportSvg(ap)
  const pts = (/data-inlay-along="([^"]*)"/.exec(out)?.[1] ?? '').split(' ')
  check(/<clipPath id="cl-/.test(out) && (out.match(/<linearGradient /g) ?? []).length > 8 && pts.length > 4, `it exports as plain linear gradients clipped to the shape, with the line kept (${pts.length} points)`)
  const top = pts.map((p) => Number(p.split(',')[1])).reduce((a, b) => Math.min(a, b), Infinity)
  check(Math.abs(top - 50) < 4, `the line kept is the one drawn, over the top of the card (${top})`)
  await ap.keyboard.press(`${MOD}+z`)
  const undone = /data-inlay-along="([^"]*)"/.exec(await exportSvg(ap))?.[1] ?? ''
  check(undone.split(' ').length === 2, `the drawn line undoes as one step, back to the straight one (${undone})`)
  await ap.close()
}

// ---- Shapes list, hide and lock, fill and stroke (#209), on a 2,500-shape drawing ----
{
  const sp = await newPage({ width: 1440, height: 900 })
  await sp.goto(url)
  // A pale background, then a 50 × 50 grid of small squares in two colours.
  const squares = []
  for (let j = 0; j < 50; j++) for (let i = 0; i < 50; i++) squares.push(`<rect x="${i * 20 + 5}" y="${j * 20 + 5}" width="10" height="10" fill="${(i + j) % 2 ? '#cc3311' : '#113388'}"/>`)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="#eeeeee"/>${squares.join('')}</svg>`
  await sp.locator('input[type=file]').setInputFiles({ name: 'grid.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(sp)
  await openRow(sp, 'shapes')
  const list = sp.locator('[data-shapes]')
  // Layers first: the drawing front to back, a page of 100 rows at a time.
  check((await list.locator('[data-layers] > [data-shape-row]').count()) === 100 && (await list.getByText('Show 200 more of 2401').count()) === 1, 'the Layers list shows a page of the 2,501 shapes, the front first')
  await list.getByRole('radio', { name: 'Color', exact: true }).click()
  check((await list.locator('[data-shape-group]').count()) === 3, 'the Shapes list has a section per color')
  const drawnCount = () => sp.locator(VECTOR).count()
  const selectedCount = async () => ((await sp.locator('[data-selection-box]').count()) ? Number(await sp.locator('[data-selection-box]').getAttribute('data-selection-box')) : 0)
  const t0 = Date.now()
  await list.locator('[data-shape-group="#113388"] button[aria-expanded]').click()
  await list.locator('[data-shape-row]').first().waitFor()
  const opened = Date.now() - t0
  check((await list.locator('[data-shape-row]').count()) === 100 && opened < 1500, `opening a color of 1,250 shapes lists a page of them quickly (${opened} ms)`)
  await list.locator('[data-shape-row]').first().locator('button[aria-pressed]:not([data-flag])').click()
  check((await selectedCount()) === 1, 'clicking a row selects its shape')
  // Group from the list: two rows picked, Group, and the list shows the group.
  await list.locator('[data-shape-row]').nth(1).locator('button[aria-pressed]:not([data-flag])').click({ modifiers: ['Shift'] })
  check((await sp.locator('[data-selection-box] [data-selected-outline]').count()) === 2, 'two picked rows show both outlines on the drawing')
  await list.locator('[data-shapes-group]').click()
  const groupRow = list.locator('[data-layer-row="group"]')
  check(
    (await list.getByRole('radio', { name: 'Layers', exact: true }).getAttribute('aria-checked')) === 'true' && (await groupRow.count()) === 1,
    'Group in the list groups the picked shapes and shows the group in Layers',
  )
  // Rename it: double-click, type, Enter. The name is in the export, as the group's id.
  await groupRow.locator('[data-row-name]').first().dblclick()
  await sp.locator('[data-rename]').fill('Two squares')
  await sp.keyboard.press('Enter')
  check((await groupRow.getAttribute('data-layer-name')) === 'Two squares', 'a double-click renames a group')
  const namedSvg = await exportSvg(sp)
  check(/<g id="Two_x20_squares"[^>]* data-name="Two squares"/.test(namedSvg), 'the group exports under its name')
  // Open it: its two shapes are rows of their own, and one can be picked alone.
  await groupRow.getByRole('button', { name: 'Open Two squares' }).click()
  await groupRow.locator('[data-shape-row] button[aria-pressed]:not([data-flag])').first().click()
  check((await selectedCount()) === 1, 'a shape inside a group can be picked on its own from the list')
  await groupRow.locator('button[aria-pressed]').first().click()
  check((await selectedCount()) === 2, 'the group’s row selects everything in it')
  await list.locator('[data-shapes-ungroup]').click()
  check((await groupRow.count()) === 0, 'Ungroup in the list takes them out again')
  // With another tool in hand the selection still shows, as outlines alone.
  await sp.keyboard.press('p')
  check((await sp.locator('[data-selection-outline]').getAttribute('data-selection-outline').catch(() => null)) === '2', 'the selection keeps its outlines under another tool')
  await sp.keyboard.press('v')
  await openRow(sp, 'shapes')
  await list.getByRole('radio', { name: 'Color', exact: true }).click()
  await list.locator('[data-shape-row]').first().locator('button[aria-pressed]:not([data-flag])').click()
  // Fill and stroke: opacity sets the shape's own, in the export too.
  await openRow(sp, 'tool')
  check(await sp.locator('[data-style-fields]').isVisible(), 'a selection shows Fill and stroke, with its tool')
  await sp.locator('[data-style-fields]').getByLabel('Fill color').fill('#00aa00')
  await openRow(sp, 'shapes')
  check((await sp.locator('[data-shape-group="#00aa00"]').count()) === 1, 'a fill of its own moves the shape into a color of its own')
  // Hide: off the canvas, still exported; Undo shows it again.
  const all = await drawnCount()
  const before = await exportSvg(sp)
  await list.locator('[data-shape-row]').nth(1).locator('[data-flag="hidden"]').click()
  check((await drawnCount()) === all - 1, 'the eye hides a shape from the canvas')
  check((await exportSvg(sp)) === before, 'a hidden shape still exports: the file is the same')
  await sp.keyboard.press(`${MOD}+z`)
  check((await drawnCount()) === all, 'Undo shows it again')
  await sp.keyboard.press(`${MOD}+Shift+z`)
  // Lock the background: a click on it between the squares selects nothing.
  await sp.keyboard.press('Escape')
  const sheet = await sp.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const gap = { x: sheet.x + sheet.width * 0.002, y: sheet.y + sheet.height * 0.002 }
  await sp.mouse.click(gap.x, gap.y)
  check((await selectedCount()) === 1, 'the background is clickable before it’s locked')
  await sp.keyboard.press('Escape')
  await list.locator('[data-shape-group="#eeeeee"] [data-flag="locked"]').first().click()
  await sp.mouse.click(gap.x, gap.y)
  check((await selectedCount()) === 0, 'a locked shape lets the click through')
  // Hidden and locked are saved with the session.
  await sp.waitForTimeout(1500)
  await sp.reload()
  await sp.locator('[data-shapes]').waitFor({ timeout: 15_000 })
  check((await sp.locator('[data-shapes]').getByRole('radio', { name: 'Color', exact: true }).getAttribute('aria-checked')) === 'true', 'a reload keeps the list by color')
  check((await drawnCount()) === all - 1 && (await sp.locator('[data-shape-group="#eeeeee"] [data-flag="locked"][data-on]').count()) === 1, 'a reload keeps hidden and locked shapes')
  await sp.getByRole('button', { name: 'Show all', exact: true }).click()
  await sp.getByRole('button', { name: 'Unlock all', exact: true }).click()
  check((await drawnCount()) === all, 'Show all and Unlock all put them back')
  await sp.close()
}

// ---- AI preparation: background removal and upscaling, in the browser -------
{
  const ai = await newPage({ width: 1440, height: 900 })
  const requests = []
  ai.on('request', (r) => requests.push(new URL(r.url())))
  await ai.goto(url)
  await ai.locator('input[type=file]').setInputFiles(new URL('./fixtures/photos/coffee.jpg', SCRIPTS).pathname)
  await traced(ai)
  check((await alphaAt(ai, await exportSvg(ai), 2, 2)) === 255, 'before removing the background, the corner is drawn')
  await openRow(ai, 'prepare')
  // Offline first: the model's download fails, the step says which download and offers to try again, and the
  // failed download isn't kept, so Try again fetches it afresh (engine/prep.ts, pipeline/usePrepared.ts).
  const model = '**/models/u2netp.onnx'
  await ai.context().route(model, (r) => r.abort('internetdisconnected'))
  const logged = failures.length
  await ai.getByLabel('Remove the background').check()
  const offline = ai.getByRole('alert').filter({ hasText: 'background model' })
  check(await offline.waitFor({ timeout: 60_000 }).then(() => true, () => false), `with the model's download failing, the step says so (${(await offline.textContent().catch(() => '')) ?? ''})`)
  await ai.context().unroute(model)
  // The browser logs the cut-off request as a console error; that one, and only since the route, is expected here.
  for (let i = failures.length - 1; i >= logged; i--) if (/^console: Failed to load resource: net::ERR_INTERNET_DISCONNECTED/.test(failures[i])) failures.splice(i, 1)
  await retrace(ai, async () => {
    await offline.getByRole('button', { name: 'Try again' }).click()
    await ai.locator('[data-prep-status]').waitFor({ state: 'detached', timeout: 120_000 })
  })
  check((await ai.getByRole('alert').count()) === 0, 'and Try again runs background removal once it can download (U²-Net, in the browser)')
  check((await alphaAt(ai, await exportSvg(ai), 2, 2)) === 0, 'and the background is gone from the trace (the corner is transparent)')
  check((await ai.getByLabel('Ignore holes').count()) === 1, 'Ignore holes is offered once the background is removed')
  const prep = requests.find((u) => /\/assets\/prep-.*\.js$/.test(u.pathname))
  const prepCsp = prep ? (await ai.request.get(prep.href)).headers()['content-security-policy'] ?? '' : ''
  check(prep && /script-src 'self' 'wasm-unsafe-eval';/.test(prepCsp), "the AI worker's own CSP allows WebAssembly")
  check(requests.every((u) => u.origin === new URL(url).origin || u.protocol === 'blob:' || u.protocol === 'data:'), 'everything the AI step loads comes from this site; nothing else is contacted')

  // The mask brush (#204): Keep paints back in what U²-Net took, without running it again.
  await setMode(ai, 'Clean up')
  await ai.locator('[data-clean-canvas]').waitFor()
  await ai.keyboard.press('k')
  const removed = () => ai.locator('[data-mask-removed]').getAttribute('data-mask-removed').then(Number)
  const before = await removed()
  check(before > 0.05, `Keep shows the mask, tinted where it removes (${before})`)
  for (let i = 0; i < 6; i++) await ai.keyboard.press(']')
  const models = requests.length
  const mb = await ai.locator('[data-clean-overlay]').boundingBox()
  await ai.mouse.move(mb.x + 2, mb.y + 2)
  await ai.mouse.down()
  await ai.mouse.move(mb.x + mb.width * 0.3, mb.y + 2, { steps: 8 })
  await ai.mouse.up()
  check((await removed()) < before, `a Keep stroke takes the tint off where it paints (${before} → ${await removed()})`)
  await retrace(ai, () => setMode(ai, 'Trace'))
  check((await alphaAt(ai, await exportSvg(ai), 2, 2)) === 255, 'leaving Clean up traces the kept corner, drawn again')
  check(!requests.slice(models).some((u) => /\.onnx$|\/models\//.test(u.pathname)), 'painting the mask doesn’t run background removal again')

  // Upscaling is for small images: a 120 px mark.
  const small = await ai.evaluate(async () => {
    const c = new OffscreenCanvas(120, 80)
    const x = c.getContext('2d')
    x.fillStyle = '#fff'
    x.fillRect(0, 0, 120, 80)
    x.fillStyle = '#c33'
    x.beginPath()
    x.arc(40, 40, 25, 0, 7)
    x.fill()
    const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    let s = ''
    for (const v of u) s += String.fromCharCode(v)
    return btoa(s)
  })
  await ai.locator('input[type=file]').setInputFiles({ name: 'small.png', mimeType: 'image/png', buffer: Buffer.from(small, 'base64') })
  // The Keep stroke is an edit: opening another image asks first.
  const discardMask = ai.getByRole('button', { name: 'Discard and open' })
  check(await discardMask.isVisible({ timeout: 5000 }).catch(() => false), 'opening another image after a Clean up stroke asks first')
  if (await discardMask.isVisible().catch(() => false)) await discardMask.click()
  await ai.locator('[data-step-bar="trace"]').waitFor()
  await ai.locator('[data-stat="paths"]', { hasText: /^\d/ }).waitFor()
  await traced(ai)
  await openRow(ai, 'prepare')
  await ai.getByLabel('Remove the background').uncheck()
  await retrace(ai, async () => {
    await ai.getByLabel('Upscale 4× with AI').check()
    await ai.locator('[data-prep-status]').waitFor({ state: 'detached', timeout: 120_000 })
  })
  check((await ai.getByRole('alert').count()) === 0, 'AI upscaling runs on a small image (Real-ESRGAN, in the browser)')
  await shot(ai, '07u-upscaled')

  // Recognising text: a line of type comes back as outlined shapes in a matched font.
  const poster = await ai.evaluate(async () => {
    const c = new OffscreenCanvas(720, 260)
    const x = c.getContext('2d')
    x.fillStyle = '#fff'
    x.fillRect(0, 0, 720, 260)
    x.fillStyle = '#1d3557'
    x.font = 'bold 56px sans-serif'
    x.fillText('Summer sale ends Sunday', 30, 110)
    x.font = '28px serif'
    x.fillText('Quality you can trust, every day', 30, 190)
    const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    let s = ''
    for (const v of u) s += String.fromCharCode(v)
    return btoa(s)
  })
  await ai.getByLabel('Upscale 4× with AI').uncheck()
  await ai.locator('input[type=file]').setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: Buffer.from(poster, 'base64') })
  await traced(ai)
  const textRequests = requests.length
  await retrace(ai, async () => {
    await ai.getByLabel(/Recognize text/).check()
    await ai.locator('[data-prep-status]').waitFor({ state: 'detached', timeout: 120_000 })
  })
  check((await ai.getByRole('alert').count()) === 0, 'text recognition runs (Tesseract, in the browser)')
  const found = (await ai.locator('[data-text-found]').textContent()) ?? ''
  check(/^Set as type: .+ \d+ px/.test(found), `and sets the text in a matched font (${found})`)
  check(requests.slice(textRequests).every((u) => u.origin === new URL(url).origin || u.protocol === 'blob:' || u.protocol === 'data:'), 'its engine, model and fonts all come from this site')
  await shot(ai, '07t-text')
  await ai.close()
}

// ---- Clean up's code not arriving: a message and the rest of the app, not a blank page ------------------------------------------------
{
  // Without the service worker, which would hand over its own copy of the code.
  const cu = await newPage({ width: 1440, height: 900 }, 'light', { serviceWorkers: 'block' })
  await cu.route(/\/assets\/(CleanUp|CleanPanel)-[\w-]+\.js$/, (r) => r.abort('internetdisconnected'))
  const logged = failures.length
  await cu.goto(url)
  await trySample(cu)
  await traced(cu)
  await setMode(cu, 'Clean up')
  await cu.locator('[data-part-failed]').first().waitFor()
  check((await cu.locator('[data-step-bar]').isVisible()) && (await cu.locator('[data-app-failed]').count()) === 0, 'Clean up that fails to load says so, and the rest of the app stays')
  // Expected here, and only here: the blocked downloads (the parts are fetched ahead once an image is open) and React's note of the error it caught.
  const expected = /^console: (Failed to load resource: net::ERR_INTERNET_DISCONNECTED|\S+: Part of the app didn’t load)/
  const rest = failures.splice(logged).filter((f) => !expected.test(f))
  failures.push(...rest)
  await cu.close()
}

// ---- Exports whose code doesn't arrive say so; pasted SVG code opens; a first trace can be stopped (audit) ----
{
  const ex = await newPage({ width: 1440, height: 900 }, 'light', { serviceWorkers: 'block' })
  await ex.route(/\/assets\/exports(Worker)?-[\w-]+\.js$/, (r) => r.abort('internetdisconnected'))
  const logged = failures.length
  await ex.goto(url)
  // SVG code pasted as text on the empty screen opens as an SVG.
  await ex.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/plain', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10H90V90H10Z" fill="#aa1111"/></svg>')
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt }))
  })
  await svgOpened(ex).catch(() => {})
  check((await ex.locator('svg[aria-label="Traced SVG"] path[fill="#aa1111"]').count()) === 1, 'SVG code pasted on the empty screen opens as an SVG')
  await ex.locator('[data-export-open]').click()
  await ex.getByRole('button', { name: 'Download PDF' }).click()
  await ex.locator('[data-export-error]').waitFor({ timeout: 10_000 }).catch(() => {})
  check(/didn’t load/.test((await ex.locator('[data-export-error]').textContent().catch(() => '')) ?? ''), 'a PDF whose code didn’t load says so, rather than doing nothing')
  // The header's Download says so too, at the top of the panel, at every step.
  await ex.keyboard.press('Escape')
  check(/didn’t load/.test((await ex.locator('[data-download-error]').first().textContent({ timeout: 5_000 }).catch(() => '')) ?? ''), 'and with the Export dialog closed, the panel says so')
  const expected = /^console: Failed to load resource: net::ERR_INTERNET_DISCONNECTED/
  const rest = failures.splice(logged).filter((f) => !expected.test(f))
  failures.push(...rest)
  await ex.close()
}
{
  const ft = await newPage({ width: 1440, height: 900 })
  await ft.goto(url)
  await trySample(ft)
  const shown = await ft.locator('[data-trace-cancel]').waitFor({ timeout: 5000 }).then(() => true, () => false)
  if (!shown) console.log('         the sample traced before the first-trace screen could be seen; skipping Stop')
  else {
    await ft.locator('[data-trace-cancel]').click()
    await ft.locator('[data-first-trace]').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
    // Long enough for the stopped trace to have come back, had it kept running.
    await ft.waitForTimeout(2500)
    check((await ft.locator('[data-first-trace]').count()) === 0 && (await ft.locator('svg[aria-label="Traced SVG"]').count()) === 0, 'Stop and close the image ends a first trace and goes back to the empty screen')
  }
  await ft.close()
}

// ---- An image pasted or dropped opens; a damaged PNG or JPEG says so; Copy SVG copies it (audit) ----
{
  const op = await newPage({ width: 1440, height: 900 })
  await op.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin })
  await op.goto(url)
  const png = await fixturePng(op, 'emblem.svg')
  // A PNG pasted as a file, as copying an image does.
  await op.evaluate((b64) => {
    const dt = new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'emblem.png', { type: 'image/png' }))
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt }))
  }, png)
  await traced(op)
  check((await op.locator('svg[aria-label="Traced SVG"] path').count()) > 0, 'an image pasted on the empty screen opens and traces')
  // Copy SVG puts the file's text on the clipboard.
  await openRow(op, 'export')
  await op.getByRole('button', { name: 'Copy SVG' }).first().click()
  await op.getByRole('button', { name: 'Copied' }).first().waitFor({ timeout: 10_000 }).catch(() => {})
  const copied = await op.evaluate(() => navigator.clipboard.readText()).catch(() => '')
  check(/^<svg[\s\S]*<\/svg>\s*$/.test(copied) && copied.includes('<path'), `Copy SVG puts the SVG on the clipboard (${copied.length.toLocaleString()} characters)`)
  await op.close()

  const dr = await newPage({ width: 1440, height: 900 })
  await dr.goto(url)
  // Dragged over the page and let go in the middle of it.
  await dr.evaluate((b64) => {
    const dt = new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'emblem.png', { type: 'image/png' }))
    const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2) ?? document.body
    for (const type of ['dragenter', 'dragover', 'drop']) at.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, png)
  await traced(dr)
  check((await dr.locator('svg[aria-label="Traced SVG"] path').count()) > 0, 'an image dropped on the page opens and traces')
  await dr.close()

  // Files that say they're a PNG or a JPEG but are cut short or scrambled.
  const bad = await newPage({ width: 1440, height: 900 })
  await bad.goto(url)
  const pngBytes = Buffer.from(png, 'base64')
  const damaged = [
    ['cut-short.png', 'image/png', pngBytes.subarray(0, 120)],
    ['scrambled.jpg', 'image/jpeg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF\0'), Buffer.alloc(400, 0x5a)])],
  ]
  for (const [name, mimeType, buffer] of damaged) {
    await bad.locator('input[type=file]').first().setInputFiles({ name, mimeType, buffer })
    const alert = bad.getByRole('alert').filter({ hasText: /could not be read/ })
    await alert.first().waitFor({ timeout: 10_000 }).catch(() => {})
    check((await alert.count()) > 0 && (await bad.locator('svg[aria-label="Traced SVG"]').count()) === 0, `a damaged ${mimeType === 'image/png' ? 'PNG' : 'JPEG'} says it could not be read, and nothing opens`)
  }
  await bad.close()
}

// ---- More detail in one area: the Detail brush marks it, leaving Clean up traces it at 2× and sets it in ----
{
  const md = await newPage({ width: 1440, height: 900 })
  await md.goto(url)
  await trySample(md)
  await traced(md)
  const before = await exportSvg(md)
  await setMode(md, 'Clean up')
  await md.locator('[data-clean-canvas]').waitFor()
  await md.keyboard.press('t')
  const tint = () => md.locator('[data-mask-removed]').getAttribute('data-mask-removed').then(Number)
  check((await tint()) === 0, 'Detail shows no area before one is painted')
  const box = await md.locator('[data-clean-overlay]').boundingBox()
  const paint = async (from, to) => {
    await md.mouse.move(box.x + box.width * from, box.y + box.height * 0.5)
    await md.mouse.down()
    await md.mouse.move(box.x + box.width * to, box.y + box.height * 0.5, { steps: 10 })
    await md.mouse.up()
  }
  await paint(0.3, 0.7)
  const painted = await tint()
  check(painted > 0.005, `a Detail stroke tints the area to trace at 2× (${painted})`)
  // Less detail takes part of it back.
  await md.keyboard.press('y')
  await paint(0.6, 0.7)
  check((await tint()) < painted, `Less detail takes the tint off where it paints (${painted} → ${await tint()})`)
  await shot(md, '20a-detail-area')
  await setMode(md, 'Trace')
  await md.locator('[data-detail-notice="working"]').waitFor({ timeout: 15_000 })
  await md.locator('[data-detail-notice]').waitFor({ state: 'detached', timeout: 60_000 })
  const after = await exportSvg(md)
  check(after !== before, 'leaving Clean up traces the painted area again and sets it into the trace')
  check((await md.locator('[data-detail-notice]').count()) === 0, 'and says nothing more once it is in')
  await shot(md, '20b-detail-traced')
  await md.close()
}

// ---- The Lasso, the Node lasso, Shift-click and one handle alone ----
// Lettering and an outline in one group, as in an illustrated logo: the Lasso picks just the letters.
{
  const lp = await newPage({ width: 1440, height: 900 })
  await lp.goto(url)
  const sq = (x, y) => `<path d="M${x} ${y}h20v20h-20z"/>`
  const file =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g id="Art">` +
    `<path id="Outline" d="M20 20H180V120H20Z" fill="none" stroke="#000" stroke-width="2"/>` +
    `<path id="Wave" d="M30 70C50 50 70 50 90 70C110 90 130 90 150 70" fill="none" stroke="#c00" stroke-width="2"/>` +
    `<g id="Word"><g id="T">${sq(20, 150)}</g><g id="O">${sq(60, 150)}</g></g>` +
    `<path id="Stroke" d="M110 150L130 170" fill="none" stroke="#000" stroke-width="2"/></g></svg>`
  await lp.locator('input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await svgOpened(lp)
  const sheet = await lp.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const at = (x, y) => [sheet.x + (sheet.width * x) / 200, sheet.y + (sheet.height * y) / 200]
  const loop = async (pts, mod) => {
    await lp.mouse.move(...at(...pts[0]))
    if (mod) await lp.keyboard.down(mod)
    await lp.mouse.down()
    for (const p of pts.slice(1)) await lp.mouse.move(...at(...p), { steps: 4 })
    const drawn = await lp.locator('[data-lasso]').count()
    await lp.mouse.up()
    if (mod) await lp.keyboard.up(mod)
    return drawn
  }
  const shiftClick = async (x, y) => {
    await lp.keyboard.down('Shift')
    await lp.mouse.click(...at(x, y))
    await lp.keyboard.up('Shift')
  }
  const boxed = async () => Number((await lp.locator('[data-selection-box]').getAttribute('data-selection-box').catch(() => 0)) ?? 0)
  // A loop round the lettering along the foot.
  await lp.keyboard.press('q')
  const word = [[10, 140], [190, 140], [190, 185], [10, 185]]
  const drew = await loop(word)
  check(drew === 1 && (await boxed()) === 3, `the Lasso draws a loop and picks each shape with a node in it, not their group: two letters and a stroke (${await boxed()})`)
  check((await lp.locator('#panel-edit input[type="number"], #panel-edit input[inputmode]').count()) > 0, 'the panel offers the Lasso’s selection the same position and size as Select’s')
  const firstD = () => lp.locator('svg[aria-label="Traced SVG"] path').nth(2).getAttribute('d')
  const unmoved = await firstD()
  await lp.keyboard.press('ArrowRight')
  check((await firstD()) !== unmoved, 'the arrows nudge it too')
  await lp.keyboard.press(`${MOD}+z`)
  await shiftClick(30, 160)
  check((await boxed()) === 2, `Shift-click takes a selected shape out (${await boxed()})`)
  await shiftClick(30, 160)
  check((await boxed()) === 3, `and Shift-click again puts it back (${await boxed()})`)
  await loop([[100, 140], [140, 140], [140, 180], [100, 180]], 'Alt')
  check((await boxed()) === 2, `an Alt loop takes out what it holds (${await boxed()})`)
  // Loops that start on a shape: on one not selected it draws (and moves nothing); on a selected one it does with Alt held.
  const ds = () => lp.locator('svg[aria-label="Traced SVG"] path').evaluateAll((els) => els.map((e) => e.getAttribute('d')).join('|'))
  const still = await ds()
  await lp.keyboard.press('Escape')
  await loop([[30, 160], [90, 145], [90, 175], [30, 175]])
  check((await boxed()) === 2 && (await ds()) === still, `a loop can start on a shape (${await boxed()} picked)`)
  await loop([[30, 160], [45, 145], [45, 180], [10, 180], [10, 145]], 'Alt')
  check((await boxed()) === 1 && (await ds()) === still, `and with Alt on a selected one, which stays where it is (${await boxed()} left)`)
  // Picked from the rail with the mouse, the arrows still nudge what's picked on the canvas.
  await lp.locator('[data-rail] [data-tool-group~="select"]').click()
  await loop(word)
  await lp.keyboard.press('ArrowRight')
  check((await ds()) !== still && (await lp.locator('[data-rail]').getByRole('radio', { name: 'Lasso', exact: true }).getAttribute('aria-checked')) === 'true', 'with the tool picked by mouse, the arrows nudge rather than switch tools')
  await lp.keyboard.press(`${MOD}+z`)
  await lp.locator('[data-rail] [data-tool-group~="select"]').focus()
  await lp.keyboard.press('Alt+ArrowDown')
  check((await lp.locator('[data-tool-menu]').count()) === 1, 'Alt and the down arrow list the tools in the slot')
  await lp.keyboard.press('Escape')
  // The Node lasso: nodes of the outline without the whole of it.
  await lp.keyboard.press('Shift+Q')
  await loop([[10, 10], [40, 10], [40, 40], [10, 40]])
  check((await lp.locator('[data-selected]').count()) === 1 && (await lp.locator('[data-node-selected]').count()) === 1, `the Node lasso picks just the outline's corner inside it (${await lp.locator('[data-node-selected]').count()} nodes)`)
  // A loop that starts right beside another node of that shape draws, and doesn't drag the node.
  const corner = await ds()
  await loop([[180.5, 20.5], [190, 10], [190, 130], [170, 130], [170, 30]])
  check((await ds()) === corner && (await lp.locator('[data-node-selected]').count()) === 1, `a Node lasso loop can start beside a node (${await lp.locator('[data-node-selected]').count()} picked)`)
  // Direct select: Shift-click adds a shape, and takes it out again.
  await lp.keyboard.press('a')
  await lp.mouse.click(...at(30, 160))
  await shiftClick(70, 160)
  const outlined = async () => Number((await lp.locator('[data-selection-outline]').getAttribute('data-selection-outline').catch(() => 0)) ?? 0)
  check((await outlined()) === 2, `Shift-click adds a shape in Direct select (${await outlined()})`)
  await shiftClick(70, 160)
  check((await outlined()) === 1, `and Shift-click takes it out again (${await outlined()})`)
  // With a node picked, a ⇧-click that misses onto the shape's body keeps shape and node.
  await lp.locator('[data-node="0:0"]').click()
  await shiftClick(30, 160)
  check((await outlined()) === 1 && (await lp.locator('[data-node-selected]').count()) === 1, 'a Shift-click that misses a node keeps the nodes picked')
  // One handle alone: ⌘ (or ⌥) held while dragging a smooth node's handle leaves its partner where it was.
  await lp.mouse.click(...at(90, 70))
  await lp.locator('[data-node="0:1"]').click()
  const wave = () => lp.locator('svg[aria-label="Traced SVG"] path[stroke="#c00"], svg[aria-label="Traced SVG"] path[stroke="#cc0000"]').first().getAttribute('d')
  const handle = async (part) => lp.locator(`[data-handle="0:1:${part}"]`).boundingBox()
  const drag = async (mod) => {
    const h = await handle('out')
    await lp.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    if (mod) await lp.keyboard.down(mod)
    await lp.mouse.down()
    await lp.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + 30, { steps: 5 })
    await lp.mouse.up()
    if (mod) await lp.keyboard.up(mod)
  }
  const inBefore = await handle('in')
  await drag('Meta')
  const inAfter = await handle('in')
  check(Math.abs(inAfter.y - inBefore.y) < 1 && Math.abs(inAfter.x - inBefore.x) < 1, `with ⌘ held a handle moves alone (${inBefore.y} → ${inAfter.y}; ${await wave()})`)
  await lp.keyboard.press(`${MOD}+z`)
  // Undo drops the node selection, and the handles on show are the selected nodes'.
  await lp.locator('[data-node="0:1"]').click()
  await drag(null)
  const inPaired = await handle('in')
  check(Math.abs(inPaired.y - inBefore.y) > 3, `without it, the other handle turns with it (${inBefore.y} → ${inPaired.y})`)
  await lp.close()
}
