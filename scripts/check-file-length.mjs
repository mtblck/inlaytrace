#!/usr/bin/env node
/**
 * No source or style file over 400 lines (`npm run lint`): App.tsx once reached 3,335, and
 * the site's mat.css 1,577 before CSS was counted.
 *
 * The files that were longer when the limit came down from 800 (Dec 2026) are listed at the
 * exact size they had, and the list only ever goes down: a listed file may not grow, and one
 * that shrinks must have its number lowered to match (`node scripts/check-file-length.mjs --write`
 * does that, and never raises one). Split a file under 400 and its line goes. Don't add to the
 * list or raise a number to get past this. Tests aren't counted, nor is scripts/verify/, the
 * browser end-to-end checks.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LIMIT = 400
const LONGER = {
  'apps/app/src/components/CleanPanel.tsx': 432,
  'apps/app/src/components/CleanUp.tsx': 699,
  'apps/app/src/components/Dock.tsx': 416,
  'apps/app/src/components/EditPanel.tsx': 744,
  'apps/app/src/components/Guide.tsx': 748,
  'apps/app/src/components/Shapes.tsx': 607,
  'apps/app/src/engine/text/match.ts': 763,
  'apps/app/src/index.css': 507,
  'apps/app/src/lib/cleanupPixels.ts': 718,
  'apps/app/src/lib/doc.ts': 663,
  'apps/app/src/lib/nodeops.ts': 416,
  'apps/app/src/lib/shared.ts': 409,
  'apps/app/src/lib/svgImport.ts': 543,
  'apps/app/src/lib/vectorExport.ts': 476,
  'apps/site/src/styles/landing.css': 719,
  'apps/site/src/styles/mat-details.css': 418,
  'apps/site/src/styles/mat-privacy.css': 438,
  'apps/site/src/styles/mat.css': 725,
  'packages/inlay/bin/jpeg.mjs': 480,
  'packages/inlay/src/assembly.ts': 506,
  'packages/inlay/src/deblur.ts': 1907,
  'packages/inlay/src/drawn.ts': 487,
  'packages/inlay/src/fit.ts': 557,
  'packages/inlay/src/fitCurves.ts': 637,
  'packages/inlay/src/fitting.ts': 560,
  'packages/inlay/src/gradient.ts': 918,
  'packages/inlay/src/labels.ts': 447,
  'packages/inlay/src/palette.ts': 764,
  'packages/inlay/src/passes.ts': 519,
  'packages/inlay/src/presets.ts': 552,
  'packages/inlay/src/ridges.ts': 804,
  'packages/inlay/src/settle.ts': 781,
  'packages/inlay/src/shapes.ts': 523,
  'packages/inlay/src/skeleton.ts': 989,
  'packages/inlay/src/smooth.ts': 440,
  'packages/inlay/src/specks.ts': 1281,
  'packages/inlay/src/sticker.ts': 529,
  'packages/inlay/src/strokes.ts': 937,
  'packages/inlay/src/tapers.ts': 547,
  'packages/inlay/src/uncross.ts': 414,
  'scripts/score-detail.mjs': 458,
  'scripts/score.mjs': 604,
  'server/api.ts': 410,
}

const root = fileURLToPath(new URL('..', import.meta.url))
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--deduplicate', 'apps', 'packages', 'server', 'scripts', 'api'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(ts|tsx|mjs|js|astro|css)$/.test(f) && !/\.test\.\w+$/.test(f) && !f.startsWith('scripts/verify/'))

const write = process.argv.includes('--write')
const wrong = []
const seen = new Set()
/** The list's new numbers with --write: only ever lower. */
const lowered = { ...LONGER }
for (const file of files) {
  let text
  try {
    text = readFileSync(`${root}/${file}`, 'utf8')
  } catch {
    continue // deleted, not committed yet
  }
  seen.add(file)
  const lines = text.split('\n').length - 1
  const most = LONGER[file] ?? LIMIT
  if (lines > most) wrong.push(`${file} has ${lines} lines, over its limit of ${most}. Split it by what it does.`)
  else if (file in LONGER && lines <= LIMIT) {
    delete lowered[file]
    if (!write) wrong.push(`${file} is down to ${lines} lines: take it off the list in scripts/check-file-length.mjs (--write does).`)
  } else if (file in LONGER && lines < most) {
    lowered[file] = lines
    if (!write) wrong.push(`${file} is down to ${lines} lines: lower its number in scripts/check-file-length.mjs to ${lines} (--write does).`)
  }
}
for (const file of Object.keys(LONGER))
  if (!seen.has(file)) {
    delete lowered[file]
    if (!write) wrong.push(`${file} is gone: take it off the list in scripts/check-file-length.mjs (--write does).`)
  }

if (write) {
  const self = fileURLToPath(import.meta.url)
  const list = `const LONGER = {\n${Object.entries(lowered).map(([f, n]) => `  '${f}': ${n},`).join('\n')}\n}\n`
  writeFileSync(self, readFileSync(self, 'utf8').replace(/const LONGER = \{\n[^}]*\}\n/, list))
}

if (wrong.length) {
  console.error(wrong.join('\n'))
  process.exit(1)
}
