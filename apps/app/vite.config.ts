import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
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
 * so any change to the app makes a new cache and the old one is cleared.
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
      for (const f of ['third-party-licenses.md', 'fonts-license.txt']) if (files.includes(f)) files.splice(files.indexOf(f), 1)
      const onUse = (f: string) => /\.(onnx|wasm)$/.test(f) || f.startsWith('models/') || (f.startsWith('samples/') && !f.endsWith('-thumb.webp'))
      const shell = files.filter((f) => f !== 'sw.js' && !onUse(f)).sort()
      const hash = createHash('sha256')
      for (const f of shell) hash.update(f).update(readFileSync(join(outDir, f)))
      const models = createHash('sha256')
      for (const f of files.filter(onUse).sort()) models.update(f).update(readFileSync(join(outDir, f)))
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

/**
 * build.license lists the main build's packages only; the workers (tracer, ONNX Runtime,
 * Tesseract) are built apart. This notes the packages each worker bundles and adds the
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
    closeBundle() {
      const file = join(outDir, 'third-party-licenses.md')
      let md = readFileSync(file, 'utf8').trimEnd()
      for (const dir of [...dirs].sort()) {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        if (md.includes(`## ${pkg.name} - `)) continue
        const text = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f))
        md += `\n\n## ${pkg.name} - ${pkg.version} (${pkg.license ?? 'see below'})\n\n${text ? readFileSync(join(dir, text), 'utf8').trim() : `No license file in the package; it is published as ${pkg.license}.`}`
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
    license: { fileName: 'third-party-licenses.md' },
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
