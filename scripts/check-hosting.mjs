/**
 * Guards the hosting config the site and the app depend on. Runs twice in the
 * build: before (the config) and after, with --dist (the built pages).
 *
 * Failure modes that are invisible until production:
 *  - The app's CSP losing the worker allowance: tracing runs in a Web Worker,
 *    and without it the page loads, the drop zone works, and nothing traces.
 *  - WebAssembly reaching further than it needs to. Only the AI worker
 *    (assets/prep-*.js, background removal and upscaling) compiles any, so
 *    only its own response carries 'wasm-unsafe-eval'; the page's CSP, which
 *    governs everything else the app runs, doesn't allow it.
 *  - The site's CSP not allowing an inline script the docs framework (Starlight)
 *    writes: theme, search and sidebar quietly stop working. It's
 *    script-src 'self' plus each script's sha256; --dist hashes every inline
 *    script in the built pages and fails on any that isn't listed, so a
 *    Starlight update that changes one fails the build instead of the docs.
 *  - Paid pages coming back by accident: Inlay is free, so no CSP allows
 *    Paddle, and the old account, buy, pricing and refund addresses redirect
 *    to the app or the landing page.
 *  - The CSPs overlapping: Vercel applies every matching header block, so
 *    the site's must exclude the app's path.
 *  - The API (dormant HD and accounts; the app no longer calls it) not reaching its function: /api/* must
 *    rewrite to api/server.ts before the app's fallback, and the daily cron that
 *    keeps the free Supabase project awake must point at it.
 *  - The app reaching another origin: it talks only to its own site (counts),
 *    so its CSP keeps connect-src 'self' and no third-party script loads in it.
 *  - cleanUrls / trailingSlash / routes. In mb-portfolio, those keys made
 *    Vercel silently stop applying the rewrite while headers still worked.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
const APP = '/app'
/** The app's address before inlaytrace.com; links to it are out there, so it must keep redirecting. */
const OLD = '/tools/img-to-svg'
const SITE_SOURCE = `/((?!${APP.slice(1)}/).*)`
/** The app's CSP covers everything under it except the AI worker, which gets its own. */
const APP_SOURCE = `${APP}/((?!assets/prep-).*)`
const PREP_SOURCE = `${APP}/assets/prep-(.*)`
const problems = []

if (config.outputDirectory !== 'dist') problems.push('outputDirectory must be "dist" (the site and the app both build into it).')
/** Everything under the app but its built files: a missing script 404s instead of getting the page, cached for a year. */
const FALLBACK_SOURCE = `${APP}/((?!assets/).*)`
if (!(config.rewrites ?? []).some((r) => r.source === FALLBACK_SOURCE && r.destination === `${APP}/index.html`))
  problems.push(`Missing the app's SPA fallback ${FALLBACK_SOURCE} → ${APP}/index.html.`)
for (const key of ['cleanUrls', 'trailingSlash', 'routes']) if (key in config) problems.push(`"${key}" is set; it has been seen to stop rewrites applying.`)
if ((config.redirects ?? []).some((r) => r.source === '/')) problems.push('"/" redirects somewhere; it is the landing page.')
const redirectTo = (source) => (config.redirects ?? []).find((r) => r.source === source && r.permanent)?.destination
if (redirectTo(`${OLD}/(.*)`) !== `https://inlaytrace.com${APP}/$1` || redirectTo(OLD) !== `https://inlaytrace.com${APP}/`)
  problems.push(`The old app address must redirect permanently to the new one, with an absolute URL (the portfolio proxies it): ${OLD}(/…) → https://inlaytrace.com${APP}/(…).`)

// The API: one function behind /api/*, rewritten before the app's fallback, and a daily keep-alive.
const rewrites = config.rewrites ?? []
const apiAt = rewrites.findIndex((r) => r.source === '/api/(.*)' && r.destination === '/api/server?__route=$1')
if (apiAt < 0) problems.push('Missing the API rewrite /api/(.*) → /api/server?__route=$1.')
else if (apiAt > rewrites.findIndex((r) => r.source === FALLBACK_SOURCE)) problems.push("The API rewrite must come before the app's fallback.")
if (!config.functions?.['api/server.ts']) problems.push('vercel.json functions must configure api/server.ts (the API).')
// HD jobs run in their own function, with time and memory for full-size images.
const hdAt = rewrites.findIndex((r) => r.source === '/api/hd/(.*)' && r.destination === '/api/hd?__route=hd/$1')
if (hdAt < 0 || hdAt > apiAt) problems.push('Missing the HD rewrite /api/hd/(.*) → /api/hd?__route=hd/$1, before the general /api/(.*) one.')
if (!(config.functions?.['api/hd.ts']?.maxDuration >= 120)) problems.push('vercel.json functions must give api/hd.ts (HD jobs) a maxDuration of at least 120 s.')
// ONNX Runtime for Node ships binaries for every platform (about 290 MB); Vercel's limit is 250 MB per function.
if (!/darwin/.test(config.functions?.['api/hd.ts']?.excludeFiles ?? '') || !/win32/.test(config.functions?.['api/hd.ts']?.excludeFiles ?? ''))
  problems.push("api/hd.ts must exclude onnxruntime-node's macOS and Windows binaries (excludeFiles), or it passes Vercel's 250 MB function limit.")
if (!/onnxruntime-node/.test(config.functions?.['api/server.ts']?.excludeFiles ?? '')) problems.push('api/server.ts must exclude onnxruntime-node (excludeFiles): only HD jobs (api/hd.ts) run models.')
if (!(config.crons ?? []).some((c) => c.path === '/api/keepalive')) problems.push('Missing the daily cron to /api/keepalive; without it the free Supabase project pauses after a week.')

const cspOf = (source) => (config.headers ?? []).find((b) => b.source === source)?.headers.find((h) => h.key === 'Content-Security-Policy')?.value
const directive = (csp, name) => (csp ?? '').split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? ''
const blocksWithCsp = (config.headers ?? []).filter((b) => b.headers.some((h) => h.key === 'Content-Security-Policy')).map((b) => b.source)
if (blocksWithCsp.sort().join() !== [SITE_SOURCE, APP_SOURCE, PREP_SOURCE].sort().join())
  problems.push(`CSP must be set by exactly three blocks, "${SITE_SOURCE}" (site), "${APP_SOURCE}" (app) and "${PREP_SOURCE}" (the AI worker), so they never stack. Found: ${blocksWithCsp.join(', ')}`)

const appCsp = cspOf(APP_SOURCE)
// Tracing is plain JavaScript; only the AI worker compiles WebAssembly, under its own CSP.
if (directive(appCsp, 'script-src').includes("'wasm-unsafe-eval'")) problems.push("The app's CSP allows 'wasm-unsafe-eval'; only the AI worker (its own block) should.")
if (!/worker-src[^;]*'self'/.test(appCsp ?? '')) problems.push("The app's CSP worker-src must allow 'self' for the tracing worker.")
// The app only talks to itself.
if (directive(appCsp, 'connect-src') !== "connect-src 'self'") problems.push("The app's CSP connect-src must stay 'self': it talks only to its own site.")
// Inlay is free: nothing may load Paddle's checkout, and the paid pages' old addresses lead somewhere real.
for (const b of config.headers ?? []) for (const h of b.headers) if (/paddle\.com/i.test(h.value)) problems.push(`${b.source}'s ${h.key} mentions paddle.com; Inlay sells nothing, so no page loads Paddle.`)
const movedTo = (source) => (config.redirects ?? []).find((r) => r.source === source)?.destination
for (const s of [`${APP}/(account|buy)`, `${APP}/(account|buy)/(.*)`]) if (movedTo(s) !== `${APP}/`) problems.push(`${s} must redirect to ${APP}/ (the account and buy pages are gone).`)
for (const s of ['/(pricing|refunds)', '/(pricing|refunds)/']) if (movedTo(s) !== '/') problems.push(`${s} must redirect to / (the pricing and refund pages are gone).`)
const prepCsp = cspOf(PREP_SOURCE)
// The worker's CSP is the app's plus WebAssembly, nothing else.
if (prepCsp !== appCsp?.replace("script-src 'self';", "script-src 'self' 'wasm-unsafe-eval';"))
  problems.push(`The AI worker's CSP (${PREP_SOURCE}) must be the app's with 'wasm-unsafe-eval' added to script-src, and nothing else.`)
const siteCsp = cspOf(SITE_SOURCE)
const siteScripts = directive(siteCsp, 'script-src')
if (siteScripts.includes("'unsafe-inline'")) problems.push("The site's CSP allows 'unsafe-inline' scripts; list each inline script's hash instead.")
if (!siteScripts.includes("'wasm-unsafe-eval'")) problems.push("The site's CSP script-src lacks 'wasm-unsafe-eval'; docs search (Pagefind) is WebAssembly.")

if (process.argv.includes('--dist')) {
  const dist = new URL('../dist/', import.meta.url).pathname
  if (!existsSync(join(dist, 'index.html'))) problems.push('dist/index.html is missing: the landing page did not build.')
  if (!existsSync(join(dist, APP.slice(1), 'index.html'))) problems.push(`dist${APP}/index.html is missing: the app did not build.`)
  // The AI worker's CSP is matched by file name: if the chunk is renamed, it would load under the app's and fail.
  const assets = existsSync(join(dist, APP.slice(1), 'assets')) ? readdirSync(join(dist, APP.slice(1), 'assets')) : []
  if (!assets.some((f) => /^prep-.*\.js$/.test(f))) problems.push(`No dist${APP}/assets/prep-*.js: the AI worker chunk was renamed, so ${PREP_SOURCE}'s CSP no longer reaches it.`)
  // The service worker caches the app shell; it must exist and leave the AI models to first use.
  const sw = join(dist, APP.slice(1), 'sw.js')
  if (!existsSync(sw)) problems.push(`dist${APP}/sw.js is missing: the app won't work offline.`)
  else if (/\.(onnx|wasm)"/.test(readFileSync(sw, 'utf8'))) problems.push(`dist${APP}/sw.js precaches AI models or WebAssembly; those are cached on first use.`)
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith('.html') ? [join(d, f)] : []))
  const missing = new Map()
  for (const f of walk(dist)) {
    const inApp = f.includes(`${APP}/`)
    for (const m of readFileSync(f, 'utf8').matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/type="application\/(ld\+)?json"/.test(m[1])) continue
      const hash = `'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`
      if (inApp) problems.push(`${f.slice(dist.length)} has an inline script; the app's CSP allows none.`)
      else if (!siteScripts.includes(hash)) missing.set(hash, f.slice(dist.length))
    }
  }
  for (const [hash, f] of missing) problems.push(`Inline script in ${f} isn't allowed by the site's CSP. Add ${hash} to script-src in vercel.json (after checking what it is).`)
}

if (problems.length) {
  console.error('\n  vercel.json\n')
  for (const p of problems) console.error(`    ${p}\n`)
  process.exit(1)
}
console.log(`  Hosting config OK${process.argv.includes('--dist') ? ', and every inline script in the built site is allowed by hash' : ''}.`)
