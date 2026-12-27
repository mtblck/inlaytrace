/** What verify.mjs was asked for: the app's URL, the `--only` parts and SHOTS (scripts/verify.mjs has the details). */
import { mkdirSync } from 'node:fs'

const args = process.argv.slice(2)
export const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
export const url = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? 'http://localhost:4173/app/'
export const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
