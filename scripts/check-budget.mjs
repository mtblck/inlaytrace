/**
 * The app's first download stays small (REVIEW.md, Budget): what /app/index.html loads before anything
 * else (its module script and the modules it preloads) must stay under BUDGET gzipped. The build runs
 * this last, so a PR that grows it past the line fails CI instead of creeping up unnoticed.
 *
 *   node scripts/check-budget.mjs [dist]
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

/**
 * 210 KB, as KiB. The main script was 196 KB at the Dec 27 2026 audit; the limit went from 200 to 210 KB on
 * Jan 1 2027, when the phone set strip and the articles' app links landed together at 200.0. 200 KB stays the goal.
 */
const BUDGET = 210 * 1024
const dist = process.argv[2] ?? 'dist'
const html = readFileSync(join(dist, 'app/index.html'), 'utf8')
const files = [
  ...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g),
  ...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g),
].map((m) => m[1])
if (!files.length) {
  console.error('check-budget: no module script found in app/index.html')
  process.exit(1)
}
let total = 0
for (const src of files) total += gzipSync(readFileSync(join(dist, src.replace(/^\//, ''))), { level: 9 }).length
const kb = (n) => (n / 1024).toFixed(1)
if (total > BUDGET) {
  console.error(`check-budget: the app's first scripts are ${kb(total)} KB gzipped, over the ${kb(BUDGET)} KB budget. Load what isn't needed at once through onDemand() (components/onDemand.tsx) or a dynamic import.`)
  process.exit(1)
}
console.log(`check-budget: the app's first scripts are ${kb(total)} KB of ${kb(BUDGET)} KB gzipped (${files.length} files)`)
