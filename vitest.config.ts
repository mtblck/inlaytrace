import { defineConfig } from 'vitest/config'

// The app (jsdom, its own Vite config), the Inlay package, the scoring scripts' helpers and the API server (plain
// Node) run as separate projects from the repo root: `npm test`.
export default defineConfig({
  test: {
    projects: [
      'apps/app/vite.config.ts',
      { test: { name: 'inlaytrace', root: 'packages/inlay', environment: 'node' } },
      // The counting behind `npm run score:bench`.
      { test: { name: 'scripts', root: 'scripts', environment: 'node', include: ['lib/**/*.test.mjs'] } },
      // The server imports the tracer by name, as the app does: its source, not dist/.
      { resolve: { alias: [{ find: /^inlaytrace\/experimental$/, replacement: new URL('./packages/inlay/src/experimental.ts', import.meta.url).pathname }, { find: /^inlaytrace$/, replacement: new URL('./packages/inlay/src/index.ts', import.meta.url).pathname }] }, test: { name: 'server', root: 'server', environment: 'node' } },
    ],
  },
})
