import { defineConfig } from 'vitest/config'

// The app (jsdom, its own Vite config), the Inlay package, the scoring scripts' helpers and the API server (plain
// Node) run as separate projects from the repo root: `npm test`.
// The package's tests trace whole images: give each a minute here, and four on CI, whose runners (under coverage)
// have run the suite at up to twice local time. A test that sets its own limit is one too slow for every CI run.
const traceTimeout = process.env.CI ? 240_000 : 60_000

export default defineConfig({
  test: {
    // Every source file, so a file no test loads counts as uncovered instead of vanishing from the report.
    coverage: { include: ['apps/app/src/**/*.{ts,tsx}', 'packages/inlay/src/**/*.ts', 'server/**/*.ts', 'scripts/lib/**/*.mjs'] },
    projects: [
      'apps/app/vite.config.ts',
      { test: { name: 'inlaytrace', root: 'packages/inlay', environment: 'node', testTimeout: traceTimeout } },
      // The counting behind `npm run score:bench`.
      { test: { name: 'scripts', root: 'scripts', environment: 'node', include: ['lib/**/*.test.mjs'] } },
      // The server imports the tracer by name, as the app does: its source, not dist/.
      { resolve: { alias: [{ find: /^inlaytrace\/experimental$/, replacement: new URL('./packages/inlay/src/experimental.ts', import.meta.url).pathname }, { find: /^inlaytrace$/, replacement: new URL('./packages/inlay/src/index.ts', import.meta.url).pathname }] }, test: { name: 'server', root: 'server', environment: 'node' } },
    ],
  },
})
