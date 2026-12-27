#!/usr/bin/env node
/**
 * No source or style file over 800 lines (`npm run lint`): App.tsx once reached 3,335, and
 * the site's mat.css 1,577 before CSS was counted.
 *
 * The files that were longer when this began are listed with the most they may
 * have, a little over what they had (the CSS rows were added when CSS began to be counted). Split one and its line goes; don't add to the list or raise
 * a number to get past this. Tests aren't counted.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LIMIT = 800
const LONGER = {
  'apps/app/src/components/Canvas.tsx': 1350,
  'apps/app/src/components/CleanUp.tsx': 1100,
  'apps/app/src/components/Guide.tsx': 950,
  'apps/app/src/lib/svgImport.ts': 850,
  'apps/site/src/styles/landing.css': 850,
  'apps/site/src/styles/mat.css': 1600,
  'packages/inlay/src/deblur.ts': 1950,
  'packages/inlay/src/fit.ts': 1800,
  'packages/inlay/src/gradient.ts': 950,
  'packages/inlay/src/palette.ts': 950,
  'packages/inlay/src/ridges.ts': 850,
  'packages/inlay/src/skeleton.ts': 1000,
  'packages/inlay/src/specks.ts': 1300,
  'packages/inlay/src/strokes.ts': 950,
  'scripts/verify.mjs': 2950,
}

const root = fileURLToPath(new URL('..', import.meta.url))
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--deduplicate', 'apps', 'packages', 'server', 'scripts', 'api'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(ts|tsx|mjs|js|astro|css)$/.test(f) && !/\.test\.\w+$/.test(f))

const wrong = []
const seen = new Set()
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
  else if (file in LONGER && lines <= LIMIT) wrong.push(`${file} is down to ${lines} lines: take it off the list in scripts/check-file-length.mjs.`)
}
for (const file of Object.keys(LONGER)) if (!seen.has(file)) wrong.push(`${file} is gone: take it off the list in scripts/check-file-length.mjs.`)

if (wrong.length) {
  console.error(wrong.join('\n'))
  process.exit(1)
}
