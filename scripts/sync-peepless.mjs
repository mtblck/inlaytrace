#!/usr/bin/env node
/**
 * Copy peepless's drop-in script into the site's public/ folder, so the site
 * loads it from its own origin (script-src 'self') without a bundler step.
 * The copy is gitignored; the npm dependency is the source (ADR 0008).
 */
import { copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const from = createRequire(import.meta.url).resolve('peepless/peepless.js')
const to = fileURLToPath(new URL('../apps/site/public/peepless.js', import.meta.url))
copyFileSync(from, to)
console.log(`peepless.js → ${to}`)
