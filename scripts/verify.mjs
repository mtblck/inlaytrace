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
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { only, url } from './verify/args.mjs'

// ---- Side by side ---------------------------------------------------------
// The checks come in parts that share nothing (each opens its own pages), and each part runs in a copy of this
// script with its own browser, several at once (one per core less one): a few minutes in all. Each copy's
// output is printed whole, in this order. `--only editor,site` runs some of them; VERIFY_PART=<part> runs one
// in this process.
// `site` is the landing page and docs, plus three short app checks to even out the parts.
const PARTS = ['desktop', 'editor', 'guide', 'phone', 'site']
const unknown = (only ?? []).filter((p) => !PARTS.includes(p))
if (unknown.length) throw new Error(`--only: no part ${unknown.join(', ')}. The parts: ${PARTS.join(', ')}.`)
const PART = process.env.VERIFY_PART
if (!PART) {
  console.log(`\n  verify ${url}\n`)
  const started = Date.now()
  // Each part's browser traces at full speed, so five at once on a 4-core CI runner starved every page and checks timed
  // out at random (Dec 31: the same on 10684e8 with two cores). At most one part per core less one runs at a time.
  const queue = [...(only ?? PARTS)]
  const lanes = Math.max(1, Math.min(queue.length, availableParallelism() - 1))
  const results = []
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let part; (part = queue.shift()); ) {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), url], { env: { ...process.env, VERIFY_PART: part }, stdio: ['ignore', 'pipe', 'pipe'] })
        let out = ''
        child.stdout.on('data', (d) => (out += d))
        child.stderr.on('data', (d) => (out += d))
        const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c ?? 1)).on('error', () => resolve(1)))
        results.push({ part, out, code })
      }
    }),
  )
  results.sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part))
  for (const { part, out } of results) console.log(`  ---- ${part}\n${out.trimEnd()}\n`)
  const failed = results.filter((r) => r.code !== 0).map((r) => r.part)
  console.log(failed.length ? `\n  Failed: ${failed.join(', ')}.\n` : `\n  All checks passed (${Math.round((Date.now() - started) / 1000)} s).\n`)
  process.exit(failed.length ? 1 : 0)
}

// This copy runs one part: its files, in order, share one browser (verify/kit.mjs).
const FILES = { desktop: ['desktop'], editor: ['editor', 'editor-2', 'editor-3', 'editor-4', 'editor-5', 'editor-6', 'editor-7'], guide: ['guide'], phone: ['phone'], site: ['site'] }
const { browser, failures } = await import('./verify/kit.mjs')
for (const file of FILES[PART]) await import(`./verify/${file}.mjs`)

await browser.close()

const unexpected = failures.filter((f) => f.startsWith('console') || f.startsWith('pageerror'))
for (const f of unexpected) console.log(`  FAIL  ${f}`)
console.log(failures.length ? `\n  ${failures.length} problem(s) in ${PART}.\n` : `\n  ${PART}: all checks passed.\n`)
// On GitHub Actions each problem is also an annotation, readable on the PR and from the API without the log.
if (process.env.GITHUB_ACTIONS) for (const f of failures) console.log(`::error title=verify::${f.replace(/\r?\n/g, ' ').slice(0, 900)}`)
process.exit(failures.length ? 1 : 0)
