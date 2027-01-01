import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import { fileURLToPath } from 'node:url'
import { licenses } from './licenses.mjs'

/**
 * The Inlay site: a landing page (src/pages/index.astro) and the docs (Starlight,
 * under /docs/). The docs are the repo's docs/*.md, copied in by
 * scripts/sync-docs.mjs. It builds into the repo root's dist/, beside the app.
 */
export default defineConfig({
  site: 'https://inlaytrace.com',
  outDir: '../../dist',
  build: { format: 'directory', inlineStylesheets: 'never' },
  // Links marked data-astro-prefetch (the headers' Docs and docs-section links) load on hover, so
  // the docs open at once. Bundled into the pages' own script, so no CSP hash.
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  // No inline scripts of ours: the CSP allows Starlight's few by hash only.
  vite: {
    build: { assetsInlineLimit: 0 },
    // The landing page uses the tracer's source, as the app does; no package build first.
    resolve: {
      alias: [
        // The more specific first: `inlaytrace/experimental` before `inlaytrace`.
        { find: /^inlaytrace\/experimental$/, replacement: fileURLToPath(new URL('../../packages/inlay/src/experimental.ts', import.meta.url)) },
        { find: /^inlaytrace$/, replacement: fileURLToPath(new URL('../../packages/inlay/src/index.ts', import.meta.url)) },
      ],
    },
  },
  integrations: [
    licenses(),
    starlight({
      title: 'Inlay',
      // The site's own 404 (src/pages/404.astro, on the mat) serves the docs too.
      disable404Route: true,
      description: 'Trace images into vector shapes that fit together exactly.',
      favicon: '/favicon.svg',
      // Vercel Web Analytics (public/analytics.js), and counts for mattblack.space through peepless
      // (copied by scripts/sync-peepless.mjs; data-routes as apps/app/src/lib/track.ts ROUTES; ADR 0008).
      head: [
        // The header links' fade between the site and the docs (styles/docs.css): opted in inline, before any
        // stylesheet loads, or a first visit skips it. Keep in step with layouts/Page.astro.
        { tag: 'style', content: '@media (min-width: 1041px) and (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }' },
        { tag: 'script', attrs: { src: '/analytics.js', defer: true } },
        { tag: 'script', attrs: { src: '/peepless.js', defer: true, 'data-project': 'inlay', 'data-host': 'inlaytrace.com', 'data-routes': '/ /app/* /docs/* /svg-editor/* /privacy/* /terms/* /cricut/* /laser-cutting/* /single-line-svg/* /screen-printing/* /blurry-logo-to-vector/* /compare/* /articles/*', 'data-endpoint': '/_mb/events', 'data-ignore-param': 'mb-ignore', 'data-respect-gpc': '' } },
      ],
      customCss: ['./src/styles/fonts.css', './src/styles/docs.css'],
      // The site's header (the cutting mat's paper ruler) with the docs' sections, not Starlight's own.
      components: { Header: './src/components/DocsHeader.astro', MobileMenuFooter: './src/components/DocsMenuFooter.astro' },
      sidebar: [
        {
          // Getting started already leads "The package"; listing it here too
          // highlighted it twice.
          label: 'Start here',
          items: [{ label: 'What Inlay is', link: '/docs/overview/' }],
        },
        { label: 'The package', items: [{ autogenerate: { directory: 'docs/package' } }] },
        { label: 'How it works', items: [{ autogenerate: { directory: 'docs/how-it-works' } }] },
        { label: 'The app', items: [{ autogenerate: { directory: 'docs/features' } }] },
        {
          label: 'About',
          items: [
            { label: 'Compared with other tools', link: '/docs/how-it-differs/' },
            { label: 'Roadmap', link: '/docs/roadmap/' },
            { label: 'Changelog', link: '/docs/changelog/' },
            { label: 'Design notes', link: '/docs/design-notes/' },
            { label: 'Research', link: '/docs/research/' },
            { label: 'Privacy', link: '/privacy/' },
          ],
        },
      ],
    }),
  ],
})
