import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative } from 'node:path'
import type { Plugin } from 'vite'
import { fileURLToPath } from 'node:url'

// `vite preview` serves the production headers from vercel.json, so a CSP that
// would block the WebAssembly tracer fails locally instead of only on Vercel.
const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
// The headers every path gets, then the app's own CSP (the site has another).
type HeaderBlock = { source: string; headers: { key: string; value: string }[] }
const productionHeaders: Record<string, string> = Object.fromEntries(
  (vercel.headers as HeaderBlock[])
    .filter((b) => b.source === '/(.*)' || b.source === '/app/((?!assets/prep-).*)')
    .flatMap((b) => b.headers.map((h) => [h.key, h.value])),
)

/**
 * The app lives at inlaytrace.com/app/, beside the landing page and docs
 * (apps/site, at the root). Its old address, mattblack.space/tools/img-to-svg/,
 * redirects here (vercel.json, and the portfolio's own redirect).
 */
export const BASE = '/app/'
const here = fileURLToPath(new URL('.', import.meta.url))

/**
 * Writes sw.js (from sw.template.js) after the build, listing every built
 * file as the app shell except the AI models and runtime and the full-size
 * sample images, which the worker caches on first use instead. The version is a hash of the list's contents,
 * so any change to the app makes a new cache; the three before it are kept.
 */
function serviceWorker(): Plugin {
  let outDir = ''
  return {
    name: 'inlay-service-worker',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    closeBundle() {
      const files: string[] = []
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f)
          if (statSync(p).isDirectory()) walk(p)
          else files.push(relative(outDir, p).split('\\').join('/'))
        }
      }
      walk(outDir)
      // The license notices are read, not run: left out of both caches (the worker-licenses plugin may still be writing one).
      for (const f of ['third-party-licenses.txt', 'fonts-license.txt']) if (files.includes(f)) files.splice(files.indexOf(f), 1)
      // The AI worker (prep-*) too: it does nothing without the models, which are cached on use.
      const onUse = (f: string) => /\.(onnx|wasm)$/.test(f) || /^assets\/prep-[\w-]+\.js$/.test(f) || f.startsWith('models/') || (f.startsWith('samples/') && !f.endsWith('-thumb.webp'))
      const shell = files.filter((f) => f !== 'sw.js' && !onUse(f)).sort()
      const hash = createHash('sha256')
      for (const f of shell) hash.update(f).update(readFileSync(join(outDir, f)))
      // The on-use cache is named for the models, not for prep-*.js: its name changes with every build,
      // and a new cache name would throw away 24 MB of models already downloaded.
      const models = createHash('sha256')
      for (const f of files.filter((f) => onUse(f) && !f.startsWith('assets/')).sort()) models.update(f).update(readFileSync(join(outDir, f)))
      const urls = [BASE, ...shell.filter((f) => f !== 'index.html').map((f) => BASE + f)]
      const sw = readFileSync(join(here, 'sw.template.js'), 'utf8')
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace('__SHELL__', JSON.stringify(urls))
        .replace("'__BASE__'", JSON.stringify(BASE))
        .replace("'__ON_USE_VERSION__'", JSON.stringify(models.digest('hex').slice(0, 12)))
      writeFileSync(join(outDir, 'sw.js'), sw)
    },
  }
}

/** Packages whose browser build already has their own dependencies compiled in, so Vite never sees those. */
const PREBUILT = ['svgo']
/** Packages whose WebAssembly compiles in other libraries, and the file in licenses/ with those libraries' notices. */
const INSIDE: Record<string, string> = { 'onnxruntime-web': 'onnxruntime-web.txt', 'tesseract.js-core': 'tesseract.js-core.txt' }
/** Copyright lines for packages that publish no license file (MIT and ISC ask for the notice itself). */
const COPYRIGHT: Record<string, string> = { 'onnxruntime-web': 'Copyright (c) Microsoft Corporation.', boolbase: 'Copyright (c) Felix Boehm' }
const ISC = `Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

/** The folder of package `name` as Node would find it from `from`: the nearest node_modules up the tree. */
function packageDir(name: string, from: string): string | null {
  for (let dir = from; ; dir = join(dir, '..')) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (join(dir, '..') === dir) return null
  }
}

/** `dir`'s runtime dependencies, and theirs, as package folders. */
function dependencyDirs(dir: string, into: Set<string>) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  for (const name of Object.keys(pkg.dependencies ?? {})) {
    const d = packageDir(name, dir)
    if (d && !into.has(d)) {
      into.add(d)
      dependencyDirs(d, into)
    }
  }
}

/**
 * build.license lists the main build's packages only; the workers (tracer, ONNX Runtime,
 * Tesseract) are built apart, and a prebuilt bundle (svgo's) hides what it contains. This
 * notes the packages each worker bundles, and those inside PREBUILT ones, and adds the
 * ones missing to the same file, with their license text.
 */
function workerLicenses(): { worker: () => Plugin; main: Plugin } {
  const dirs = new Set<string>()
  let outDir = ''
  const worker = (): Plugin => ({
    name: 'inlay-worker-licenses',
    generateBundle(_, bundle) {
      for (const c of Object.values(bundle)) {
        if (c.type !== 'chunk') continue
        for (const id of c.moduleIds) {
          const m = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/\\/g, '/'))
          if (m) dirs.add(m[1])
        }
      }
    },
  })
  const main: Plugin = {
    name: 'inlay-worker-licenses-write',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    // The main build starts before its workers do: a fresh list for each build (--watch).
    buildStart() {
      dirs.clear()
    },
    closeBundle() {
      const file = join(outDir, 'third-party-licenses.txt')
      let md = readFileSync(file, 'utf8').trimEnd()
      for (const name of PREBUILT) {
        // In the main build (already in the file) or in a worker's (only in dirs so far).
        const dir = packageDir(name, here)
        if (dir && (md.includes(`## ${name} - `) || dirs.has(dir))) dependencyDirs(dir, dirs)
      }
      for (const dir of [...dirs].sort()) {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        if (md.includes(`## ${pkg.name} - `)) continue
        const text = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f))
        const notice = text
          ? readFileSync(join(dir, text), 'utf8').trim()
          : COPYRIGHT[pkg.name] && (pkg.license === 'MIT' || pkg.license === 'ISC')
            ? `${COPYRIGHT[pkg.name]}\n\n${pkg.license === 'MIT' ? MIT : ISC}`
            : `No license file in the package; it is published as ${pkg.license}.`
        md += `\n\n## ${pkg.name} - ${pkg.version} (${pkg.license ?? 'see below'})\n\n${notice}`
      }
      // What's compiled into a package's WebAssembly has notices of its own, which no package.json lists (licenses/).
      for (const [name, file] of Object.entries(INSIDE)) {
        if (md.includes(`## ${name} - `)) md += `\n\n## Inside ${name}'s WebAssembly\n\n${readFileSync(join(here, 'licenses', file), 'utf8').trim()}`
      }
      writeFileSync(file, md + '\n')
    },
  }
  return { worker, main }
}
const licenses = workerLicenses()

/**
 * /api/* (accounts, credits, HD) in `vite dev`, as the Vercel Functions serve it.
 * Loaded through Vite on the first request, not imported here: the server
 * reaches the tracer by package name, which this config file's own loader
 * would resolve to the package's dist/ (unbuilt in a fresh checkout).
 */
function api(): Plugin {
  return {
    name: 'inlay-api',
    configureServer(server) {
      const node = fileURLToPath(new URL('../../server/node.ts', import.meta.url))
      server.middlewares.use((req, res, next) => {
        if (!(req.url ?? '').startsWith('/api/')) return next()
        void server
          .ssrLoadModule(node)
          .then((m) => m.serveApi(req, res))
          .then((done) => done || next(), next)
      })
    },
  }
}

export default defineConfig({
  // Run from the repo root (npm scripts, vitest projects), so root is set explicitly.
  root: here,
  base: BASE,
  plugins: [react(), tailwindcss(), licenses.main, serviceWorker(), api()],
  // In this repo the app uses the tracer's TypeScript source, so there's no
  // package build in the dev loop; npm users get the built dist/.
  resolve: { alias: [{ find: /^inlaytrace\/experimental$/, replacement: `${here}../../packages/inlay/src/experimental.ts` }, { find: /^inlaytrace$/, replacement: `${here}../../packages/inlay/src/index.ts` }] },
  build: {
    // The repo root's dist/, which Vercel serves.
    outDir: `${here}../../dist${BASE}`,
    emptyOutDir: true,
    target: 'es2022',
    // Everything needed before an image is open is in the main script, under this; the rest loads
    // on demand (components/onDemand.tsx). SVGO, the largest of those, is only fetched to export or optimize.
    chunkSizeWarningLimit: 600,
    // The bundled packages' license notices (MIT, BSD and the like ask for them), served beside the app; its fonts' are in public/fonts-license.txt.
    license: { fileName: 'third-party-licenses.txt' },
    rolldownOptions: { input: { main: `${here}index.html` } },
  },
  preview: { headers: productionHeaders },
  worker: { format: 'es', plugins: () => [licenses.worker()] },
  test: {
    environment: 'jsdom',
    // Some trace or match a whole picture: 3.4 s on a usual CI runner, over the default 5 on a slow one.
    testTimeout: 30_000,
    // Inline peepless so vi.resetModules() gives each test a fresh one: it starts only once per load.
    server: { deps: { inline: ['peepless'] } },
  },
})
