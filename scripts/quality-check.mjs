#!/usr/bin/env node
/**
 * Whether a change makes traces worse: scores two checkouts of this repository with the same scripts and
 * compares them. CI runs it on every pull request that touches the tracer (.github/workflows/quality.yml),
 * since a face can lose its eyes with every test still passing.
 *
 *   node scripts/quality-check.mjs <base repo> <head repo> [--summary file.md] [--accept]
 *
 * It runs `score:heldout` and the parts of `score:detail` that need no network (the feature card and the face
 * sheets), about a minute a side, and exits 1 when a score falls past its limit (lib/quality.mjs). `--accept`
 * reports the same and exits 0 (the `quality-ok` label, for a drop worth its result).
 *
 * Both sides must have the same `scripts/`, or a change to how things are measured would read as a change in the
 * tracer: the workflow copies head's over base's.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { report } from './lib/quality.mjs'

const { positionals, values } = parseArgs({ allowPositionals: true, options: { summary: { type: 'string' }, accept: { type: 'boolean', default: false } } })
if (positionals.length !== 2) {
  console.error('Usage: node scripts/quality-check.mjs <base repo> <head repo> [--summary file.md] [--accept]')
  process.exit(2)
}

const dir = mkdtempSync(join(tmpdir(), 'quality-'))
async function run(repo, script, args, file) {
  const child = spawn(process.execPath, [join('scripts', script), ...args, '--json', file], { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'] })
  const code = await new Promise((done, fail) => child.on('close', done).on('error', fail))
  if (code !== 0) throw new Error(`${script} ${args.join(' ')} stopped with code ${code} in ${repo}.`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

async function scores(repo, side) {
  const file = (name) => join(dir, `${side}-${name}.json`)
  // The held-out images take the machine's cores by themselves; the two parts of the other are a process each.
  const heldout = await run(repo, 'score-heldout.mjs', ['--jobs', '4'], file('heldout'))
  const [card, faces] = await Promise.all(['card', 'faces'].map((part) => run(repo, 'score-detail.mjs', ['--part', part], file(part))))
  return { heldout, card, faces }
}

try {
  const [base, head] = positionals.map((p) => resolve(p))
  const { text, worse } = report(await scores(base, 'base'), await scores(head, 'head'), values.accept)
  console.log(text)
  if (values.summary) appendFileSync(values.summary, `${text}\n`)
  process.exitCode = worse.length && !values.accept ? 1 : 0
} finally {
  rmSync(dir, { recursive: true, force: true })
}
