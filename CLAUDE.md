# Inlay

Image → SVG in the browser (`apps/app`, live at https://inlaytrace.com/app/)
and the tracer behind it, `inlaytrace` (`packages/inlay`, on npm). Public repo `mtblck/inlaytrace`
(renamed from img-to-svg); site and docs at https://inlaytrace.com. History: `docs/launch-plan.md`.
`docs/design-notes.md` has the design notes and measurements; README is the public front door.
One npm workspace: run every command from the repo root.
**American English** in everything people read (app, site, docs, README): color, center, gray, optimize. Older code names, comments and stored keys (`own-colours`, `draw-colour`) keep their British spelling; don't rename those.

## Commands

`npm test` · `npm run build` · `npm run preview` then `npm run verify [url] [--only desktop,editor,guide,phone,site]` · `npm run verify:browsers` (the main path in WebKit and Firefox; Claude's sandbox has neither, so CI runs it) · `npm run score` · `npm run score:bench` (PerfectVector's public benchmark, counted their way; needs the network once) · `npm run score:heldout` (45 images nothing is ever tuned on; `--against` a saved run) · `npm run score:detail` (fine detail: thin-structure match on that benchmark, and the 224-feature card; flags in its header) · `npm run score:shapes` (how far the edges of shapes 6 to 40 px across are off) ·
`npm run check:svg-import` (real icon, emoji and flag SVGs opened as the app opens them and drawn before and after; needs the network once) ·
`node scripts/speed-check.mjs <base dist> <head dist>` (tracing time and whether SVGs changed; CI runs it on tracer PRs, `slower-ok` label accepts a slowdown) · `node scripts/quality-check.mjs <base repo> <head repo>` (held-out match and fine detail, the same way; `quality-ok`) ·
`npm run site:dev` · `npm run site:assets` after any tracer change (landing-page numbers)
(real-browser E2E; `CHROME_PATH=/opt/pw-browsers/chromium`
in Claude's cloud sandbox, where the Playwright CDN is blocked).

CI and Claude review run on PRs (`.github/workflows/`; playbook in mtblck/boards `docs/ci.md`).
Open PRs as drafts and mark them ready only when the work is done. Before marking one ready, run
`/proofmark:review <n>` and fix what it finds; the Proofmark plugin holds the PR at draft until then.
Marking it ready also triggers the Claude review workflow.

## Load-bearing decisions

- **Client-only.** Tracing runs in a Web Worker (`apps/app/src/engine/`). Images never leave the device.
- **Counts only.** Vercel Web Analytics (`apps/app/public/analytics.js` and `apps/site/public/analytics.js`, keep identical; skipped on localhost)
  plus mattblack.space's shared counter (`/_mb/events`, same-origin) through the `peepless` package: the app bundles it (`apps/app/src/lib/track.ts`),
  the site loads `/peepless.js` (copied by `scripts/sync-peepless.mjs`; keep its `data-routes` as `ROUTES`). Each counted action must be listed
  for `inlay` in mtblck/dashboard's projects.json. No cookies; the privacy page lists what it records (ADRs 0001, 0002, 0008).
- **Layout:** `apps/app` (Vite root; its config sets `root`, so scripts run it from the repo root with
  `-c apps/app/vite.config.ts`), `apps/site` (Astro + Starlight: landing at `/`, docs at `/docs/`),
  `packages/inlay`, root `vitest.config.ts` running app and package as projects.
  In the app, `App.tsx` only lays out the page: its parts are in `components/layout/`, what they share in `state/useWorkspace.ts`
  and the hooks beside it (`pipeline/` image to trace, `editing/`, `useSession`). Parts not needed at once load through `components/onDemand.tsx`.
  `npm run lint` fails on a React hooks rule (oxlint, `.oxlintrc.json`; typescript-eslint doesn't run on TypeScript 7) and on a source or CSS file over 400 lines (`scripts/check-file-length.mjs`; the files that were longer when the limit came down have their exact size in its `LONGER` list, which only goes down: `--write` lowers a number after a file shrinks; split one under 400 and its line goes. `scripts/verify/` isn't counted).
- **Docs live in `docs/`** (Boards reads them); `scripts/sync-docs.mjs` copies them into the site
  at build time. Never edit `apps/site/src/content/docs/docs/` (generated, gitignored).
- **Inlay, our shared-edge tracer, does every preset** (`packages/inlay/src/inlay.ts`,
  fitting in `packages/inlay/src/fit.ts`): each colour boundary traced and fitted once and shared by both shapes,
  so visible shapes tile exactly. Cut out, a shape is written whole under the shapes painted on it (nested, never
  partly overlapping, ADR 0009); `shapes: 'tiled'` (the app's *Tiled*; formerly `wholeBackground: false`) cuts every shape out. Run `npm run score`,
  `npm run score:detail` and `npm run score:heldout` before shipping any tracer, fitter or preset change (`score` barely moves when a face loses its eyes; `score:detail` does), and `INLAY_SLOW=1 npx vitest run invariants` (no gaps or partial overlaps on every fixture × preset; CI runs only a spread; `slow.yml` runs them all weekly and on the `slow-tests` label).
- **Inlay is a workspace package** (`packages/inlay`, published to npm as `inlaytrace`; #55). Keep it free
  of DOM and app imports. The app and the site import it by name, aliased to its `src/` (app Vite config +
  tsconfig paths, site astro.config), so no build in the dev loop; npm gets `dist/` from tsdown
  (`npm run build -w packages/inlay`, `check` runs publint + attw, `test/smoke.mjs` loads it in plain Node).
  Releases (ADR 0006): a changeset per user-visible change, its bump picked by `docs/package.md` § Versions; Claude opens the `npm run version-packages` PR and
  merges it only on Matt's go; merging publishes, tags and makes the GitHub release (release.yml, trusted publishing). Root devDeps pin `@emnapi/core`/`@emnapi/runtime` (optional peers of tsdown's
  compiler): without them npm versions disagree about the lockfile and `npm ci` fails on some (10, 11.4, 11.7).
- **VTracer is a benchmark only** (devDependency `@visioncortex/vtracer`, loaded in Node by `scripts/vtracer.mjs`):
  `score:photos`, `site:assets` and `apps/app/src/engine/pixel.test.ts` run it; `score:bench` compares with VTracer SVGs saved from PerfectVector's benchmark. The main app runs no WebAssembly; only the AI worker does (ONNX Runtime, Tesseract).
- **Logo/Illustration palettes come from histogram peaks** (`packages/inlay/src/palette.ts`)
  (VTracer's quantizer drifted flat colours). Poster quantizes (`quantizePalette`, k-means in OKLab) and stacks
  shapes (`layers`). The presets' recipes live in the package (`packages/inlay/src/presets.ts`, `trace(image, { preset })`);
  the app reads its defaults from there and must pass `shapes`, `exactShapes` and `closeGaps` explicitly, or the preset's default wins.
  Re-score any preset change (`score`, `score:detail`, and `score:photos` for Poster) before shipping.
- **No GPL/AGPL in the bundle** (no Potrace, no `@imgly/*`); AI weights must be
  MIT/BSD/Apache (`apps/app/public/models/NOTICE.txt`: U²-Net Apache, Real-ESRGAN BSD). Repo is MIT, except `brand/` (the name and logos), which is all rights reserved (ADR 0007).
- **Paths:** one Vercel project (`img-to-svg`) at inlaytrace.com: site at `/`, docs at `/docs/`, app at
  `/app/` (Vite `base`, built to the root's `dist/app`). The old `/tools/img-to-svg/(.*)` must keep
  redirecting (308, absolute) to `https://inlaytrace.com/app/$1`; `hosting:check` guards it, and
  mb-portfolio redirects mattblack.space's copy of that path the same way.
- **Three CSPs** in `vercel.json`, scoped not to overlap: the app's needs `worker-src 'self' blob:` and must *not* allow
  `'wasm-unsafe-eval'`; the AI worker (`/app/assets/prep-*.js`, ONNX Runtime) gets the app's plus `'wasm-unsafe-eval'`;
  the site's allows it for Pagefind and lists a sha256 per Starlight inline script. No page allows Paddle. `hosting:check` guards all three, and the build's
  `--dist` pass names any new hash to add. `npm run preview` is `scripts/serve.mjs`, which mimics Vercel.
- **Edits = `{ inks, doc }`** (`apps/app/src/lib/doc.ts`): ink edits keyed by traced hex; `doc` null
  until a geometric edit detaches it, then settings changes must confirm. paper.js is
  lazy-loaded for the boolean ops only (Mirror, Text's welded letters, Combine, Outline stroke, Offset path, automatic symmetry, a Detail area, and a clip mask's cropped shapes for files); keep it out of the main chunk.
- **Edit shapes uses Illustrator's default keys (ADR 0020)** where it has the tool or command: look one up before adding a key. Clean up keeps paint programs' keys.
- **Free, with a tip button (ADR 0004).** No accounts, pricing or paid UI anywhere; the `tipjar` package (Matt's, on npm) links
  opens a menu (Ko-fi, the GitHub repo) from the app's header (`components/Support.tsx`) and floats on the site's pages (`Page.astro`).
- **HD mode (paid, shelved Nov 2026, `docs/hd-mode.md`):** the server side is dormant: `server/api.ts` answers 410 to everything but
  keepalive and the Paddle webhook unless `PAID_FEATURES=on`. Supabase project `hjmhsrxagrquqgtfzyfx` holds accounts and the
  credit ledger (`supabase/migrations/`), reached only from `/api` with the service-role key; Paddle sells credit packs.
  The free app stays account-free and local, and its CSP stays `connect-src 'self'`. `server/api.ts` is web-standard
  Request → Response: `api/server.ts` (Vercel, behind the `/api/(.*)` rewrite) and `server/node.ts` (vite dev, `serve.mjs`)
  both call it; keep logic out of the wrappers. The account and buy pages were removed with the paid UI; restore them from git history to revive HD.
- **Claude commits for Matt as `mtblck <105079242+mtblck@users.noreply.github.com>`.** Vercel blocks
  deploys whose author email isn't linked to Matt's account (seen on mb-portfolio).

The full reasoning behind these, and every other decision worth keeping, is in
`docs/adr/` (one short record per decision; copy `0000-template.md`). Reversing
one means a new ADR that supersedes it, in the same PR.
