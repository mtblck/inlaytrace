---
public: false
---

# 0008: Count through the shared peepless package (first called tallyjar), and more of what people do

- **Status:** Accepted; extends [0001](0001-cookieless-page-view-counts.md) and [0002](0002-used-it-counts.md)
- **Date:** 2026-12-04
- **PR:** (this PR)

## Context

Inlay kept its own copy of mattblack.space's page-view beacon in two files that
had to stay identical, plus `lib/track.ts`. Two of its four events (`guided`,
`sticker`) were never counted, because the dashboard didn't list them. Copying
the SVG, batches, opening an SVG, editing, the AI clean-up and the sample went
uncounted, and the sample inflated "traced". Visits included headless browsers,
speed tools and Matt's own testing. The dashboard now ships one package,
peepless, that handles all of this for every app (mtblck/dashboard ADR 0033). It lives in
its own public repo, mtblck/peepless; Inlay passes Matt's counter (`/_mb/events`) and
opt-out name (`mb-ignore`) instead of the package's defaults. The counter also counts
each visit's country from Vercel's header (nothing finer, no IP lookup).

## Decision

The app bundles peepless (`lib/track.ts` starts it in `main.tsx`), and the site
loads its drop-in `/peepless.js`, copied from the dependency by
`scripts/sync-peepless.mjs` at build. `public/analytics.js` keeps only Vercel
Web Analytics. Inlay counts ten actions: `traced` (not the sample or a restored
session), `downloaded`, `copied`, `sampled`, `svg_opened`, `edited` (first
color or shape change per image), `ai_cleanup` (once per image), `batch`,
`guided` and `sticker`, plus page views by part of the site and engaged visits.
Only names, page-type patterns and the referring hostname leave the browser.

## Consequences

- A counting fix in peepless reaches Inlay with a version bump.
- The privacy page names every counted action and the `?mb-ignore` opt-out; a new
  action means updating it and the dashboard's projects.json together.
- "traced" drops a little from before, because the sample and restored sessions
  no longer count.
