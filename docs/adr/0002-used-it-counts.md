---
public: false
---

# 0002: Count finished traces and downloads through mattblack.space

- **Status:** Accepted
- **Date:** 2026-10-26
- **PR:** [#138](https://github.com/mtblck/inlaytrace/pull/138)

## Context

Page views (ADR 0001) say who came, not who traced anything. Vercel's free
plan has no custom events. Boards now runs one shared counter for every app,
`POST mattblack.space/boards/api/events` (mtblck/boards ADR 0003), which keeps
per-day totals and nothing about visitors. The app's CSP is `connect-src 'self'`
and should stay that way.

## Decision

The app sends `traced` (once per image per page load, not per retrace) and
`downloaded` (every export) with `navigator.sendBeacon` to `/_mb/events`, which
`vercel.json` rewrites to the shared counter. The body is the project and event
name only.

## Consequences

- The CSP is unchanged, and the request is same-origin, so content blockers
  that drop third-party analytics don't skew the counts much.
- Counting is skipped off inlaytrace.com, so localhost, previews and tests never count.
- A new event needs its name in Boards' projects.json first; until then the
  counter answers 400 and nothing is counted.
- 2026-10-27: Page views go to the same counter, from `analytics.js` in both the app
  and the site (mtblck/boards ADR 0005), because Vercel's query API isn't open on
  this plan. A page view carries only the project; the first page of an arrival
  from another site adds that site's hostname, which Boards turns into a kind
  (search, LinkedIn, other) and drops.
- 2026-12-02: Two more events, `guided` (a download from the guided trace, once per
  image per page load) and `sticker` (an export with a sticker on), with a line on the
  privacy page. Like any new event, they count once Boards' projects.json lists them.
- 2026-12-31: The guided trace's window is gone ([0016](0016-three-steps-with-edit-shapes-as-a-toggle.md)), so
  `guided` now counts the first download of each image after arriving from the site (`?guide`), from any
  button. The event's name stays; the privacy page's line now says "download after opening the app from this site".
