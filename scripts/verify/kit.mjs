/**
 * What the parts of verify.mjs share: one browser per part, `check` and the list of failures,
 * new pages that fail on any console error or CSP violation, and the steps and checks
 * several parts run (the editor's, a trace, an export).
 */
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { shots, url } from './args.mjs'

/** The scripts folder, which fixture paths start from. */
export const SCRIPTS = new URL('../', import.meta.url)

export const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
export const failures = []
export const check = (ok, message) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${message}`)
  if (!ok) failures.push(message)
}

export async function newPage(viewport, colorScheme = 'light', options = {}) {
  const context = await browser.newContext({ viewport, colorScheme, acceptDownloads: true, ...options })
  const page = await context.newPage()
  // A minute for every wait: with the five parts at once a CI runner has taken over Playwright's 30 s for a trace.
  page.setDefaultTimeout(60_000)
  page.on('console', (m) => m.type() === 'error' && failures.push(`console: ${m.text()}`))
  page.on('pageerror', (e) => failures.push(`pageerror: ${e.message}`))
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP blocked ${e.blockedURI} (${e.violatedDirective})`)),
  )
  return page
}

export const shot = async (page, name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
/** "Try a sample", then the small badge, which these checks are written for (lib/sample.ts). `scope`: a page or a dialog. */
export const trySample = async (scope) => {
  await scope.getByRole('button', { name: 'Try a sample' }).click()
  await scope.getByRole('button', { name: 'Simple badge' }).click()
}

export async function traced(page) {
  // Attached, not visible: on a phone this line is at the panel's foot, which may be scrolled away or tucked.
  // A minute: the cardinal photo takes 7 to 8 s alone, and with the five parts at once a CI runner has passed 30 s.
  await page.getByText(/Traced in [\d,]+ ms$/).waitFor({ state: 'attached', timeout: 60_000 })
}

/** Wait for an opened SVG to be on the canvas. Its panel shows first, and until the drawing does a tool's key does nothing. */
export async function svgOpened(page) {
  await page.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  await page.locator('svg[aria-label="Traced SVG"]').waitFor({ state: 'attached', timeout: 15_000 })
}

/** Run an action that should cause a new trace, and wait for that trace. */
/** The rail folds each section to a row, one open at a time (components/Rows.tsx): open the one a check reaches into. */
export async function openRow(page, id) {
  // With a trace open: Export is a dialog (behind Download's arrow, or a phone's dock's Export), and the sticker is in the Make step.
  if ((await page.locator('[data-studio-panel]').count()) > 0) {
    if (id === 'export') {
      const open = (await page.locator('[data-step-bar]').count()) ? page.locator('[data-export-open]') : page.locator('nav[data-dock] [data-dock-slot="export"]')
      if ((await page.locator('[data-export-dialog][open]').count()) === 0) await open.click()
      return
    }
    if (id === 'sticker') {
      // The sticker's row is the Sticker card's options in Make (make/cards.ts).
      await setMode(page, 'Sticker & Cut')
      const card = page.locator('[data-make-card="sticker"]')
      if ((await card.getAttribute('aria-checked')) !== 'true') await card.click()
    }
  }
  const row = page.locator(`[data-row="${id}"]`).first()
  if ((await row.getAttribute('data-open')) === null) await row.locator('[aria-expanded]').first().click()
}
/** Click empty header space, between the image's menu and the steps: blurs a field without following a link or changing step. */
export async function blurField(page) {
  const bar = await page.locator('[data-step-bar]').boundingBox()
  await page.locator('header').click({ position: { x: bar ? bar.x - 24 : 700, y: 28 } })
}
/** Close the Export dialog, so the page behind it takes clicks again. */
export const closeExport = async (page) => {
  if ((await page.locator('[data-export-dialog][open]').count()) > 0) await page.locator('[data-export-dialog]').getByRole('button', { name: 'Close' }).click()
}
/** Each mode by the name these checks use, as the step it is in the header (ADR 0016); Edit is the Edit shapes toggle over the canvas. */
const STEP = { 'Clean up': 'clean', Trace: 'trace', 'Sticker & Cut': 'sticker' }
/** The mode the page is in: a wide screen's step bar's `data-step-bar`, or a phone's dock's `data-dock`. */
export const modeOf = async (page) => ((await page.locator('[data-step-bar]').count()) ? page.locator('[data-step-bar]').getAttribute('data-step-bar') : page.locator('nav[data-dock]').getAttribute('data-dock'))
/** Go to a mode on a phone: its slot in Look and Make's dock, or else the Steps button's picker. */
async function phoneMode(page, mode) {
  if ((await modeOf(page)) === mode) return
  const slot = page.locator(`nav[data-dock] [data-dock-slot="${mode}"]`)
  if (await slot.count()) return slot.click()
  await page.locator('[data-mode-button]').click()
  await page.locator(`[data-mode-picker] [data-step="${mode}"]`).click()
}
/** The view in force, lowercase (split, difference, vector). */
export const viewOf = async (page) => (await page.getByRole('radiogroup', { name: 'Compare' }).getByRole('radio', { checked: true }).getAttribute('aria-label'))?.toLowerCase()
/** Go to a mode: on a wide screen its step in the header, or Edit shapes; on a phone the dock (phoneMode). */
export async function setMode(page, name) {
  if (!(await page.locator('[data-step-bar]').count())) return phoneMode(page, name === 'Edit' ? 'edit' : STEP[name])
  if (name === 'Edit') {
    // Image has no Edit shapes: it is over Look and Make.
    if ((await modeOf(page)) === 'clean') await page.locator('[data-step="trace"]').click()
    if ((await modeOf(page)) !== 'edit') await page.locator('[data-edit-toggle]').click()
    return
  }
  if ((await modeOf(page)) === STEP[name]) return
  await page.locator(`[data-step="${STEP[name]}"]`).click()
}
/** Pick Split, Difference or Vector: the buttons at the canvas's foot. */
export async function setView(page, name) {
  const radio = page.getByRole('radiogroup', { name: 'Compare' }).getByRole('radio', { name, exact: true })
  if ((await radio.getAttribute('aria-checked')) !== 'true') await radio.click()
}
/** Pick an item in the Rulers dropdown at the canvas's top right, then shut it. */
export async function rulerMenu(page, name) {
  const menu = page.locator('[data-ruler-menu]')
  await menu.locator('> button').click()
  await menu.getByRole('menu').getByRole(/Show/.test(name) ? 'menuitemcheckbox' : name === 'Clear guides' ? 'menuitem' : 'menuitemradio', { name, exact: true }).click()
  if ((await menu.locator('> button').getAttribute('aria-expanded')) === 'true') await page.keyboard.press('Escape')
}
/** Open the header's image menu (rename, Replace, Start over), if it is shut. */
export async function fileMenu(page) {
  const button = page.locator('[data-file-menu] > button')
  if ((await button.count()) && (await button.getAttribute('aria-expanded')) === 'false') await button.click()
}

/**
 * Pick a look by its preset's name, and wait for the re-trace. In the studio the Look step's tiles are the radios, and
 * Centerline and Pixel art are behind More looks; picking the look in use does nothing, so nothing is waited for.
 */
export async function chooseLook(page, name) {
  const radio = page.getByRole('radio', { name }).first()
  const more = page.locator('[data-more-looks]')
  if ((await page.getByRole('radio', { name }).count()) === 0 && (await more.count())) await more.click()
  if ((await radio.getAttribute('aria-checked')) === 'true') return
  await retrace(page, () => radio.click())
}

export async function retrace(page, action) {
  const main = page.locator('main')
  const before = Number(await main.getAttribute('data-traces'))
  await action()
  await page.waitForFunction((n) => Number(document.querySelector('main').dataset.traces) > n, before, { timeout: 30_000 })
  await traced(page)
}


/** Render an SVG string in the page and read one pixel's alpha (0 = transparent). */
export async function alphaAt(page, svg, x, y) {
  return page.evaluate(
    async ([svg, x, y]) => {
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await img.decode()
      const c = new OffscreenCanvas(img.naturalWidth || 640, img.naturalHeight || 640)
      c.getContext('2d').drawImage(img, 0, 0)
      return c.getContext('2d').getImageData(x, y, 1, 1).data[3]
    },
    [svg, x, y],
  )
}

/** Percentage of pixels that differ between the left half and the mirrored right half. */
export async function asymmetry(page, svg) {
  return page.evaluate(async (svg) => {
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await img.decode()
    const w = 400
    const h = Math.round((img.naturalHeight / img.naturalWidth) * w)
    const c = new OffscreenCanvas(w, h)
    const x = c.getContext('2d')
    x.drawImage(img, 0, 0, w, h)
    const d = x.getImageData(0, 0, w, h).data
    let diff = 0
    let n = 0
    for (let yy = 0; yy < h; yy++)
      for (let xx = 0; xx < w / 2; xx++) {
        const a = (yy * w + xx) * 4
        const b = (yy * w + (w - 1 - xx)) * 4
        const delta = Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]) + Math.abs(d[a + 3] - d[b + 3])
        if (delta > 64) diff++
        n++
      }
    return (diff / n) * 100
  }, svg)
}

/** A fixture SVG (scripts/fixtures) rasterised to a 480 px PNG (or `size`), as a user would drop it. */
export async function fixturePng(page, file, size = 480) {
  const b64 = await page.evaluate(async ([svg, size]) => {
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await img.decode()
    const c = new OffscreenCanvas(size, size)
    c.getContext('2d').drawImage(img, 0, 0, size, size)
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }, [readFileSync(new URL(`./fixtures/${file}`, SCRIPTS), 'utf8'), size])
  return b64
}

export async function exportSvg(page) {
  await page.getByText(/^(Traced in [\d,]+ ms|Opened the SVG)$/).waitFor()
  // With the Export dialog open, its own button: the header's is behind it.
  // In the studio the header's Download is named for the Make card (Download sticker SVG): it saves an SVG on Print or web and Sticker.
  const header = page.locator('header [data-download="print"], header [data-download="sticker"]')
  const button = (await page.locator('[data-export-dialog][open]').count()) ? page.locator('[data-export-svg]') : (await header.count()) ? header.first() : page.getByRole('button', { name: 'Download SVG' })
  const [dl] = await Promise.all([page.waitForEvent('download'), button.click()])
  return readFileSync(await dl.path(), 'utf8')
}

/** A point on screen where the shape's own hit target is what a click lands on, as near its middle as possible. */
export async function pointOn(page, id) {
  return page.evaluate((id) => {
    const el = document.querySelector(`path[data-path-id="${id}"]`)
    const r = el.getBoundingClientRect()
    const hits = []
    for (let i = 1; i < 24; i++)
      for (let j = 1; j < 24; j++) {
        const x = r.x + (r.width * i) / 24
        const y = r.y + (r.height * j) / 24
        if (document.elementFromPoint(x, y) === el) hits.push({ x, y, d: Math.hypot(i - 12, j - 12) })
      }
    hits.sort((a, b) => a.d - b.d)
    return hits[0] ?? null
  }, id)
}

export const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
export const boxOf = (page) => page.locator('[data-selection-box] > rect:not([data-box-handle])').boundingBox()
export const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol

/** Smooth handles: dragging one swings its partner round; Alt bends one alone. */
export async function smoothChecks(page, label) {
  // Handles show only for selected nodes (and the neighbors' facing handles); select them all to see every one.
  await page.keyboard.press(`${MOD}+a`)
  // A smooth node whose out-handle has clear space round it on screen.
  const find = () => page.evaluate(() => {
    const at = (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }
    const nodes = new Map([...document.querySelectorAll('[data-node]')].map((el) => [el.dataset.node, at(el)]))
    const handles = new Map([...document.querySelectorAll('[data-handle]')].map((el) => [el.dataset.handle, at(el)]))
    const all = [...nodes.values(), ...handles.values()]
    for (const [key, n] of nodes) {
      const i = handles.get(`${key}:in`)
      const o = handles.get(`${key}:out`)
      if (!i || !o) continue
      const a = { x: n.x - i.x, y: n.y - i.y }
      const b = { x: o.x - n.x, y: o.y - n.y }
      const la = Math.hypot(a.x, a.y)
      const lb = Math.hypot(b.x, b.y)
      if (la < 12 || lb < 12) continue
      if ((a.x * b.x + a.y * b.y) / (la * lb) < 0.995) continue
      if (all.filter((p) => Math.hypot(p.x - o.x, p.y - o.y) < 14).length > 1) continue
      return { key, n, o }
    }
    return null
  })
  let pick = await find()
  let made = false
  if (!pick) {
    // Round stretches are drawn as single arcs, so a shape can have curves only between lines and no smooth
    // node of its own. Make one: smooth each corner in turn until one has room to drag.
    const corners = await page.locator('[data-node]').evaluateAll((els) => els.filter((e) => !document.querySelector(`[data-handle^="${e.dataset.node}:"]`)).map((e) => e.dataset.node))
    for (const key of corners.slice(0, 12)) {
      const b = await page.locator(`[data-node="${key}"]`).boundingBox()
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
      await page.getByRole('button', { name: 'Smooth' }).click()
      await page.keyboard.press(`${MOD}+a`)
      pick = await find()
      if (pick) {
        made = true
        break
      }
      await page.keyboard.press(`${MOD}+z`)
      await page.keyboard.press(`${MOD}+a`)
    }
  }
  if (!pick) {
    console.log(`         ${label}: no smooth node with room to drag; skipping the handle checks`)
    return
  }
  const inHandle = () =>
    page.locator(`[data-handle="${pick.key}:in"]`).evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
  const dragOut = async (alt) => {
    await page.mouse.move(pick.o.x, pick.o.y)
    if (alt) await page.keyboard.down('Alt')
    await page.mouse.down()
    for (let i = 1; i <= 5; i++) await page.mouse.move(pick.o.x + i * 3, pick.o.y - i * 5)
    await page.mouse.up()
    if (alt) await page.keyboard.up('Alt')
  }
  const before = await inHandle()
  await dragOut(false)
  const swung = await inHandle()
  const n = pick.n
  const a = { x: n.x - swung.x, y: n.y - swung.y }
  const o = { x: pick.o.x + 15 - n.x, y: pick.o.y - 25 - n.y }
  const cos = (a.x * o.x + a.y * o.y) / (Math.hypot(a.x, a.y) * Math.hypot(o.x, o.y))
  const kept = Math.abs(Math.hypot(a.x, a.y) - Math.hypot(n.x - before.x, n.y - before.y))
  check(Math.hypot(swung.x - before.x, swung.y - before.y) > 2 && cos > 0.999 && kept < 1, `${label}: dragging a smooth handle swings the other round, same length (cos ${cos.toFixed(4)})`)
  await page.keyboard.press(`${MOD}+z`)
  await page.keyboard.press(`${MOD}+a`)
  await dragOut(true)
  const alone = await inHandle()
  check(Math.hypot(alone.x - before.x, alone.y - before.y) < 0.5, `${label}: with Alt, only the dragged handle moves`)
  await page.keyboard.press(`${MOD}+z`)
  if (made) await page.keyboard.press(`${MOD}+z`)
}

/** Direct select: add a node on the outline, then smooth, sharpen and round corners. Leaves the shape as it was. */
export async function nodeOpChecks(page, label) {
  const nodes = () => page.locator('[data-node]').count()
  const handlesOf = (key) => page.locator(`[data-handle^="${key}:"]`).count()
  const outlineLength = () => page.locator('[data-outline-hit]').evaluate((el) => el.getTotalLength())
  const n0 = await nodes()
  const len0 = await outlineLength()
  const d0 = await page.locator('[data-outline-hit]').getAttribute('d')
  // A point on the outline, 37% of the way round, clear of existing nodes and
  // with the selected shape under it: on an edge shared with a neighbour, a
  // press goes to whichever shape is under the pointer.
  const spot = await page.evaluate(() => {
    const el = document.querySelector('[data-outline-hit]')
    const id = document.querySelector('[data-selected]').getAttribute('data-selected')
    const ownAt = (p) => document.elementsFromPoint(p.x, p.y).find((e) => e.dataset?.pathId)?.dataset.pathId === id
    const total = el.getTotalLength()
    const m = el.getScreenCTM()
    const taken = [...document.querySelectorAll('[data-node]')].map((n) => n.getBoundingClientRect())
    // The usual spots first, then every 5% round, so a retrace that moves a node doesn't fail the run.
    for (const f of [0.37, 0.21, 0.63, 0.81, 0.12, 0.5, ...Array.from({ length: 19 }, (_, i) => (i + 1) / 20)]) {
      const q = el.getPointAtLength(total * f)
      const p = new DOMPoint(q.x, q.y).matrixTransform(m)
      if (taken.every((r) => Math.hypot(r.x + r.width / 2 - p.x, r.y + r.height / 2 - p.y) > 16) && ownAt(p)) return { x: p.x, y: p.y }
    }
    return null
  })
  if (!spot) return label === 'sample' ? check(false, 'sample: a clear spot on the outline for node operations') : console.log(`         ${label}: no clear spot on the outline; skipping node operations`)
  await page.mouse.dblclick(spot.x, spot.y)
  const n1 = await nodes()
  const len1 = await outlineLength()
  check(n1 === n0 + 1 && (await page.locator('[data-node-selected]').count()) === 1, `${label}: double-clicking the outline adds a node and selects it (${n0} → ${n1})`)
  check(Math.abs(len1 - len0) / len0 < 0.002, `${label}: adding a node leaves the outline where it was (length ${len0.toFixed(1)} → ${len1.toFixed(1)})`)
  await page.keyboard.press(`${MOD}+z`)
  // ] and [ step through the nodes from the keyboard.
  const picked = () => page.locator('[data-node-selected]').getAttribute('data-node')
  await page.keyboard.press(']')
  const first = await picked()
  await page.keyboard.press(']')
  const second = await picked()
  await page.keyboard.press('[')
  check(first && second && first !== second && (await picked()) === first && (await page.locator('[data-node-selected]').count()) === 1, `${label}: ] and [ step from node to node (${first} → ${second} → back)`)
  await page.keyboard.press('Shift+]')
  await page.keyboard.press('Shift+[')
  check((await page.locator('[data-node-selected]').count()) === 2, `${label}: with Shift, ] adds the next node and [ going back keeps both (${await page.locator('[data-node-selected]').count()})`)
  await page.keyboard.press('Escape')

  // A corner (a node with no handles) and a curved node (one with both), read with every node selected so every handle shows.
  await page.keyboard.press(`${MOD}+a`)
  const keys = await page.locator('[data-node]').evaluateAll((els) => els.map((e) => e.dataset.node))
  const isClear = async (key) => {
    const b = await page.locator(`[data-node="${key}"]`).boundingBox()
    const others = await page.locator('[data-node], [data-handle]').evaluateAll((els, k) => els.filter((e) => e.dataset.node !== k && !(e.dataset.handle ?? '').startsWith(k + ':')).map((e) => e.getBoundingClientRect().toJSON()), key)
    return others.every((o) => Math.hypot(o.x - b.x, o.y - b.y) > 14) ? b : null
  }
  let corner = null
  let curved = null
  for (const k of keys) {
    const h = await handlesOf(k)
    if (!corner && h === 0) corner = (await isClear(k)) && k
    if (!curved && h === 2) curved = (await isClear(k)) && k
    if (corner && curved) break
  }
  const press = async (key) => {
    const b = await page.locator(`[data-node="${key}"]`).boundingBox()
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  }
  if (corner) {
    // The corner's angle, from the outline 4 units either side of it.
    const box = await page.locator(`[data-node="${corner}"]`).boundingBox()
    const angle = await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-outline-hit]')
      const at = new DOMPoint(x, y).matrixTransform(el.getScreenCTM().inverse())
      const total = el.getTotalLength()
      let best = 0
      for (let l = 0, bd = Infinity; l < total; l += 0.25) {
        const q = el.getPointAtLength(l)
        const d = Math.hypot(q.x - at.x, q.y - at.y)
        if (d < bd) (bd = d), (best = l)
      }
      const c = el.getPointAtLength(best)
      const a = el.getPointAtLength((best - 4 + total) % total)
      const b = el.getPointAtLength((best + 4) % total)
      const u = [a.x - c.x, a.y - c.y]
      const v = [b.x - c.x, b.y - c.y]
      return Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)))
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    await press(corner)
    await page.getByLabel('Corner radius').fill('3')
    await page.getByRole('button', { name: 'Round corner' }).click()
    const rounded = await outlineLength()
    // A 3 px arc in a corner of angle φ cuts 2 × 3 / tan(φ/2) of edge and adds 3 × (π − φ) of arc:
    // about 1.3 px at 90°, more at a sharper corner (at most: a short edge caps the radius).
    const cut = (6 / Math.tan(angle / 2) - 3 * (Math.PI - angle))
    check((await nodes()) === n0 + 1 && rounded < len0 && len0 - rounded < cut + 1, `${label}: Round corner replaces a corner with two nodes and an arc (outline ${len0.toFixed(1)} → ${rounded.toFixed(1)}, ${Math.round((angle * 180) / Math.PI)}° corner, at most about ${cut.toFixed(1)} shorter)`)
    await page.keyboard.press(`${MOD}+z`)
    await press(corner)
    await page.getByRole('button', { name: 'Smooth' }).click()
    check((await handlesOf(corner)) === 2, `${label}: Smooth gives a corner two handles`)
    await page.keyboard.press(`${MOD}+z`)
  } else if (label === 'sample') check(false, 'sample: a clear corner node for Round and Smooth')
  else console.log(`         ${label}: no clear corner node; skipping Round and Smooth`)
  if (curved) {
    await press(curved)
    await page.getByRole('button', { name: 'Sharpen' }).click()
    check((await handlesOf(curved)) === 0, `${label}: Sharpen drops a node's handles`)
    await page.keyboard.press(`${MOD}+z`)
  } else if (corner) {
    // No node between two curves (round stretches are single arcs): smooth a corner, then sharpen it again.
    await press(corner)
    await page.getByRole('button', { name: 'Smooth' }).click()
    const smoothed = await handlesOf(corner)
    await press(corner)
    await page.getByRole('button', { name: 'Sharpen' }).click()
    check(smoothed === 2 && (await handlesOf(corner)) === 0, `${label}: Sharpen drops a node's handles`)
    await page.keyboard.press(`${MOD}+z`)
    await page.keyboard.press(`${MOD}+z`)
  } else if (label === 'sample') check(false, 'sample: a clear curved node for Sharpen')
  else console.log(`         ${label}: no clear curved node; skipping Sharpen`)
  if (curved) {
    // One node selected: its own two handles and at most one facing handle from each neighbor.
    await press(curved)
    const shown = await page.locator('[data-handle]').count()
    check((await handlesOf(curved)) === 2 && shown <= 4, `${label}: selecting a node shows its handles and its neighbors' facing ones (${shown})`)
    // Delete re-fits the curve across the node: one node fewer, the outline about where it was.
    const before = await nodes()
    await page.keyboard.press('Delete')
    const len2 = await outlineLength()
    if ((await page.locator('[data-node-note]').innerText()).includes('where shapes meet')) {
      console.log(`         ${label}: that node is where shapes meet, so Delete kept it`)
      // It stays selected, so a second Delete is refused again rather than taking the whole shape.
      const shapes = await page.locator('path[data-path-id]').count()
      await page.keyboard.press('Delete')
      check((await nodes()) === before && (await page.locator('path[data-path-id]').count()) === shapes, `${label}: a second Delete on that node keeps the shape`)
    } else check((await nodes()) === before - 1 && Math.abs(len2 - len0) / len0 < 0.03, `${label}: deleting a smooth node re-fits the curve (outline ${len0.toFixed(1)} → ${len2.toFixed(1)})`)
    await page.keyboard.press(`${MOD}+z`)
  }
  check((await page.locator('[data-outline-hit]').getAttribute('d')) === d0, `${label}: undo puts the shape back exactly after the node operations`)
}

/** Select tool: rotate by quarter turns and by the handle, and simplify. Leaves the shape as it was. */
export async function shapeOpChecks(page, label, id) {
  const b0 = await boxOf(page)
  const d0 = await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')
  await openRow(page, 'tool')
  await page.getByRole('button', { name: 'Rotate 90° clockwise' }).click()
  const b1 = await boxOf(page)
  check(near(b1.width, b0.height) && near(b1.height, b0.width) && near(b1.x + b1.width / 2, b0.x + b0.width / 2), `${label}: ↻ 90° turns the shape a quarter about its center`)
  await page.getByRole('button', { name: 'Rotate 90° counterclockwise' }).click()
  const b2 = await boxOf(page)
  check(near(b2.x, b0.x, 0.5) && near(b2.width, b0.width, 0.5), `${label}: ↺ 90° turns it back`)
  await page.keyboard.press(`${MOD}+z`)
  await page.keyboard.press(`${MOD}+z`)
  check((await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')) === d0, `${label}: two Undos restore it exactly`)

  // The rotate handle, swung a quarter of the way round the centre with Shift: snaps to a multiple of 15°.
  const knob = await page.locator('[data-rotate-handle]').boundingBox()
  const k = { x: knob.x + knob.width / 2, y: knob.y + knob.height / 2 }
  const c = { x: b0.x + b0.width / 2, y: b0.y + b0.height / 2 }
  const r = Math.hypot(k.x - c.x, k.y - c.y)
  await page.mouse.move(k.x, k.y)
  await page.keyboard.down('Shift')
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) {
    const a = -Math.PI / 2 + (i / 8) * (Math.PI / 2 - 0.12) // just short of 90°: snaps to 90°
    await page.mouse.move(c.x + r * Math.cos(a), c.y + r * Math.sin(a))
  }
  await page.mouse.up()
  await page.keyboard.up('Shift')
  const b3 = await boxOf(page)
  check(near(b3.width, b0.height) && near(b3.height, b0.width), `${label}: dragging the rotate handle with Shift snaps to 90°`)
  await shot(page, `rot-${label}`)
  await page.keyboard.press(`${MOD}+z`)

  // Simplify: the button says what it would leave, and that's what you get.
  await page.getByLabel('Simplify').fill('2')
  check(await page.getByText('±2.00 px').isVisible(), `${label}: the Simplify slider is at ±2 px`)
  await page.waitForTimeout(400) // the count is worked out once the selection settles
  const button = page.getByRole('button', { name: /Simplify:|Already as simple/ })
  let text = await button.innerText()
  // A shape drawn exactly (a true circle) may already be as simple at ±2: try looser.
  for (const t of ['3', '4']) {
    if (/→/.test(text)) break
    await page.getByLabel('Simplify').fill(t)
    await page.waitForTimeout(200)
    text = await button.innerText()
  }
  const m = text.match(/(\d+) → (\d+)/)
  if (m) {
    await button.click()
    const after = await button.innerText()
    check(after.includes(`(${m[2]} nodes)`) || after.includes(`${m[2]} →`), `${label}: Simplify does what it says (${m[1]} → ${m[2]} nodes; now "${after}")`)
    await page.keyboard.press(`${MOD}+z`)
    check((await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')) === d0, `${label}: one Undo reverts Simplify`)
  } else {
    // A trace with no node to spare is a good one: the button says so, and stays off.
    check(/Already as simple/.test(text) && (await button.isDisabled()), `${label}: with nothing to remove by ±4 px, Simplify says so and is off ("${text}")`)
  }
}

/**
 * Pick a tool in the rail by name: its own button, or one in a slot that holds several (Select, Direct select,
 * the lassos and the Magic wand share one, the Pen and the node tools another, the Eraser, the Scissors and the Knife a third), from the list a right-click on the slot opens.
 */
export async function pickTool(page, name) {
  const rail = page.locator('[data-rail]')
  const own = rail.getByRole('radio', { name, exact: true })
  if (await own.count()) return own.click()
  const ID = { Select: 'select', 'Direct select': 'nodes', Lasso: 'lasso', 'Node lasso': 'nodeLasso', 'Magic wand': 'wand', Pen: 'pen', 'Add node': 'addNode', 'Delete node': 'deleteNode', Pencil: 'pencil', Smooth: 'smooth', Eraser: 'erase', Scissors: 'scissors', Knife: 'knife', Text: 'text', 'Type on a path': 'textPath' }[name]
  await rail.locator(`[data-tool-group~="${ID}"]`).click({ button: 'right' })
  await page.locator('[data-tool-menu]').getByRole('menuitemradio', { name, exact: true }).click()
}

/** Select tool: move, scale, typed size, nudge, multi-select, marquee, select all. */
export async function selectChecks(page, label, id, n) {
  await pickTool(page, 'Select')
  const at = await pointOn(page, id)
  await page.mouse.click(at.x, at.y)
  check((await page.locator('[data-selection-box]').getAttribute('data-selection-box')) === '1', `${label}: Select tool puts a box around the clicked shape`)
  const b0 = await boxOf(page)
  const d0 = await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')

  // Move by dragging the shape (snapping off, ⌘/Ctrl held: a traced shape's nodes sit among its neighbours', so it would snap to one).
  await page.mouse.move(at.x, at.y)
  await page.keyboard.down(MOD)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(at.x + i * 6, at.y + i * 4)
  await page.mouse.up()
  await page.keyboard.up(MOD)
  const b1 = await boxOf(page)
  check(near(b1.x - b0.x, 30) && near(b1.y - b0.y, 20), `${label}: dragging a shape moves it with the pointer (${(b1.x - b0.x).toFixed(1)}, ${(b1.y - b0.y).toFixed(1)})`)
  await page.keyboard.press(`${MOD}+z`)
  check((await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')) === d0, `${label}: one Undo puts the moved shape back`)

  // Scale from the bottom-right handle, then in proportion with Shift.
  const corner = await page.locator('[data-box-handle="1,1"]').boundingBox()
  const cx = corner.x + corner.width / 2
  const cy = corner.y + corner.height / 2
  const pastBefore = (await page.getByRole('button', { name: 'Undo' }).isEnabled())
  const editedBefore = await page.locator('[data-edited]').count()
  await page.mouse.click(cx, cy)
  check((await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')) === d0 && (await page.locator('[data-edited]').count()) === editedBefore && (await page.getByRole('button', { name: 'Undo' }).isEnabled()) === pastBefore, `${label}: clicking a scale handle without dragging changes nothing`)
  // (Snapping off here too: its sides would line up with its neighbors'.)
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.keyboard.down(MOD)
  for (let i = 1; i <= 4; i++) await page.mouse.move(cx + i * 10, cy + i * 5)
  await page.mouse.up()
  await page.keyboard.up(MOD)
  const b2 = await boxOf(page)
  check(near(b2.width - b0.width, 40) && near(b2.height - b0.height, 20) && near(b2.x, b0.x) && near(b2.y, b0.y), `${label}: dragging a corner scales from the opposite corner`)
  await shot(page, `${n}e-${label}-scaled`)
  await page.keyboard.press(`${MOD}+z`)
  await page.mouse.move(cx, cy)
  await page.keyboard.down('Shift')
  await page.mouse.down()
  for (let i = 1; i <= 4; i++) await page.mouse.move(cx + i * 10, cy + i * 2)
  await page.mouse.up()
  await page.keyboard.up('Shift')
  const b3 = await boxOf(page)
  check(Math.abs(b3.width / b3.height - b0.width / b0.height) < 0.03, `${label}: Shift keeps proportions (${(b0.width / b0.height).toFixed(3)} → ${(b3.width / b3.height).toFixed(3)})`)
  await page.keyboard.press(`${MOD}+z`)

  // Typed width, then a Shift+arrow nudge read back from X.
  // Typed key by key, as a person would, so each digit is its own change.
  const width = page.getByLabel('Width', { exact: true })
  const w0 = Number(await width.inputValue())
  await width.selectText()
  await width.pressSequentially(String(Math.round(w0 * 2)))
  await width.press('Enter')
  const b4 = await boxOf(page)
  check(Math.abs(b4.width / b0.width - Math.round(w0 * 2) / w0) < 0.02, `${label}: typing a width resizes the shape (${w0} → ${Math.round(w0 * 2)})`)
  await page.keyboard.press(`${MOD}+z`)
  check((await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')) === d0, `${label}: one Undo reverts the typed width`)
  // Typed key by key, the digits on the way (W = 1, 10…) must not round the
  // shape: the result is exactly what setting the value in one go gives.
  const target = String(Math.round(w0 * 1.5))
  await width.selectText()
  await width.pressSequentially(target)
  await width.press('Enter')
  const typed = await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')
  await page.keyboard.press(`${MOD}+z`)
  await width.fill(target)
  await width.press('Enter')
  const once = await page.locator(`path[data-path-id="${id}"]`).getAttribute('d')
  check(typed === once, `${label}: typing a width digit by digit gives exactly the same shape as setting it at once`)
  await page.keyboard.press(`${MOD}+z`)
  const x0 = Number(await page.getByLabel('X position').inputValue())
  await page.mouse.move(at.x, at.y) // focus back on the canvas, out of the field
  await blurField(page)
  await page.keyboard.press('Shift+ArrowRight')
  const x1 = Number(await page.getByLabel('X position').inputValue())
  check(near(x1 - x0, 10, 0.02), `${label}: Shift+→ nudges 10 px (${x0} → ${x1})`)
  await page.keyboard.press(`${MOD}+z`)

  await shapeOpChecks(page, label, id)

  // Shift-click adds a shape; a marquee from the margin takes every shape inside; ⌘A takes all.
  const other = await page.locator('path[data-path-id]').evaluateAll((els, id) => els.map((e) => e.dataset.pathId).filter((x) => x !== id), id)
  let added = false
  for (const o of other.slice(-8)) {
    const p = await pointOn(page, o)
    if (!p) continue
    await page.keyboard.down('Shift')
    await page.mouse.click(p.x, p.y)
    await page.keyboard.up('Shift')
    // The selection box re-renders after the click lands; read it once it has, not before.
    added = await page.waitForFunction(() => document.querySelector('[data-selection-box]')?.getAttribute('data-selection-box') === '2', null, { timeout: 5000 }).then(() => true, () => false)
    break
  }
  check(added, `${label}: Shift-click adds a second shape`)
  // Combine (#207): Unite folds the two into one shape, selected, and undoes in one step.
  if (added) {
    const before = await page.locator('path[data-path-id]').count()
    await openRow(page, 'tool')
    await page.getByRole('group', { name: 'Combine' }).getByRole('button', { name: 'Unite' }).click()
    await page.waitForFunction((n) => document.querySelectorAll('path[data-path-id]').length === n - 1, before, { timeout: 10000 }).catch(() => {})
    const united = (await page.locator('path[data-path-id]').count()) === before - 1 && (await page.locator('[data-selection-box]').getAttribute('data-selection-box')) === '1'
    check(united, `${label}: Unite joins two shapes into one, selected`)
    // Only undo what Unite did, never an earlier edit.
    if (united) {
      await page.keyboard.press(`${MOD}+z`)
      check((await page.locator('path[data-path-id]').count()) === before, `${label}: Undo puts both shapes back`)
    }
  }
  await page.keyboard.press('Escape')
  const total = await page.locator('path[data-path-id]').count()
  const sheet = await page.locator('svg[aria-label="Traced SVG"]').boundingBox()
  await page.mouse.move(sheet.x - 16, sheet.y - 16)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(sheet.x - 16 + ((sheet.width + 32) * i) / 5, sheet.y - 16 + ((sheet.height + 32) * i) / 5)
  await page.mouse.up()
  const swept = Number((await page.locator('[data-selection-box]').getAttribute('data-selection-box')) ?? 0)
  check(swept === total, `${label}: a marquee around the whole image selects all ${total} shapes (${swept})`)
  await page.keyboard.press('Escape')
  await page.keyboard.press(`${MOD}+a`)
  check(Number(await page.locator('[data-selection-box]').getAttribute('data-selection-box')) === total, `${label}: ${MOD}+A selects every shape`)
  // A Shift-click that misses every shape keeps the selection.
  await page.keyboard.down('Shift')
  await page.mouse.click(sheet.x - 10, sheet.y - 10)
  await page.keyboard.up('Shift')
  check(Number(await page.locator('[data-selection-box]').getAttribute('data-selection-box')) === total, `${label}: a Shift-click on empty canvas keeps the selection`)
  // Switching to Nodes narrows to one shape, so Delete can't remove shapes you can't see.
  await page.keyboard.press('a')
  await page.keyboard.press('Delete')
  check((await page.locator('path[data-path-id]').count()) === total - 1, `${label}: Delete in Nodes after select-all removes only the shape shown`)
  await page.keyboard.press(`${MOD}+z`)
  await page.keyboard.press('v')
  await page.keyboard.press('Escape')
  check((await page.locator('[data-selection-box]').count()) === 0, `${label}: Esc clears the selection`)

  // Double-click goes into the shape's nodes.
  await page.mouse.dblclick(at.x, at.y)
  check((await page.getByRole('radio', { name: 'Direct select' }).getAttribute('aria-checked')) === 'true' && (await page.locator('[data-node]').count()) > 0, `${label}: double-clicking a shape edits its nodes`)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('v')
}

export async function editorChecks(page, label, n) {
  await setMode(page, 'Edit')
  await setView(page, 'Vector')

  // Overlays, with custom colours.
  await page.getByLabel('Paths', { exact: true }).check()
  await page.getByLabel('Paths overlay color').fill('#00aa55')
  await page.getByLabel('Nodes', { exact: true }).check()
  await page.getByLabel('Nodes overlay color').fill('#aa00ff')
  const nodeRects = Number(await page.locator('[data-overlay="nodes"]').getAttribute('data-count'))
  const pathStroke = await page.locator('g[stroke="#00aa55"] path').count()
  check(nodeRects > 10 && pathStroke > 0, `${label}: overlays show ${pathStroke} outlines and ${nodeRects} nodes in the chosen colors`)
  check((await page.locator('[data-overlay="nodes"]').getAttribute('fill')) === '#aa00ff', `${label}: node color applied`)
  await shot(page, `${n}a-${label}-overlays`)

  // Select the largest shape with Direct select by clicking its hit target, then drag a node.
  await page.keyboard.press('a')
  check((await page.getByRole('radio', { name: 'Direct select' }).getAttribute('aria-checked')) === 'true', `${label}: A picks Direct select`)
  const hits = page.locator('path[data-path-id]')
  let best = 0
  let bestArea = -1
  const sheet = await page.locator('svg[aria-label="Traced SVG"]').boundingBox()
  // The largest shape with plenty of fitted nodes (an exact circle has four, and nothing to simplify; the sample's mountains have 22).
  const drawn = page.locator(`svg[aria-label="Traced SVG"] path`)
  for (let i = 0; i < (await hits.count()); i++) {
    const b = await hits.nth(i).boundingBox()
    const nodes = ((await drawn.nth(i).getAttribute('d')) ?? '').match(/[LC]/g)?.length ?? 0
    if (b && b.width * b.height > bestArea && b.width < sheet.width * 0.9 && nodes >= 20) [best, bestArea] = [i, b.width * b.height]
  }
  const target = hits.nth(best)
  const id = await target.getAttribute('data-path-id')
  const tb = await target.boundingBox()
  await target.dispatchEvent('pointerdown', { bubbles: true, clientX: tb.x + tb.width / 2, clientY: tb.y + tb.height / 2, pointerId: 1, isPrimary: true })
  await page.locator('[data-selected]').waitFor()
  check((await page.locator('[data-selected]').getAttribute('data-selected')) === id, `${label}: clicking a shape selects it`)
  const dBefore = await page.locator(`svg[aria-label="Traced SVG"] path`).nth(best).getAttribute('d')
  // A node with clear space around it: overlapping squares hand the press to whichever is on top.
  const boxes = await page.locator('[data-node]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))
  const free = boxes.findIndex((b, i) => boxes.every((o, j) => j === i || Math.hypot(o.x - b.x, o.y - b.y) > 14))
  const node = page.locator('[data-node]').nth(Math.max(0, free))
  const nb = await node.boundingBox()

  // A plain click, off-centre, selects the node and changes nothing.
  const wasDetached = (await page.locator('[data-edited]').count()) > 0
  await page.mouse.click(nb.x + nb.width - 1, nb.y + nb.height - 1)
  const dClicked = await page.locator('[data-selected] path').first().getAttribute('d')
  const nowDetached = (await page.locator('[data-edited]').count()) > 0
  check(dClicked === dBefore && nowDetached === wasDetached, `${label}: clicking a node selects it without moving it`)

  // Grabbed off-centre, the node moves by exactly the pointer's travel instead of jumping to it.
  const gx = nb.x + 1
  const gy = nb.y + 1
  // (Snapping off, ⌘/Ctrl held: it would come level with a neighbor.)
  await page.mouse.move(gx, gy)
  await page.mouse.down()
  await page.keyboard.down(MOD)
  for (let i = 1; i <= 5; i++) await page.mouse.move(gx + i * 8, gy + i * 6)
  await page.mouse.up()
  await page.keyboard.up(MOD)
  const nb2 = await node.boundingBox()
  const off = Math.hypot(nb2.x - nb.x - 40, nb2.y - nb.y - 30)
  check(off < 1.5, `${label}: a dragged node follows the pointer exactly (${off.toFixed(2)} px off)`)
  const dAfter = await page.locator(`[data-selected]`).locator('path').first().getAttribute('d')
  check(dAfter !== dBefore, `${label}: dragging a node reshapes the path`)
  await shot(page, `${n}b-${label}-node-dragged`)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  const dUndone = await page.locator(`svg[aria-label="Traced SVG"] path`).nth(best).getAttribute('d')
  check(dUndone === dBefore, `${label}: one Undo reverts the whole drag`)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z')
  const dRedone = await page.locator(`svg[aria-label="Traced SVG"] path`).nth(best).getAttribute('d')
  check(dRedone === dAfter, `${label}: Redo brings it back`)
  // Undo the drag again, so the checks below start from the traced shape.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  check((await page.locator(`svg[aria-label="Traced SVG"] path`).nth(best).getAttribute('d')) === dBefore, `${label}: and Undo takes it away again`)

  await smoothChecks(page, label)
  await nodeOpChecks(page, label)

  // A marquee from the margin selects the nodes inside it.
  const sheetBox = await page.locator('svg[aria-label="Traced SVG"]').boundingBox()
  await page.mouse.move(sheetBox.x - 12, sheetBox.y - 12)
  await page.mouse.down()
  for (let i = 1; i <= 4; i++) await page.mouse.move(sheetBox.x - 12 + ((sheetBox.width + 24) * i) / 4, sheetBox.y - 12 + ((sheetBox.height / 2 + 12) * i) / 4)
  await page.mouse.up()
  const picked = await page.locator('[data-node-selected]').count()
  const expected = await page.locator('[data-node]').evaluateAll((els, top) => els.filter((e) => e.getBoundingClientRect().y + e.getBoundingClientRect().height / 2 <= top).length, sheetBox.y + sheetBox.height / 2)
  check(picked > 1 && Math.abs(picked - expected) <= 1, `${label}: a marquee selects the nodes inside it (${picked} of ${expected} in the top half)`)
  await shot(page, `${n}b2-${label}-nodes-marquee`)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await selectChecks(page, label, id, n)

  // Mirror the left half onto the right.
  const before = await asymmetry(page, await exportSvg(page))
  await page.getByRole('radio', { name: 'Mirror' }).click()
  await page.locator('[data-overlay="axis"]').waitFor()
  await shot(page, `${n}c-${label}-mirror-tool`)
  await page.getByRole('button', { name: /Mirror left onto right/ }).click()
  await page.getByRole('radio', { name: 'Select', exact: true, checked: true }).waitFor({ timeout: 15000 })
  const after = await asymmetry(page, await exportSvg(page))
  check(after < 2, `${label}: mirrored export is symmetric (${before.toFixed(1)}% → ${after.toFixed(2)}% of pixels differ)`)
  await shot(page, `${n}d-${label}-mirrored`)

  // Changing a trace setting now asks first, and Keep editing keeps the edits.
  await setMode(page, 'Trace')
  await page.getByRole('radio', { name: /Illustration/ }).click()
  await page.getByRole('alertdialog').waitFor()
  check(true, `${label}: changing a setting after editing asks first`)
  await page.getByRole('button', { name: 'Keep editing' }).click()
  const stillSymmetric = await asymmetry(page, await exportSvg(page))
  check(stillSymmetric < 2, `${label}: Keep editing leaves the edits in place`)
}

export const VECTOR = 'svg[aria-label="Traced SVG"] path'
export const INKS = 'aside li[data-ink]'

export const siteOrigin = process.env.SITE ?? (new URL(url).hostname.endsWith('mattblack.space') ? null : new URL('/', url).href)
