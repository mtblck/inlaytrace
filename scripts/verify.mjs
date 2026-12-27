/**
 * End-to-end check in a real browser, against a running build.
 *
 *   npm run build && npm run preview &
 *   npm run verify                                   # local preview
 *   npm run verify -- https://inlaytrace.com/app/
 *   npm run verify -- --only editor,site             # some parts: desktop, editor, guide, phone, site
 *
 * Checks the app at the URL, then the site (landing page and docs) at that
 * URL's origin. Under mattblack.space the origin is the portfolio, so the site
 * checks are skipped there; SITE=<origin> runs them against another host.
 *
 * Env: CHROME_PATH (use an installed Chromium), SHOTS (directory for
 * screenshots), FIXTURE (an image file to trace in addition to the sample).
 *
 * It fails on any console error or CSP violation. That matters more than it
 * sounds: a CSP that blocks WebAssembly leaves a page that looks fine and
 * never traces anything, and only a real browser with the real headers sees it.
 */
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { encode as encodePng } from 'fast-png'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
const url = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? 'http://localhost:4173/app/'
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

// ---- Side by side ---------------------------------------------------------
// The checks come in parts that share nothing (each opens its own pages), and each part runs in a copy of this
// script with its own browser, all at once: about a minute in all, where one after another took four. Each copy's
// output is printed whole, in this order. `--only editor,site` runs some of them; VERIFY_PART=<part> runs one
// in this process.
// `site` is the landing page and docs, plus three short app checks to even out the parts.
const PARTS = ['desktop', 'editor', 'guide', 'phone', 'site']
const unknown = (only ?? []).filter((p) => !PARTS.includes(p))
if (unknown.length) throw new Error(`--only: no part ${unknown.join(', ')}. The parts: ${PARTS.join(', ')}.`)
const PART = process.env.VERIFY_PART
/** Whether this copy runs the checks of `part`. */
const runs = (part) => part === PART
if (!PART) {
  console.log(`\n  verify ${url}\n`)
  const started = Date.now()
  const results = await Promise.all(
    (only ?? PARTS).map(async (part) => {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), url], { env: { ...process.env, VERIFY_PART: part }, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (out += d))
      const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c ?? 1)).on('error', () => resolve(1)))
      return { part, out, code }
    }),
  )
  for (const { part, out } of results) console.log(`  ---- ${part}\n${out.trimEnd()}\n`)
  const failed = results.filter((r) => r.code !== 0).map((r) => r.part)
  console.log(failed.length ? `\n  Failed: ${failed.join(', ')}.\n` : `\n  All checks passed (${Math.round((Date.now() - started) / 1000)} s).\n`)
  process.exit(failed.length ? 1 : 0)
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const failures = []
const check = (ok, message) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${message}`)
  if (!ok) failures.push(message)
}

async function newPage(viewport, colorScheme = 'light', options = {}) {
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

const shot = async (page, name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
/** "Try a sample", then the small badge, which these checks are written for (lib/sample.ts). `scope`: a page or a dialog. */
const trySample = async (scope) => {
  await scope.getByRole('button', { name: 'Try a sample' }).click()
  await scope.getByRole('button', { name: 'Simple badge' }).click()
}

async function traced(page) {
  // Attached, not visible: a phone's dock shows the export panel, where this line is, only in its Export view.
  // A minute: the cardinal photo takes 7 to 8 s alone, and with the five parts at once a CI runner has passed 30 s.
  await page.getByText(/Traced in [\d,]+ ms$/).waitFor({ state: 'attached', timeout: 60_000 })
}

/** Run an action that should cause a new trace, and wait for that trace. */
/** The rail folds each section to a row, one open at a time (components/Rows.tsx): open the one a check reaches into. */
async function openRow(page, id) {
  // A wide screen's studio: Export is a dialog behind Download's arrow, the sticker a mode of its own, and the panel may be shut.
  if ((await page.locator('[data-studio-panel]').count()) > 0) {
    if (id === 'export') {
      if ((await page.locator('[data-export-dialog][open]').count()) === 0) await page.locator('[data-export-open]').click()
      return
    }
    if (id === 'sticker') await setMode(page, 'Sticker & Cut')
    if ((await page.locator('[data-studio-panel]').getAttribute('data-studio-panel')) === 'closed') await page.locator('[data-panel-toggle]').click()
  }
  const row = page.locator(`[data-row="${id}"]`).first()
  if ((await row.getAttribute('data-open')) === null) await row.locator('[aria-expanded]').first().click()
}
/** Close the Export dialog, so the page behind it takes clicks again. */
const closeExport = async (page) => {
  if ((await page.locator('[data-export-dialog][open]').count()) > 0) await page.locator('[data-export-dialog]').getByRole('button', { name: 'Close' }).click()
}
/** Pick a mode in the header's Mode dropdown (a wide screen). */
async function setMode(page, name) {
  const menu = page.locator('[data-pick="Mode"]')
  if ((await menu.locator('> button').getAttribute('aria-label')) === `Mode ${name}`) return
  await menu.locator('> button').click()
  await menu.getByRole('menuitemradio', { name, exact: true }).click()
}
/** Pick Split, Difference or Vector: the header's View dropdown on a wide screen, the buttons under the canvas on a phone. */
async function setView(page, name) {
  const menu = page.locator('[data-pick="View"]')
  if ((await menu.count()) === 0) return page.getByRole('radio', { name }).click()
  if ((await menu.getAttribute('data-value')) === name.toLowerCase()) return
  await menu.locator('> button').click()
  await menu.getByRole('menuitemradio', { name, exact: true }).click()
}
/** Pick an item in the header's Rulers dropdown, then shut it. */
async function rulerMenu(page, name) {
  const menu = page.locator('[data-ruler-menu]')
  await menu.locator('> button').click()
  await menu.getByRole('menu').getByRole(/Show/.test(name) ? 'menuitemcheckbox' : name === 'Clear guides' ? 'menuitem' : 'menuitemradio', { name, exact: true }).click()
  if ((await menu.locator('> button').getAttribute('aria-expanded')) === 'true') await page.keyboard.press('Escape')
}
/** Open the header's image menu (rename, Replace, Start over), if it is shut. */
async function fileMenu(page) {
  const button = page.locator('[data-file-menu] > button')
  if ((await button.count()) && (await button.getAttribute('aria-expanded')) === 'false') await button.click()
}

async function retrace(page, action) {
  const main = page.locator('main')
  const before = Number(await main.getAttribute('data-traces'))
  await action()
  await page.waitForFunction((n) => Number(document.querySelector('main').dataset.traces) > n, before, { timeout: 30_000 })
  await traced(page)
}


/** Render an SVG string in the page and read one pixel's alpha (0 = transparent). */
async function alphaAt(page, svg, x, y) {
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
async function asymmetry(page, svg) {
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

/** A fixture SVG (scripts/fixtures) rasterised to a 480 px PNG, as a user would drop it. */
async function fixturePng(page, file) {
  const b64 = await page.evaluate(async (svg) => {
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await img.decode()
    const c = new OffscreenCanvas(480, 480)
    c.getContext('2d').drawImage(img, 0, 0, 480, 480)
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }, readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8'))
  return b64
}

async function exportSvg(page) {
  await page.getByText(/^(Traced in [\d,]+ ms|Opened the SVG)$/).waitFor()
  // With the Export dialog open, its own button: the header's is behind it.
  const button = (await page.locator('[data-export-dialog][open]').count()) ? page.locator('[data-export-svg]') : page.getByRole('button', { name: 'Download SVG' })
  const [dl] = await Promise.all([page.waitForEvent('download'), button.click()])
  return readFileSync(await dl.path(), 'utf8')
}

/** A point on screen where the shape's own hit target is what a click lands on, as near its middle as possible. */
async function pointOn(page, id) {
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

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const boxOf = (page) => page.locator('[data-selection-box] > rect:not([data-box-handle])').boundingBox()
const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol

/** Smooth handles: dragging one swings its partner round; Alt bends one alone. */
async function smoothChecks(page, label) {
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

/** Nodes tool: add a node on the outline, then smooth, sharpen and round corners. Leaves the shape as it was. */
async function nodeOpChecks(page, label) {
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
    if ((await page.locator('[data-node-note]').innerText()).includes('where shapes meet')) console.log(`         ${label}: that node is where shapes meet, so Delete kept it`)
    else check((await nodes()) === before - 1 && Math.abs(len2 - len0) / len0 < 0.03, `${label}: deleting a smooth node re-fits the curve (outline ${len0.toFixed(1)} → ${len2.toFixed(1)})`)
    await page.keyboard.press(`${MOD}+z`)
  }
  check((await page.locator('[data-outline-hit]').getAttribute('d')) === d0, `${label}: undo puts the shape back exactly after the node operations`)
}

/** Select tool: rotate by quarter turns and by the handle, and simplify. Leaves the shape as it was. */
async function shapeOpChecks(page, label, id) {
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

/** Select tool: move, scale, typed size, nudge, multi-select, marquee, select all. */
async function selectChecks(page, label, id, n) {
  await page.getByRole('radio', { name: 'Select', exact: true }).click()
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
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  for (let i = 1; i <= 4; i++) await page.mouse.move(cx + i * 10, cy + i * 5)
  await page.mouse.up()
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
  await page.locator('header').click({ position: { x: 700, y: 28 } }) // empty header space: blurs the field without following a link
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
    added = (await page.locator('[data-selection-box]').getAttribute('data-selection-box')) === '2'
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
  check((await page.getByRole('radio', { name: 'Node select' }).getAttribute('aria-checked')) === 'true' && (await page.locator('[data-node]').count()) > 0, `${label}: double-clicking a shape edits its nodes`)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('v')
}

async function editorChecks(page, label, n) {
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

  // Select the largest shape with the Nodes tool by clicking its hit target, then drag a node.
  await page.keyboard.press('a')
  check((await page.getByRole('radio', { name: 'Node select' }).getAttribute('aria-checked')) === 'true', `${label}: A picks Node select`)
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
  await page.mouse.move(gx, gy)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(gx + i * 8, gy + i * 6)
  await page.mouse.up()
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

const VECTOR = 'svg[aria-label="Traced SVG"] path'
const INKS = 'aside li[data-ink]'

// ---- Desktop, sample image ------------------------------------------------
if (runs('desktop')) {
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
  const viewIs = async (name) => (await page.locator('[data-pick="View"]').getAttribute('data-value')) === name.toLowerCase()
  check(await viewIs('Split'), 'a new image opens on Split')
  // The workspace shell (#198): modes above the canvas, Edit's tools in a rail beside it.
  const modes = (await page.locator('[data-pick="Mode"]').getAttribute('data-items')).split(' ')
  check(modes.join() === 'clean,trace,edit,sticker', `the Mode dropdown offers Clean up, Trace, Edit and Sticker & Cut (${modes.join(', ')})`)
  check((await page.locator('[data-rail]').getByRole('radio').allInnerTexts()).join() === 'Move,Zoom,Eyedropper' && (await page.locator('[data-rail] [data-fill-swatch]').count()) === 1, 'Trace has the rail too: Move, Zoom and Eyedropper, then the swatch')
  const stageBox = async () => JSON.stringify(await page.locator('[data-stage]').boundingBox())
  const traceStage = await stageBox()
  await setMode(page, 'Edit')
  check((await stageBox()) === traceStage, `the canvas keeps its place and size in Edit: the tool rail is docked in every mode (${traceStage} vs ${await stageBox()})`)
  check(await viewIs('Vector'), 'starting to edit switches to Vector, hiding the original')
  const rail = page.locator('[data-rail]')
  {
    const r = await rail.boundingBox()
    const st = await page.locator('[data-stage]').boundingBox()
    check(r && st && Math.abs(st.x - (r.x + r.width)) < 1, `the canvas starts where the docked rail ends (${r && r.x + r.width} vs ${st && st.x})`)
  }
  check((await rail.getByRole('radio').count()) === 9 && (await rail.getByRole('button', { name: 'Undo' }).count()) === 0, 'Edit mode shows the tool rail: Select, Node select, Mirror, Fill, Gradient, Pen, Shape, Eraser and Knife')
  {
    // The rail shows icons, or icons with names; the tools keep their names either way.
    const slim = (await rail.boundingBox()).width
    await rail.getByRole('button', { name: 'Show tool names' }).click()
    const named = (await rail.boundingBox()).width
    check(slim < 60 && named > 150 && (await rail.getByRole('radio', { name: 'Select', exact: true }).count()) === 1, `Show tool names widens the rail (${slim} -> ${named} px)`)
    await rail.getByRole('button', { name: 'Icons only' }).click()
    check((await rail.boundingBox()).width === slim, 'Icons only folds it again')
  }
  // The mode bar: the modes, then Split/Difference/Vector, then Undo and Redo.
  const modeBar = page.locator('[data-workspace]')
  check((await modeBar.locator('[data-pick="View"]').count()) === 1 && (await modeBar.getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' }).count()) === 1, 'the header holds the View dropdown and Undo and Redo')
  await rail.getByRole('radio', { name: 'Node select' }).click()
  check((await page.locator('#panel-edit h2').first().innerText()) === 'Node select', 'the panel follows the rail’s tool')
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

  // Preset change re-traces.
  await retrace(page, () => page.getByRole('radio', { name: /Line art/ }).click())
  check((await page.locator(INKS).count()) === 1, 'line art traces to a single ink')
  await retrace(page, () => page.getByRole('radio', { name: /Pixel art/ }).click())
  {
    // Pixel art goes through Inlay's staircase: every coordinate a whole pixel, only straight lines.
    const ds = await page.locator(VECTOR).evaluateAll((els) => els.map((e) => e.getAttribute('d')))
    const fractional = ds.join(' ').match(/\d+\.\d+/g) ?? []
    check(ds.length > 3 && fractional.length === 0 && !ds.some((d) => /[CQSA]/i.test(d)), `pixel art is drawn on whole pixels with straight lines (${ds.length} paths)`)
  }
  await retrace(page, () => page.getByRole('radio', { name: /^Poster/ }).click())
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
    await openRow(page, 'type')
  }
  await retrace(page, () => page.getByRole('radio', { name: /^Logo/ }).click())

  // ---- Colours: replace and remove ------------------------------------------
  await setMode(page, 'Edit')
  const firstInk = page.locator(INKS).first()
  const bgHex = await firstInk.getAttribute('data-ink')
  await openRow(page, 'colors')
  await page.locator(INKS).nth(1).locator('input[type=color]').fill('#123456')
  check((await page.locator(`${VECTOR}[fill="#123456"]`).count()) > 0, 'replacing a color updates the preview')
  await firstInk.getByRole('button', { name: /^Remove/ }).click()
  await page.getByText('Restore all').waitFor()
  check((await page.locator(`${VECTOR}[fill="${bgHex}"]`).count()) === 0, `removing ${bgHex} drops its shapes`)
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
  await dialog.waitFor()
  check((await dialog.locator('kbd').count()) > 15, `? opens the shortcuts panel (${await dialog.locator('kbd').count()} keys listed)`)
  check((await dialog.locator('[data-shortcuts-mode]').evaluateAll((els) => els.map((e) => e.dataset.shortcutsMode))).join() === 'Clean up mode,Edit mode,Every mode', 'the shortcuts panel lists shortcuts per mode')
  await shot(page, '04d-shortcuts')
  await page.keyboard.press('Escape')
  const closed = await dialog.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false)
  check(closed, 'Esc closes the shortcuts panel')

  // One-letter shortcuts can be turned off (WCAG 2.1.4): then ? and V do nothing, and the header button still opens the list.
  {
    const modeNow = () => page.locator('[data-pick="Mode"] > button').getAttribute('aria-label')
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
    await dialog.locator('[data-single-keys]').uncheck()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    const before = await modeNow()
    await page.keyboard.press('v')
    await page.keyboard.press('Shift+Slash')
    const opened = await dialog.waitFor({ timeout: 800 }).then(() => true, () => false)
    check(!opened && (await modeNow()) === before, `with one-letter shortcuts off, ? and V do nothing (${before})`)
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
    await dialog.locator('[data-single-keys]').check()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }

  // Each preset's description shows in full under its name (side by side, they were cut off).
  const cut = await page.getByRole('radiogroup', { name: 'Image type' }).locator('.field-hint').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))
  check(cut.length === 0, `every preset's description fits (${cut.join(', ') || 'none cut off'})`)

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

  // Header icons: the keyboard opens the same panel; the tooltip shows on keyboard focus; sun/moon switches theme.
  const kb = page.getByRole('button', { name: 'Keyboard shortcuts' })
  await kb.click()
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await kb.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await page.waitForTimeout(400)
  const tipOpacity = await kb.locator('span').evaluate((el) => getComputedStyle(el).opacity)
  check(tipOpacity === '1', `the keyboard icon opens the panel, and its tooltip shows on keyboard focus (opacity ${tipOpacity})`)
  await page.getByRole('button', { name: 'Use dark theme' }).click()
  const themed = await page.evaluate(() => document.documentElement.dataset.theme)
  await shot(page, '04e-dark-header')
  await page.getByRole('button', { name: 'Use light theme' }).click()
  check(themed === 'dark' && (await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark', 'the moon switches to dark, then the sun back to light')
  await kb.blur()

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
    await page.getByRole('radio', { name: /^Logo/ }).click()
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
if (runs('desktop') && process.env.FIXTURE) {
  // A fresh page, so the sample's edits don't trigger the discard prompt.
  const fx = await newPage({ width: 1440, height: 900 })
  await fx.goto(url)
  await fx.locator('input[type=file]').setInputFiles(process.env.FIXTURE)
  await traced(fx)
  await retrace(fx, () => fx.getByRole('radio', { name: /Line art/ }).click())
  const light = await fx.getByRole('radio', { name: 'Light on dark' }).getAttribute('aria-checked')
  console.log(`         fixture: ${(await fileMenu(fx), await fx.locator('[data-image-info]').innerText())}, light ink auto-selected: ${light}`)
  await fx.keyboard.press('Escape')
  await shot(fx, '06-fixture')
  await editorChecks(fx, 'fixture', '07')
}

// ---- Exact shapes: on by default for flat art, and can be turned off -------
if (runs('desktop')) {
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
if (runs('desktop')) {
  const gr = await newPage({ width: 1440, height: 900 })
  // A shaded drawing as a PNG: the score's gradient fixture, pictured in the page.
  await gr.setContent(`<body style="margin:0">${readFileSync(new URL('./fixtures/gradients.svg', import.meta.url), 'utf8').replace('<svg ', '<svg width="640" height="640" ')}</body>`)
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

// ---- Sample picker: four images, each opening on the look that suits it --------
if (runs('phone')) {
  const sp = await newPage({ width: 1440, height: 900 })
  await sp.goto(url)
  await sp.getByRole('button', { name: 'Try a sample' }).click()
  const loaded = await sp.locator('[data-samples] [data-sample] img').evaluateAll((imgs) => Promise.all(imgs.map((i) => i.decode().then(() => i.naturalWidth > 0, () => false))))
  check(loaded.length === 4 && loaded.every(Boolean), 'Try a sample offers four samples, their pictures loaded')
  await sp.locator('[data-sample="sample-cardinal"]').click()
  await traced(sp)
  check((await sp.getByRole('radio', { name: /^Poster/ }).getAttribute('aria-checked')) === 'true' && (await sp.locator('[data-file-menu] .truncate').first().innerText()) === 'sample-cardinal', 'the cardinal photo opens on Poster')
  await sp.close()

  // In the guide, a sample's own look is the best guess.
  const sg = await newPage({ width: 1440, height: 900 })
  const guideUrl = new URL(url)
  guideUrl.searchParams.set('guide', '')
  await sg.goto(guideUrl.href)
  const dialog = sg.locator('dialog[data-guide]')
  await dialog.getByRole('button', { name: 'Try a sample' }).click()
  await dialog.locator('[data-sample="sample-night-window"]').click()
  await sg.locator('dialog[data-guide="look"]').waitFor()
  await sg.waitForFunction(() => document.querySelector('[data-look="illustration"] img'), null, { timeout: 30_000 })
  check((await dialog.locator('[data-look="illustration"]').getAttribute('aria-checked')) === 'true', 'in the guide, the night window sample starts on Smooth colors')
  await sg.close()
}

// ---- Groups and paint order ------------------------------------------------
if (runs('editor')) {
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
  const after = await gp.locator(`${VECTOR}`).evaluateAll((els) => els.map((e) => e.getAttribute('d')))
  check(after.slice(-2).join() === [before[1], before[2]].join() || after.slice(-2).sort().join() === [before[1], before[2]].sort().join(), 'To front paints the group last')
  await gp.keyboard.press(`${MOD}+z`)
  check((await gp.locator(`${VECTOR}`).evaluateAll((els) => els.map((e) => e.getAttribute('d')))).join() === before.join(), 'one Undo puts the order back')
  await gp.close()
}

// ---- Opening an SVG to edit ---------------------------------------------------
if (runs('editor')) {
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
  check((await sv.locator('[data-pick="Mode"]').getAttribute('data-value')) === 'edit', 'an SVG opens straight into the Edit tab')
  check((await sv.locator('[data-pick="View"]').getAttribute('data-value')) === 'vector', 'and in the Vector view: there is nothing to compare it with')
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
if (runs('editor')) {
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
if (runs('editor')) {
  const fp = await newPage({ width: 1440, height: 900 })
  await fp.goto(url)
  await fp.locator('input[type=file]').setInputFiles({ name: 'colouring.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(fp, 'colouring.svg'), 'base64') })
  await traced(fp)
  await retrace(fp, () => fp.getByRole('radio', { name: /Line art/ }).click())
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
if (runs('editor')) {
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
  await dp.close()
}

// ---- Shared edges (#212): a node moved on an edge two shapes share moves in both ----------
if (runs('editor')) {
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
if (runs('editor')) {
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
  check((await shapes.count()) === 2 && (await bp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '2', 'Break apart makes it two shapes, both selected')
  await bp.mouse.click(...at(100, 110))
  await bp.mouse.click(...at(165, 75))
  check((await bp.locator('[data-selection-box]').getAttribute('data-selection-box')) === '1', 'and each selects on its own')
  await bp.keyboard.press(`${MOD}+z`)
  check((await shapes.count()) === 1, 'one Undo joins them again')
  await bp.close()
}

// ---- Align, distribute and snap (#213) ------------------------------------------------
if (runs('editor')) {
  const al = await newPage({ width: 1440, height: 900 })
  await al.goto(url)
  const file = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><path d="M20 20L50 20L50 50L20 50Z" fill="#aa1111"/><path d="M80 40L110 40L110 70L80 70Z" fill="#11aa11"/><path d="M150 60L170 60L170 80L150 80Z" fill="#1111aa"/></svg>'
  await al.locator('input[type=file]').setInputFiles({ name: 'three.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await al.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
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
  await al.mouse.up()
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
if (runs('editor')) {
  const rp = await newPage({ width: 1280, height: 720 })
  await rp.goto(url)
  await trySample(rp)
  await traced(rp)
  const open = () => rp.locator('aside [data-row][data-open]').evaluateAll((els) => els.map((e) => e.dataset.row).join())
  check((await open()) === 'type', `Trace opens on What is it?, the other rows folded (${await open()})`)
  check((await rp.locator('[data-row="adjust"] [data-row-summary]').innerText()).includes('colors'), 'a folded row sums up its settings')
  await openRow(rp, 'adjust')
  check((await open()) === 'adjust', 'opening a row folds the one that was open')
  // The icon rail at the right: a row's icon opens the panel on that row, over the canvas; the open row's icon shuts the panel.
  const stage = async () => JSON.stringify(await rp.locator('[data-stage]').boundingBox())
  const openStage = await stage()
  await rp.locator('[data-panel-icon="adjust"]').click()
  check((await rp.locator('[data-studio-panel]').getAttribute('data-studio-panel')) === 'closed' && (await rp.locator('[data-row="adjust"]').isHidden()), 'the open row’s icon shuts the panel')
  check((await stage()) === openStage, 'and the canvas keeps its place and size: the panel opens over it')
  await rp.locator('[data-panel-icon="prepare"]').click()
  check((await open()) === 'prepare' && (await rp.locator('[data-row="prepare"]').isVisible()) && (await rp.locator('[data-panel-icon="prepare"]').getAttribute('aria-expanded')) === 'true', 'another row’s icon opens the panel on that row')
  // Sticker & Cut, a mode of its own.
  await setMode(rp, 'Sticker & Cut')
  check((await open()) === 'sticker' && (await rp.locator('[data-rail]').getByRole('radio').count()) === 3, 'Sticker & Cut is a mode with the sticker’s options as its panel and the three view tools')
  await rp.locator('[data-row="sticker"] [role=switch]').first().check()
  check(await rp.evaluate(() => document.documentElement.scrollHeight <= innerHeight), 'with Sticker on, the page stays the window’s height: the panel scrolls on its own')
  check(await rp.getByRole('button', { name: 'Download SVG' }).isVisible(), 'and Download stays in view, in the header')
  // Cut line options: round the art (a kiss cut), in cyan, named CutContour for print shops.
  await rp.getByRole('switch', { name: 'Add a cut line' }).check()
  await rp.getByRole('radiogroup', { name: 'Cut along' }).getByRole('radio', { name: 'Around the art' }).click()
  await rp.getByRole('button', { name: 'Cyan' }).click()
  await rp.waitForTimeout(800)
  const cutSvg = await exportSvg(rp)
  check(/<g id="CutContour">\s*<path id="cut-line"[^>]*stroke="#00aeef"/.test(cutSvg), 'a cut round the art exports in its color, on a CutContour layer')
  await setMode(rp, 'Edit')
  await openRow(rp, 'colors')
  await rp.locator('[data-rail]').getByRole('radio', { name: 'Pen' }).click()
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
  // The context bar under the header: the tool in hand, and its options while the panel's tool row isn't showing them.
  const bar = rp.getByRole('toolbar', { name: 'Tool options' })
  check((await bar.getAttribute('data-context-bar')) === 'select' && (await bar.locator('[data-bar-delete]').count()) === 0, 'the context bar names the tool, and leaves its options to the panel’s open tool row')
  await rp.locator('[data-panel-icon="tool"]').click()
  check((await bar.locator('[data-bar-delete]').isVisible()) && (await bar.getByRole('group', { name: 'Align selection' }).getByRole('button').count()) === 6, 'with the panel shut, the bar holds the selection’s align, group and delete')
  await rp.locator('[data-panel-toggle]').click()
  // Trace's own tools: Zoom zooms where you click, Move drags the view, the Eyedropper picks into the swatch and stays in hand.
  await setMode(rp, 'Trace')
  const zoomNow = async () => Number(await rp.locator('.mat[data-zoom]').getAttribute('data-zoom'))
  const st = await rp.locator('[data-stage]').boundingBox()
  const mid = [st.x + st.width / 2 - 100, st.y + st.height / 2]
  const fitZoom = await zoomNow()
  await rp.keyboard.press('z')
  check((await rp.locator('[data-rail]').getByRole('radio', { name: 'Zoom' }).getAttribute('aria-checked')) === 'true' && (await bar.getAttribute('data-context-bar')) === 'zoom', 'Z picks the Zoom tool')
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
  const inHand = await rp.locator('[data-rail] [data-fill-swatch]').getAttribute('data-fill-swatch')
  await rp.mouse.click(...mid)
  const pickedNow = await rp.locator('[data-rail] [data-fill-swatch]').getAttribute('data-fill-swatch')
  check(pickedNow !== inHand && (await rp.locator('[data-rail]').getByRole('radio', { name: 'Eyedropper' }).getAttribute('aria-checked')) === 'true', `the Eyedropper picks the image's color into the swatch and stays in hand (${inHand} -> ${pickedNow})`)
  await rp.keyboard.press('Escape')
  // The tool follows the cancelled pick a render later: wait for it rather than read at once.
  check(await rp.locator('[data-rail]').getByRole('radio', { name: 'Move', checked: true }).waitFor({ timeout: 3000 }).then(() => true, () => false), 'Esc puts the Eyedropper down, back to Move')
  await rp.close()
}

// ---- Group by object (#195): an icon sheet comes apart into one group per icon ----------
if (runs('editor')) {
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
if (runs('editor')) {
  const ly = await newPage({ width: 1440, height: 900 })
  await ly.goto(url)
  const r = (x, y, c) => `<rect x="${x}" y="${y}" width="30" height="30" fill="${c}"/>`
  const file =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g id="Layer_1" data-name="Background"><rect width="200" height="200" fill="#eeeeee"/></g>` +
    `<g id="Art_x20_work"><g id="Pair">${r(20, 20, '#cc3311')}${r(60, 20, '#113388')}</g><path id="Lone_x20_star" d="M120 20L150 20L150 50Z" fill="#00aa00"/></g></svg>`
  await ly.locator('input[type=file]').setInputFiles({ name: 'layers.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await ly.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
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
if (runs('editor')) {
  const gp = await newPage({ width: 1440, height: 900 })
  await gp.goto(url)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#eeeeee"/><rect id="Card" x="40" y="40" width="120" height="120" fill="#203b4e"/></svg>`
  await gp.locator('input[type=file]').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await gp.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
  await gp.keyboard.press('g')
  const sheet = await gp.locator('svg[aria-label="Traced SVG"]').boundingBox()
  const at = (x, y) => [sheet.x + (sheet.width * x) / 200, sheet.y + (sheet.height * y) / 200]
  // The middle of the card: left of the panel, which lies over the drawing's right side.
  await gp.mouse.click(...at(70, 100))
  const fields = gp.locator('[data-gradient-fields]')
  // With the panel folded away, the bar under the header has the tool's quick options.
  if ((await gp.locator('[data-studio-panel]').getAttribute('data-studio-panel')) === 'open') await gp.locator('[data-panel-toggle]').click()
  const gbar = gp.locator('[data-context-bar]')
  await gbar.locator('[data-bar-gradient-add]').click()
  await gbar.locator('[data-bar-gradient-angle]').fill('90')
  const turned = /<linearGradient[^>]*>/.exec(await exportSvg(gp))?.[0] ?? ''
  check(/x1="100"/.test(turned) && /x2="100"/.test(turned) && /y1="40"/.test(turned) && /y2="160"/.test(turned), `the bar adds a gradient and its Angle turns the line about its middle (${turned})`)
  await gbar.locator('[data-bar-gradient-preview]').click()
  await fields.waitFor()
  check((await gbar.locator('[data-bar-gradient]').count()) === 0, 'the bar’s preview opens the stop editor in the panel, and the bar’s copy of the options goes')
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

// ---- Shapes list, hide and lock, fill and stroke (#209), on a 2,500-shape drawing ----
if (runs('editor')) {
  const sp = await newPage({ width: 1440, height: 900 })
  await sp.goto(url)
  // A pale background, then a 50 × 50 grid of small squares in two colours.
  const squares = []
  for (let j = 0; j < 50; j++) for (let i = 0; i < 50; i++) squares.push(`<rect x="${i * 20 + 5}" y="${j * 20 + 5}" width="10" height="10" fill="${(i + j) % 2 ? '#cc3311' : '#113388'}"/>`)
  const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="#eeeeee"/>${squares.join('')}</svg>`
  await sp.locator('input[type=file]').setInputFiles({ name: 'grid.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(file) })
  await sp.locator('[data-svg-opened]').waitFor({ state: 'attached', timeout: 15_000 })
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

// ---- Soft shading as gradients -------------------------------------------------
if (runs('desktop')) {
  const gr = await newPage({ width: 1440, height: 900 })
  await gr.goto(url)
  await gr.locator('input[type=file]').setInputFiles({ name: 'shaded.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(gr, 'shaded.svg'), 'base64') })
  await traced(gr)
  await retrace(gr, () => gr.getByRole('radio', { name: /^Illustration/ }).click())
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

// ---- Each image shows at once, and opens in the look that suits it -----------------
if (runs('site')) {
  const ph = await newPage({ width: 1440, height: 900 })
  await ph.goto(url)
  const upload = (file) => ph.locator('input[type=file]').setInputFiles(typeof file === 'string' ? new URL(file, import.meta.url).pathname : file)
  const look = async (name) => (await ph.getByRole('radio', { name }).getAttribute('aria-checked')) === 'true'
  const count = (selector) => ph.locator(selector).count()
  const suggestions = async () => (await count('[data-photo-hint]')) + (await count('[data-drawing-hint]'))
  const shot = ph.waitForFunction(() => {
    const img = document.querySelector('[data-first-trace] img')
    if (!img?.complete || !img.naturalWidth) return false
    const r = img.getBoundingClientRect()
    return { shape: r.width / r.height / (img.naturalWidth / img.naturalHeight), wide: r.width, text: document.body.innerText, said: document.querySelector('[data-first-status]')?.textContent }
  })
  await upload('./fixtures/photos/rocket.jpg')
  const first = await (await shot).jsonValue()
  check(Math.abs(first.shape - 1) < 0.01 && first.wide > 300, `the image is on the canvas while its first trace runs (${Math.round(first.wide)} px wide)`)
  check(!/0 × 0/.test(first.text), 'and Export gives no size until there is one')
  check(first.said === 'Tracing rocket…', `a screen reader hears what is being traced (${first.said})`)
  await traced(ph)
  check((await ph.locator('[data-traces]').getAttribute('data-traces')) === '1' && (await look(/^Poster/)), 'a photo is traced once, straight in Poster')
  check((await count('[data-guessed="photo"]')) === 1 && (await suggestions()) === 0, 'the app says it picked the look, and suggests nothing more')
  // A painted poster has as many colors as a photo, but flat paint: Illustration suits it, not Poster.
  await upload('../apps/app/public/samples/pumpkin-patch.webp')
  await ph.locator('[data-guessed="illustration"]').waitFor({ timeout: 15_000 })
  check(await look(/^Illustration/), 'a drawing in many colors opens in Illustration')
  // Picked by hand, a look is yours: the next image opens in it, and the guess is only suggested.
  await ph.getByRole('radio', { name: /^Logo/ }).click()
  check((await count('[data-guessed]')) === 0 && (await suggestions()) === 0, 'a look picked by hand is left alone')
  await upload('./fixtures/photos/rocket.jpg')
  await ph.locator('[data-photo-hint]').waitFor({ timeout: 15_000 })
  check((await look(/^Logo/)) && (await count('[data-guessed]')) === 0, 'and the next image keeps it, with Poster suggested for a photo')
  await ph.getByRole('button', { name: 'Use Poster' }).click()
  check((await look(/^Poster/)) && (await suggestions()) === 0, 'Use Poster picks it, and the suggestion goes')
  // Taking the app's suggestion isn't a look of your own: the next image is guessed again.
  await upload({ name: 'emblem.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(ph, 'emblem.svg'), 'base64') })
  await ph.locator('[data-guessed="logo"]').waitFor({ timeout: 15_000 })
  check((await look(/^Logo/)) && (await suggestions()) === 0, 'a logo then opens in Logo, with nothing suggested')
  await ph.close()
}

// ---- Batch: several images, one zip --------------------------------------------
if (runs('site')) {
  const bt = await newPage({ width: 1440, height: 900 })
  await bt.goto(url)
  const a = Buffer.from(await fixturePng(bt, 'emblem.svg'), 'base64')
  const b = Buffer.from(await fixturePng(bt, 'pinwheel.svg'), 'base64')
  await bt.locator('input[type=file]').setInputFiles([
    { name: 'emblem.png', mimeType: 'image/png', buffer: a },
    { name: 'pinwheel.png', mimeType: 'image/png', buffer: b },
    { name: 'emblem.png', mimeType: 'image/png', buffer: b },
    { name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>') },
  ])
  const dialog = bt.locator('[data-batch]')
  await dialog.waitFor()
  check((await dialog.getByRole('listitem').count()) === 4, 'dropping several images opens the batch, one row each')
  await dialog.getByRole('button', { name: 'Trace all' }).click()
  await dialog.getByRole('button', { name: 'Download zip' }).and(bt.locator(':enabled')).waitFor({ timeout: 60_000 })
  check((await dialog.locator('[data-batch-item="done"]').count()) === 3 && (await dialog.locator('[data-batch-item="skipped"]').count()) === 1, 'three traced, the SVG skipped')
  const [dl] = await Promise.all([bt.waitForEvent('download'), dialog.getByRole('button', { name: 'Download zip' }).click()])
  const names = Object.keys(unzipSync(readFileSync(await dl.path())))
  check(names.sort().join() === 'emblem-2.svg,emblem.svg,pinwheel.svg', `the zip has an SVG per image, same names kept apart (${names.join(', ')})`)
  check((await bt.getByRole('button', { name: 'Try a sample' }).count()) === 1, 'and nothing opened on the page meanwhile')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await bt.close()
}

// ---- Guided trace: a look by eye, tidy up, a sticker --------------------------------
if (runs('guide')) {
  const gd = await newPage({ width: 1440, height: 900 })
  const guideUrl = new URL(url)
  guideUrl.searchParams.set('guide', '')
  await gd.goto(guideUrl.href)
  const dialog = gd.locator('dialog[data-guide]')
  await dialog.waitFor()
  check(!new URL(gd.url()).searchParams.has('guide'), '?guide opens the guided trace, and leaves the URL')
  await trySample(dialog)
  await gd.locator('dialog[data-guide="look"]').waitFor()
  const stepFocus = () => gd.evaluate(() => (document.activeElement?.matches('[data-guide-body] h3, #guide-title') ? document.activeElement.textContent : null))
  check(!!(await stepFocus()), `after a sample, focus moves to the next step's heading (${await stepFocus()})`)
  await gd.waitForFunction(() => document.querySelectorAll('[data-look] img').length >= 4, null, { timeout: 30_000 })
  check((await dialog.getByRole('radio', { name: /Flat colors/ }).getAttribute('aria-checked')) === 'true', 'each look is traced to pick from, and the sample starts on Flat colors (its best guess)')
  const swapped = await gd
    .waitForFunction(() => document.querySelector('[data-look="logo"]')?.getAttribute('data-look-quality') === 'full', null, { timeout: 60_000 })
    .then(() => true, () => false)
  check(swapped, 'the best guess’s card swaps in its full-size trace')
  const fullCards = () => gd.locator('[data-look-quality="full"]').evaluateAll((els) => els.map((e) => e.dataset.look).join())
  check((await fullCards()) === 'logo', `only the picked look is traced in full (${await fullCards()})`)
  await dialog.locator('[data-look="photo"]').click()
  await gd.waitForFunction(() => document.querySelector('[data-look="photo"]')?.dataset.lookQuality === 'full', null, { timeout: 60_000 })
  check((await fullCards()) === 'logo,photo', `another card picked sharpens too, and the first keeps its full trace (${await fullCards()})`)
  await retrace(gd, () => dialog.locator('[data-look="logo"]').click())
  await dialog.getByRole('button', { name: 'Next: tidy it up' }).click()
  await traced(gd)
  {
    const split = dialog.locator('[data-guide-split]')
    const box = await split.locator('xpath=..').boundingBox()
    const grip = await split.locator('div').nth(1).boundingBox()
    const mid = grip.y + grip.height / 2 - (box.y + box.height / 2)
    await gd.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await gd.mouse.down()
    await gd.mouse.move(box.x + box.width * 0.25, grip.y + grip.height / 2, { steps: 4 })
    await gd.mouse.up()
    const now = Number(await split.getAttribute('aria-valuenow'))
    check(Math.abs(mid) < 2 && Math.abs(now - 25) <= 2, `the compare grip sits in the middle of the image (${mid.toFixed(1)} px off) and dragging it moves the split (${now}%)`)
  }
  // The Colors stepper starts on the colors the trace found (at most Logo's 8), not the cap.
  const colorsShown = async () => Number(await dialog.getByRole('slider', { name: 'Colors' }).inputValue())
  // The count the trace found, once the trace on screen matches the settings.
  const fills = async () => Number(await gd.locator('dialog [data-guide-found]').getAttribute('data-guide-found'))
  await gd.locator('dialog [data-guide-found]').waitFor()
  await gd.waitForTimeout(1500)
  const startAt = await colorsShown()
  const found = await fills()
  check(startAt === Math.min(8, found), `the Colors stepper starts on the ${found} colors the trace found (shows ${startAt}), not Logo's cap of 8`)
  await retrace(gd, () => dialog.getByRole('button', { name: 'More colors' }).click())
  check((await colorsShown()) === startAt + 1, `Tidy up re-traces as its choices change (${startAt} colors → ${startAt + 1})`)
  {
    const on = async (name) => dialog.getByRole('switch', { name }).isChecked()
    check((await on(/Remove blur/)) && (await on(/Keep painted outlines/)) && (await on(/Set text in a font/)), 'the guide starts with Remove blur, Keep painted outlines and Set text in a font on')
  }
  {
    // 2× is always offered, and says why when it can't apply; the background toggle is the same one in every look.
    const finer = dialog.getByRole('switch', { name: /Trace at 2×/ })
    const why = await finer.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby'))?.textContent ?? '')
    check((await finer.count()) === 1 && ((await finer.isDisabled()) ? /Not for this image/.test(why) : !/Not for this image/.test(why)), `Tidy up offers Trace at 2×, with a note when it doesn’t apply (${(await finer.isDisabled()) ? 'off: ' + why : 'on offer'})`)
    const cut = dialog.getByRole('switch', { name: /Remove the background/ })
    check((await cut.count()) === 1 && !(await cut.isChecked()) && (await dialog.getByRole('switch', { name: /Ignore holes/ }).count()) === 0, 'Tidy up offers Remove the background, with Ignore holes only once it’s on')
    const beside = await dialog.locator('[data-guide-working]').evaluate((el) => el.parentElement?.querySelector('h3')?.textContent ?? '')
    check(beside === 'Tidy it up', 'what’s running shows beside the Tidy it up heading, not over the image')
  }
  await retrace(gd, () => dialog.getByRole('switch', { name: /Keep painted outlines/ }).uncheck())
  await dialog.getByRole('button', { name: 'Next: finish' }).click()
  await dialog.getByRole('radio', { name: 'Sticker' }).click()
  await dialog.getByRole('switch', { name: /Add a cut line/ }).check()
  await gd.waitForFunction(() => !document.querySelector('dialog[data-guide] button:disabled'), null, { timeout: 30_000 })
  const [dl] = await Promise.all([gd.waitForEvent('download'), dialog.getByRole('button', { name: 'Download SVG' }).click()])
  const svg = readFileSync(await dl.path(), 'utf8')
  check(svg.includes('sticker-backing') && svg.includes('cut-line'), 'the guide downloads a sticker with its backing and cut line')
  await dialog.getByRole('button', { name: 'Open in the full app' }).click()
  await openRow(gd, 'sticker')
  check((await dialog.count()) === 0 && (await gd.getByRole('switch', { name: /^Sticker/ }).isChecked()), 'Open in the full app closes it, with the sticker on in the panel')
  await setMode(gd, 'Trace')
  await openRow(gd, 'prepare')
  check(!(await gd.getByRole('checkbox', { name: /Keep painted outlines/ }).isChecked()), 'Keep painted outlines, turned off in Tidy up, is off in the full app')
  // Don't guide me next time keeps ?guide shut.
  // The panel is scrolled down to the export column: click it where it is.
  await openRow(gd, 'type')
  await gd.locator('[data-section="what-is-it"] [data-guide-me]').evaluate((b) => b.click())
  await dialog.getByRole('button', { name: '← Back' }).click()
  await dialog.getByLabel('Don’t guide me next time').check()
  await dialog.getByRole('button', { name: 'Close the guide' }).click()
  await dialog.waitFor({ state: 'detached' })
  await gd.waitForTimeout(100)
  check(await gd.evaluate(() => document.activeElement !== document.body), 'closing the guide gives focus back to the page’s controls, not the page itself')
  await gd.goto(guideUrl.href)
  await traced(gd)
  check((await dialog.count()) === 0, 'Don’t guide me next time keeps the landing page’s link from opening it again')
  // A use-case page's link (lib/uses.ts) opens the guide set up for its job, even so: it's what the link is for.
  const plotterUrl = new URL(url)
  plotterUrl.searchParams.set('guide', 'plotter')
  await gd.goto(plotterUrl.href)
  await dialog.waitFor()
  check((await dialog.locator('[data-guide-use="plotter"]').count()) === 1, '?guide=plotter opens the guide set up for a pen plotter, after Don’t guide me next time too')
  check((await dialog.getByRole('heading', { name: 'Start with an image' }).count()) === 1, 'and starts on a new image, not the last session')
  await trySample(dialog)
  const single = dialog.locator('[data-look="centerline"]')
  await gd.waitForFunction(() => document.querySelector('[data-look="centerline"]')?.getAttribute('aria-checked') === 'true', null, { timeout: 30_000 }).catch(() => {})
  check((await single.getAttribute('aria-checked')) === 'true' && (await single.innerText()).includes('Best for a plotter'), 'the image starts on Single-line strokes, marked best for a plotter')
  await dialog.getByRole('button', { name: 'Next: tidy it up' }).click()
  await traced(gd)
  await dialog.getByRole('button', { name: 'Next: finish' }).click()
  await gd.waitForFunction(() => !document.querySelector('dialog[data-guide] button:disabled'), null, { timeout: 30_000 })
  const [dxf] = await Promise.all([gd.waitForEvent('download'), dialog.locator('[data-guide-download="dxf"]').click()])
  check(readFileSync(await dxf.path(), 'utf8').includes('ENTITIES'), 'and its Finish offers a DXF download')
  await gd.close()
}

// ---- Target size: search the settings for a file that fits -------------------
if (runs('guide')) {
  const ts = await newPage({ width: 1440, height: 900 })
  await ts.goto(url)
  await trySample(ts)
  await traced(ts)
  const sizeNow = async () => {
    await ts.getByText(/Traced in [\d,]+ ms$/).waitFor()
    const t = await ts.locator('[data-stat="size"]').innerText()
    return parseFloat(t) * (/KB/.test(t) ? 1024 : 1)
  }
  await ts.waitForTimeout(800) // the size shown is the optimised file's, worked out just after the trace
  const before = await sizeNow()
  const target = Math.floor((before * 0.92) / 102.4) / 10 // a little under the current size, in KB
  await openRow(ts, 'adjust')
  await ts.getByLabel('Target size in KB').fill(String(target))
  await ts.getByRole('button', { name: 'Find settings' }).click()
  const result = ts.locator('[data-size-result]')
  await result.waitFor({ timeout: 60_000 })
  const text = await result.innerText()
  check(/\(from [\d.]+ KB\)/.test(text), `Target size finds settings under ${target} KB (“${text.split('\n')[0]}”)`)
  await retrace(ts, () => ts.getByRole('button', { name: 'Use these settings' }).click())
  await ts.waitForTimeout(800)
  const after = await sizeNow()
  check(after <= target * 1024 + 51, `and using them gives that size (${(before / 1024).toFixed(1)} → ${(after / 1024).toFixed(1)} KB)`)
  await ts.close()
}

// ---- Symmetry: detected, offered, enforced ---------------------------------
if (runs('guide')) {
  const sym = await newPage({ width: 1440, height: 900 })
  await sym.goto(url)
  const png = (file) => fixturePng(sym, file)

  await sym.locator('input[type=file]').setInputFiles({ name: 'pinwheel.png', mimeType: 'image/png', buffer: Buffer.from(await png('pinwheel.svg'), 'base64') })
  await traced(sym)
  await setMode(sym, 'Edit')
  await sym.getByRole('radio', { name: 'Mirror' }).click()
  const note = sym.locator('[data-detected]')
  await note.waitFor({ timeout: 15000 })
  check(/repeats 5 times/.test(await note.innerText()), `a five-fold mark is detected as one (“${(await note.innerText()).trim()}”)`)
  check((await sym.getByRole('radio', { name: 'Turn' }).getAttribute('aria-checked')) === 'true', 'the detected turn is set up in the Mirror tool')
  await shot(sym, '07s-turn-detected')
  const svgBefore = await exportSvg(sym)
  await sym.getByRole('button', { name: 'Repeat the top slice 5 times' }).click()
  await sym.getByRole('radio', { name: 'Select', exact: true, checked: true }).waitFor({ timeout: 15000 })
  const svgAfter = await exportSvg(sym)
  check(svgAfter !== svgBefore && (svgAfter.match(/<path\b/g) ?? []).length >= 2, 'repeating the slice replaces the drawing with turned copies')
  await shot(sym, '07t-turned')

  // A mirror-symmetric mark: the detected axis, and a way back to it after moving it.
  const emblem = Buffer.from(await png('emblem.svg'), 'base64')
  await sym.locator('input[type=file]').setInputFiles({ name: 'emblem.png', mimeType: 'image/png', buffer: emblem })
  const discard = sym.getByRole('button', { name: /Discard/ })
  if (await discard.isVisible().catch(() => false)) await discard.click()
  // The new image opens in Trace: wait for it, not for the last image's trace line.
  await sym.locator('[data-pick="Mode"][data-value="trace"]').waitFor()
  await traced(sym)
  await setMode(sym, 'Edit')
  await sym.getByRole('radio', { name: 'Mirror' }).click()
  const found = sym.locator('[data-detected]', { hasText: 'vertical axis' })
  await found.waitFor({ timeout: 15000 })
  // The trace may be upscaled, so the middle is half the traced width, not 240.
  const at = Number(/x = ([\d.]+)/.exec(await found.innerText())[1])
  const middle = Number(await sym.locator('#axis-pos').getAttribute('max')) / 2
  check(Math.abs(at - middle) <= 1, `a mirror-symmetric mark is detected as one, at its middle (x = ${at} of ${middle * 2})`)
  await sym.locator('#axis-pos').fill('100')
  await sym.getByRole('button', { name: 'Use this axis' }).click()
  check(Number(await sym.locator('#axis-pos').inputValue()) === at, `Use this axis puts the detected axis back (${await sym.locator('#axis-pos').inputValue()})`)
  await sym.close()
}

// ---- Centerline: single strokes ----------------------------------------------
if (runs('site')) {
  const cl = await newPage({ width: 1440, height: 900 })
  await cl.goto(url)
  await cl.locator('input[type=file]').setInputFiles({ name: 'drawing.png', mimeType: 'image/png', buffer: Buffer.from(await fixturePng(cl, 'strokes.svg'), 'base64') })
  await traced(cl)
  await retrace(cl, () => cl.getByRole('radio', { name: /Centerline/ }).click())
  const strokes = cl.locator(`${VECTOR}[fill="none"][stroke]`)
  const n = await strokes.count()
  const subpaths = n ? ((await strokes.first().getAttribute('d')).match(/M/g) ?? []).length : 0
  check(n > 0 && subpaths >= 5 && subpaths <= 8, `Centerline draws the pen drawing as single strokes (${subpaths} strokes for 6 drawn)`)
  const auto = await cl.getByText(/^Auto \([\d.]+ px\)$/).innerText()
  const measured = Number(/([\d.]+)/.exec(auto)[1])
  // Drawn 3 units wide on a 200-unit drawing; small images are upscaled to trace, so in trace pixels:
  const drawn = (3 / 200) * Number(/width="([\d.]+)"/.exec(await exportSvg(cl))[1])
  check(Math.abs(measured - drawn) < 0.15 * drawn, `the stroke width is measured from the ink (${auto}; drawn ${drawn.toFixed(1)} px)`)
  await openRow(cl, 'adjust')
  await retrace(cl, () => cl.getByLabel('Stroke width').fill('2'))
  check((await strokes.first().getAttribute('stroke-width')) === '2', 'a set stroke width is what gets drawn')
  const svg = await exportSvg(cl)
  check(/fill="none"/.test(svg) && /stroke-width="2"/.test(svg) && /stroke-linecap="round"/.test(svg), 'the exported SVG keeps the strokes, round-capped')
  await setMode(cl, 'Edit')
  check(await cl.getByRole('radio', { name: 'Mirror' }).isDisabled(), 'Mirror is off for strokes (its booleans work on filled shapes)')
  await shot(cl, '07c-centerline')
  await cl.close()
}

// ---- AI preparation: background removal and upscaling, in the browser -------
if (runs('editor')) {
  const ai = await newPage({ width: 1440, height: 900 })
  const requests = []
  ai.on('request', (r) => requests.push(new URL(r.url())))
  await ai.goto(url)
  await ai.locator('input[type=file]').setInputFiles(new URL('./fixtures/photos/coffee.jpg', import.meta.url).pathname)
  await traced(ai)
  check((await alphaAt(ai, await exportSvg(ai), 2, 2)) === 255, 'before removing the background, the corner is drawn')
  await openRow(ai, 'prepare')
  await retrace(ai, async () => {
    await ai.getByLabel('Remove the background').check()
    await ai.locator('[data-prep-status]').waitFor({ state: 'detached', timeout: 120_000 })
  })
  check((await ai.getByRole('alert').count()) === 0, 'background removal runs (U²-Net, in the browser)')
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
  await ai.locator('[data-pick="Mode"][data-value="trace"]').waitFor()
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

// ---- Installable, and works offline -----------------------------------------
if (runs('phone')) {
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
}

// ---- Dark theme and mobile ------------------------------------------------
if (runs('phone')) {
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
  check((await dark.getByRole('alertdialog').innerText()).includes('can’t be undone'), 'Start over asks first')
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
  // The phone's dock: Trace's panel one part at a time, and the Modes button for the others.
  const dock = mobile.locator('[data-dock]')
  check(await dock.isVisible(), 'a phone has the dock at the foot of the screen')
  check((await mobile.locator('[data-workspace]').isHidden()) && (await mobile.locator('[data-rail]').count()) === 0, 'and no mode tabs or tool rail above the canvas')
  check(await mobile.getByRole('radiogroup', { name: 'Image type' }).isVisible(), 'Trace opens on Type')
  check(await mobile.locator('[data-section="adjust"]').isHidden(), 'with Adjust put away')
  await dock.locator('[data-dock-slot=tune]').click()
  check((await mobile.locator('[data-section="adjust"]').isVisible()) && (await mobile.getByRole('radiogroup', { name: 'Image type' }).isHidden()), 'Tune shows Adjust instead')
  const canvasTop = (await mobile.locator('main > div').first().boundingBox()).y
  await mobile.locator('aside').evaluate((a) => a.scrollTo({ top: 400 }))
  check((await mobile.locator('main > div').first().boundingBox()).y === canvasTop, 'the canvas stays put while the panel scrolls')
  check(await mobile.getByRole('button', { name: 'Download SVG' }).isVisible(), 'Download stays in reach')
  check((await mobile.locator('[data-mode-button]').innerText()).trim() === 'Modes', 'the dock’s middle slot is labeled Modes')
  await mobile.locator('[data-mode-button]').click()
  {
    const tops = await mobile.locator('[data-mode-picker] [role=menuitemradio]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
    check(tops.length >= 2 && new Set(tops).size === 1, `the modes sit in one row (${tops.join()})`)
  }
  await mobile.getByRole('menuitemradio', { name: /Trace/ }).click()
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
        (await mobile.getByRole('button', { name: 'Download SVG' }).isVisible()) &&
        (await mobile.getByRole('radio', { name: 'Vector' }).isVisible()) &&
        (await mobile.getByRole('radiogroup', { name: 'Image type' }).isHidden()),
      'the canvas takes the room, with the view row and Download still showing',
    )
    await shot(mobile, '09-mobile-tucked')
    await dock.locator('[data-dock-slot=type]').click()
    check((await mobile.locator('aside').getAttribute('data-panel')) === null && (await mobile.getByRole('radiogroup', { name: 'Image type' }).isVisible()), 'a dock button brings the panel back')
  }
  await mobile.locator('[data-mode-button]').click()
  await mobile.getByRole('menuitemradio', { name: /Edit/ }).click()
  check((await dock.getAttribute('data-dock')) === 'edit', 'the Modes button switches to Edit')
  check((await dock.locator('[data-dock-slot]').allInnerTexts()).map((t) => t.trim()).join() === 'Select,Nodes,Combine,Draw', `Edit's dock has Select, Nodes, Combine and Draw (${(await dock.locator('[data-dock-slot]').allInnerTexts()).join()})`)
  await dock.locator('[data-dock-slot=draw]').click()
  check((await mobile.locator('[data-dock-list=draw]').getByRole('menuitemradio').allInnerTexts()).join() === 'Pen,Shape,Fill,Gradient,Eraser,Knife', 'tapping Draw lists its tools')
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
    await tp.locator('[data-mode-button]').click()
    await tp.getByRole('menuitemradio', { name: /Edit/ }).click()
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

// ---- The site: landing page and docs ----------------------------------------
const siteOrigin = process.env.SITE ?? (new URL(url).hostname.endsWith('mattblack.space') ? null : new URL('/', url).href)
// ---- Clean up (#199, #200, #203): edit the image, then trace it --------------
if (runs('phone')) {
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
  check((await rail.getByRole('radio').allInnerTexts()).join() === 'Crop,Straighten,Brush,Eraser,Despeckle,Heal,Fill,Magic wand,Keep,Remove', 'Clean up has Crop, Straighten, Brush, Eraser, Despeckle, Heal, Fill, Magic wand, Keep and Remove in its rail')
  check((await rail.getByRole('radio', { name: 'Keep' }).isDisabled()) && (await rail.getByRole('radio', { name: 'Remove' }).isDisabled()), 'Keep and Remove wait for Remove the background')
  check((await size()) === '640x640', `Clean up shows the image at its own size (${await size()})`)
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
  await pp.locator('[data-mode-button]').click()
  await pp.getByRole('menuitemradio', { name: /Clean up/ }).click()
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

if (runs('site') && siteOrigin) {
  console.log(`\n  site ${siteOrigin}\n`)
  const landing = await newPage({ width: 1440, height: 900 })
  const res = await landing.goto(siteOrigin)
  check(res?.ok(), `landing page loads (${res?.status()})`)
  const siteCsp = res?.headers()['content-security-policy'] ?? ''
  check(siteCsp.includes("'sha256-") && !siteCsp.includes('worker-src'), "the landing page gets the site's CSP, not the app's")
  const trace = await landing.getByRole('link', { name: 'Trace an image' }).getAttribute('href')
  check((await landing.request.get(new URL(trace, siteOrigin).href)).ok(), `"Trace an image" leads to the app (${trace})`)
  // Every same-site link on the page resolves.
  const hrefs = [...new Set(await landing.locator('a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))))]
  const broken = []
  for (const h of hrefs) if (!(await landing.request.get(new URL(h, siteOrigin).href)).ok()) broken.push(h)
  check(!broken.length, `the landing page's ${hrefs.length} links resolve${broken.length ? ` (broken: ${broken.join(', ')})` : ''}`)
  const meta = await landing.evaluate(() => ({
    canonical: document.querySelector('link[rel=canonical]')?.getAttribute('href'),
    og: document.querySelector('meta[property="og:image"]')?.getAttribute('content'),
    data: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)['@type']),
  }))
  check(meta.canonical === 'https://inlaytrace.com/' && meta.og === 'https://inlaytrace.com/og.png' && meta.data.includes('SoftwareApplication'), `the landing page has a canonical, a share image and SoftwareApplication data (${JSON.stringify(meta)})`)
  check((await landing.request.get(new URL('og.png', siteOrigin).href)).ok(), 'the share image loads')
  await shot(landing, '11-landing')

  // The use-case pages: each in the sitemap, its button opening the guide set up for its job.
  const useSitemap = await (await landing.request.get(new URL('sitemap-0.xml', siteOrigin).href)).text()
  for (const [path, use] of [['cricut/', 'cricut'], ['laser-cutting/', 'laser'], ['single-line-svg/', 'plotter'], ['screen-printing/', 'screen-print'], ['blurry-logo-to-vector/', 'blurry-logo']]) {
    const page = await newPage({ width: 1280, height: 900 })
    const r = await page.goto(new URL(path, siteOrigin).href)
    const cta = await page.locator('.m-hero .button').getAttribute('href')
    const faq = await page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)['@type']))
    check(r?.ok() && useSitemap.includes(`/${path}`) && cta === `/app/?guide=${use}` && faq.includes('FAQPage'), `/${path} loads, is in the sitemap, has FAQ data, and its button opens the guide for ${use} (${cta})`)
    await page.close()
  }

  // The comparison page keeps the old hero: the badge as pixels and as shapes, split by a line the range input and a drag both move.
  const cmp = await newPage({ width: 1440, height: 900 })
  check((await cmp.goto(new URL('compare/', siteOrigin).href))?.ok(), 'the comparison page loads')
  const pos = () => cmp.locator('#compare').evaluate((el) => parseFloat(el.style.getPropertyValue('--pos')))
  await cmp.waitForFunction(() => parseFloat(document.getElementById('compare')?.style.getPropertyValue('--pos')) === 50, null, { timeout: 5000 }).catch(() => {})
  check((await pos()) === 50 && (await cmp.locator('#compare circle.node').count()) > 50, `the comparison hero sweeps to the middle and marks Inlay's nodes (${await cmp.locator('#compare circle.node').count()})`)
  const range = cmp.getByRole('slider', { name: 'Pixels or shapes' })
  await range.focus()
  for (let i = 0; i < 10; i++) await cmp.keyboard.press('ArrowRight')
  check((await pos()) === 60, `the arrow keys move the line (${await pos()}%)`)
  const box = await cmp.locator('#compare').boundingBox()
  await cmp.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2)
  await cmp.mouse.down()
  await cmp.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2)
  await cmp.mouse.up()
  check(Math.abs((await pos()) - 25) < 1.5 && Math.abs(Number(await range.inputValue()) - 25) <= 1, `dragging the picture moves the line and the slider with it (${(await pos()).toFixed(1)}%)`)
  await cmp.close()

  const still = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const quiet = await still.newPage()
  await quiet.goto(new URL('compare/', siteOrigin).href)
  await quiet.waitForTimeout(300)
  check((await quiet.locator('#compare').evaluate((el) => el.style.getPropertyValue('--pos'))) === '50%', 'with reduced motion the hero starts still, at the middle')
  await still.close()

  // The app's old address (mattblack.space/tools/img-to-svg/ before inlaytrace.com) keeps working.
  const old = await landing.request.get(new URL('tools/img-to-svg/some/deep/link', siteOrigin).href, { maxRedirects: 0 })
  check(old.status() === 308 && old.headers().location === 'https://inlaytrace.com/app/some/deep/link', `the old app address redirects to inlaytrace.com/app/ (${old.status()} → ${old.headers().location})`)
  const privacy = await landing.request.get(new URL('privacy/', siteOrigin).href)
  check(privacy.ok() && (await privacy.text()).includes('images never leave your device'), 'the privacy page loads')
  // Inlay is free: the terms and privacy notice keep room for paid features later, and the paid pages are gone.
  // Privacy still names Paddle and Supabase, for accounts left from the HD beta; the terms don't sell anything.
  for (const [path, must] of [['terms/', 'Inlay has no paid features today'], ['privacy/', 'If we add paid features'], ['privacy/', 'If you joined the HD beta']]) {
    const r = await landing.request.get(new URL(path, siteOrigin).href)
    check(r.ok() && (await r.text()).includes(must), `/${path} loads and says “${must}”`)
  }
  const terms = await (await landing.request.get(new URL('terms/', siteOrigin).href)).text()
  check(!terms.includes('Paddle') && !terms.includes('Merchant of Record'), "the terms don't mention Paddle")
  for (const path of ['pricing/', 'refunds', 'app/buy/', 'app/account']) {
    const r = await landing.request.get(new URL(path, siteOrigin).href, { maxRedirects: 0 })
    const to = path.startsWith('app/') ? '/app/' : '/'
    check(r.status() === 307 && r.headers().location === to, `/${path} redirects to ${to} (${r.status()} → ${r.headers().location})`)
  }
  // The SVG editor page (#201): listed in the sitemap, and its button opens the app ready to edit.
  const editorPage = await newPage({ width: 1280, height: 900 })
  check((await editorPage.goto(new URL('svg-editor/', siteOrigin).href))?.ok(), 'the SVG editor page loads')
  const sitemap = await (await editorPage.request.get(new URL('sitemap-0.xml', siteOrigin).href)).text()
  check(sitemap.includes('/svg-editor/'), 'the SVG editor page is in the sitemap')
  await editorPage.getByRole('link', { name: 'Open the SVG editor' }).click()
  await editorPage.waitForURL(/\/app\/\?mode=edit/)
  check(await editorPage.getByRole('heading', { name: 'Drop an SVG to edit' }).isVisible(), 'it opens the app ready for an SVG')
  await trySample(editorPage)
  await editorPage.locator('[data-pick="Mode"]').waitFor()
  check((await editorPage.locator('[data-pick="Mode"]').getAttribute('data-value')) === 'edit', 'and the first file opens in Edit mode')
  // Having opened a file, the link is used up: a reload brings the work back rather than an empty editor.
  check(!editorPage.url().includes('mode=edit'), 'opening a file drops ?mode=edit from the URL')
  await traced(editorPage)
  await editorPage.waitForTimeout(1500) // the session saves just after the trace
  await editorPage.reload()
  await editorPage.locator('[data-pick="Mode"]').waitFor({ timeout: 15000 }).catch(() => {})
  check((await editorPage.getByRole('heading', { name: 'Drop an SVG to edit' }).count()) === 0 && (await editorPage.locator('[data-pick="Mode"]').count()) === 1, 'a reload afterwards restores the work')
  await editorPage.close()
  const footer = await landing.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  check(footer.includes('/svg-editor/'), 'the footer links to the SVG editor page')
  check(['/terms/', '/privacy/', 'https://ko-fi.com/mtblck'].every((h) => footer.includes(h)) && !footer.some((h) => /pricing|refunds/.test(h)), 'the footer links to terms, privacy and Ko-fi, and not to pricing or refunds')
  // The floating tip button shows over the page and tucks away while the footer (with its own Ko-fi link) is on screen.
  const floating = landing.locator('body > a.tipjar')
  await landing.evaluate(() => window.scrollTo(0, 0))
  const shownAtTop = await floating.isVisible()
  await landing.locator('footer.foot').scrollIntoViewIfNeeded()
  const tucked = await landing.waitForFunction(() => document.querySelector('body > a.tipjar')?.hasAttribute('data-tucked'), null, { timeout: 3000 }).then(() => true, () => false)
  check(shownAtTop && tucked && (await floating.getAttribute('href')) === 'https://ko-fi.com/mtblck', `the site's tip button shows, links to Ko-fi, and tucks away at the footer (shown ${shownAtTop}, tucked ${tucked})`)
  const guessed = await landing.request.get(new URL('docs/', siteOrigin).href)
  check(guessed.ok() && guessed.url().endsWith('/docs/overview/'), `/docs/ leads to the docs (${guessed.url()})`)
  const docs = await newPage({ width: 1440, height: 900 })
  const docsRes = await docs.goto(new URL('docs/package/getting-started/', siteOrigin).href)
  check(docsRes?.ok() && (await docs.locator('h1').first().innerText()) === 'Getting started', 'a docs page loads')
  // Search is Pagefind: WebAssembly plus a hashed inline script, both of which the CSP must allow.
  await docs.getByRole('button', { name: 'Search' }).click()
  await docs.locator('dialog[open] input').fill('palette')
  const found = await docs.locator('dialog[open] .pagefind-ui__result-link').first().waitFor({ timeout: 15_000 }).then(() => true, () => false)
  check(found, 'docs search finds results under the CSP')
  await shot(docs, '12-docs-search')
  await docs.keyboard.press('Escape')

  const docsDark = await newPage({ width: 1440, height: 900 }, 'dark')
  await docsDark.goto(new URL('docs/overview/', siteOrigin).href)
  check((await docsDark.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'docs follow a dark preference')
  const landingDark = await newPage({ width: 1440, height: 900 }, 'dark')
  await landingDark.goto(siteOrigin)
  const bg = await landingDark.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  check(bg === 'rgb(35, 68, 58)', `the landing page is the cutting mat in a dark theme too (${bg})`)

  for (const path of ['', 'cricut/', 'compare/', 'docs/package/getting-started/']) {
    const phone = await newPage({ width: 390, height: 844 })
    await phone.goto(new URL(path, siteOrigin).href)
    const over = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(over <= 0, `no horizontal scroll on a phone at /${path} (${over}px)`)
    if (!path) {
      await shot(phone, '13-landing-mobile')
      // The landing page on a phone: a sticky header whose links, app button and tip sit behind a menu button, and the app
      // button floating once the hero's has gone.
      check((await phone.locator('header.top > nav').isHidden()) && (await phone.locator('.tipjar:not(.menu-tip)').isHidden()), 'on a phone the header folds its links and the tip into its menu')
      await phone.locator('.menu-button').click()
      const menu = phone.locator('#site-menu')
      check((await menu.getByRole('link', { name: 'Open the app' }).isVisible()) && (await menu.locator('.menu-tip').isVisible()) && (await menu.getByRole('link', { name: 'Docs' }).isVisible()), 'and the menu opens with the links, the app button and the tip')
      await phone.keyboard.press('Escape')
      check(await menu.isHidden(), 'and Esc closes it')
      const float = phone.locator('.float-app')
      check(!(await float.evaluate((el) => el.hasAttribute('data-show'))), 'the floating app button waits while the hero’s is on screen')
      await phone.locator('#machines-title').scrollIntoViewIfNeeded()
      await phone.waitForTimeout(400)
      check(await float.evaluate((el) => el.hasAttribute('data-show')), 'and floats in once it has scrolled away')
      check((await phone.locator('header.top').boundingBox()).y === 0, 'the header stays at the top')
      await phone.locator('footer.foot').scrollIntoViewIfNeeded()
      await phone.waitForTimeout(400)
      check(!(await float.evaluate((el) => el.hasAttribute('data-show'))), 'and it steps aside for the footer')
    }
    if (path === 'compare/') {
      await phone.locator('.trio-tabs').getByRole('button', { name: 'VTracer' }).click()
      await phone.waitForTimeout(800)
      const vt = await phone.locator('#trio-vtracer').boundingBox()
      check(vt.x >= 0 && vt.x + vt.width <= 390, 'the VTracer button swipes its close-up into view')
    }
  }
}

await browser.close()

const unexpected = failures.filter((f) => f.startsWith('console') || f.startsWith('pageerror'))
for (const f of unexpected) console.log(`  FAIL  ${f}`)
console.log(failures.length ? `\n  ${failures.length} problem(s) in ${PART}.\n` : `\n  ${PART}: all checks passed.\n`)
// On GitHub Actions each problem is also an annotation, readable on the PR and from the API without the log.
if (process.env.GITHUB_ACTIONS) for (const f of failures) console.log(`::error title=verify::${f.replace(/\r?\n/g, ' ').slice(0, 900)}`)
process.exit(failures.length ? 1 : 0)
