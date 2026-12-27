/**
 * dist/third-party-licenses.txt for the site: every package the pages' scripts bundle, as the
 * browser build saw them, plus Pagefind, whose search scripts and WebAssembly are written after
 * the build, and peepless, copied in. Each with its license text. The app writes its own (apps/app/vite.config.ts).
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Written by Pagefind after the bundle, or copied in as /peepless.js (scripts/sync-peepless.mjs), so Vite never sees them. */
const AFTER = ['pagefind', '@pagefind/default-ui', 'peepless']

/** The folder of package `name` as Node would find it from `from`. */
function packageDir(name, from) {
  for (let dir = from; ; dir = join(dir, '..')) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (join(dir, '..') === dir) return null
  }
}

/** @returns {import('astro').AstroIntegration} */
export function licenses() {
  const dirs = new Set()
  const here = fileURLToPath(new URL('.', import.meta.url))
  return {
    name: 'inlay-site-licenses',
    hooks: {
      'astro:config:setup': ({ updateConfig }) =>
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'inlay-site-licenses',
                apply: 'build',
                generateBundle(_, bundle) {
                  // The browser's scripts only: the prerender build's packages never leave the server.
                  if (this.environment?.name !== 'client') return
                  for (const c of Object.values(bundle)) {
                    if (c.type !== 'chunk') continue
                    for (const id of c.moduleIds) {
                      const m = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/\\/g, '/'))
                      if (m) dirs.add(m[1])
                    }
                  }
                },
              },
            ],
          },
        }),
      'astro:build:done': ({ dir }) => {
        for (const name of AFTER) {
          const d = packageDir(name, here) ?? packageDir(name, packageDir('@astrojs/starlight', here) ?? here)
          if (d) dirs.add(d)
        }
        const seen = new Set()
        let md = '# Third-party software on inlaytrace.com\n\nThe site (the landing pages and the docs) ships code from these packages. The app at /app/ lists its own in /app/third-party-licenses.txt, and the font licenses are in /app/fonts-license.txt.'
        for (const d of [...dirs].sort()) {
          const pkg = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8'))
          if (seen.has(pkg.name) || pkg.name === 'inlaytrace') continue
          seen.add(pkg.name)
          const text = readdirSync(d).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f) && statSync(join(d, f)).isFile())
          const notice = text ? readFileSync(join(d, text), 'utf8').trim() : `No license file in the package; it is published as ${pkg.license}.`
          md += `\n\n## ${pkg.name} - ${pkg.version} (${pkg.license ?? 'see below'})\n\n${notice}`
        }
        writeFileSync(join(fileURLToPath(dir), 'third-party-licenses.txt'), md + '\n')
      },
    },
  }
}
