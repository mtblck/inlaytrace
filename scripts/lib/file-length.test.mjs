import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// Also in `npm run lint`; here so CI's test run has it.
it('no source file is over its line limit', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../check-file-length.mjs', import.meta.url))], { encoding: 'utf8' })
  expect(run.stderr).toBe('')
  expect(run.status).toBe(0)
})
