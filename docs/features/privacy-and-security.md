---
order: 9
---

# Privacy and security

## Nothing leaves your device

The image is decoded, traced, edited and exported in your browser. There is no
upload, no server step and no third-party script. Tracing runs in
a Web Worker; SVGO and paper.js are loaded from the same site, on first use.
The site counts page views with Vercel Web Analytics (no cookies, nothing about
your images), and sends page views (with only the part of the site), visits (with the kind of
site and country they came from),
engaged visits and a count of finished actions (trace, download, copy, edit and
so on) to mattblack.space's shared counter as daily totals, through the peepless
package (ADRs 0002, 0008). Automated browsers and browsers sending Global Privacy Control aren't counted,
and `?mb-ignore` on any page opts a browser out of both counts. The
[privacy policy](https://inlaytrace.com/privacy/) lists what each records.

There are no accounts and nothing to buy. The *Support* button in the header
opens a menu with two links, *Tip on Ko-fi* and *Star on GitHub*; each opens in a
new tab and the app sends nothing with it.

The optional AI steps (*Remove the background*, *Upscale 4× with AI*,
*Recognize text*) run in the browser too. Their runtimes (ONNX Runtime, about
3.7 MB compressed; Tesseract, about 1 MB), models (about 4.5 MB each; 3 MB for
reading text) and the fonts text is matched to (7 MB, from Google Fonts but
served by this site) are downloaded **from this site** the first time a step is
used; the image is processed on your device and nothing about it is sent
anywhere. The browser tests check that the steps contact no other site. The
Text tool uses the same fonts, one at a time; what you type stays on your device.

## What the app contacts

The site's privacy section shows this as a table; keep the two in step
(`apps/site/src/components/Private.astro`).

| What | Where | Carries your image? |
| --- | --- | --- |
| The app and the tracer, downloaded | inlaytrace.com | No |
| The trace itself | this device (a Web Worker) | No |
| Optional AI models, runtimes and fonts, downloaded once | inlaytrace.com | No |
| Page views and daily counts, no cookies | inlaytrace.com, kept by Vercel and mattblack.space | No |
| Any other site | blocked by the app's security policy (`connect-src 'self'`) | No |

The counts go to this site's own address: Vercel Web Analytics answers under
`/_vercel/insights/`, and `vercel.json` passes `/_mb/events` on to
mattblack.space's counter. Links you choose to open (Ko-fi, GitHub) are
ordinary links, not requests the app makes.

## What's kept in your browser

So a reload or a closed tab doesn't lose work, each tab's session is kept in
**this browser's own storage** (IndexedDB): the original image file, the trace
settings, your edits and the name you gave the image, if you renamed it. Each
tab keeps its own, so two open tabs never write over each other; a new tab
picks up the work of one you closed. It never leaves the device and isn't shared with
other sites. The image is stored once it has traced (so one that can't be
traced is never brought back), and the settings and edits as you work. A note
under the file name appears once it's saved, or says so if the browser wouldn't keep it (a reload then starts empty). *Start over* (under the file name, beside *Replace*)
asks, then deletes this tab's and any left by tabs you've closed; other open tabs keep theirs. Clearing this site's data in your browser deletes them all. A
private window keeps nothing after it closes. Saved data is checked on the
way back in, like everything else that becomes markup.
An image dropped on the home page waits in the same storage, in a database of
its own, only until the app opens it. The app takes it out when it opens it,
drops any left over (a tab closed on the way) whenever it starts, and *Start
over* drops it too.
Your light/dark theme, overlay colors, which panel rows are open, whether the tool box shows names and whether symmetrical images are made exact are kept in localStorage. The app's
own files (not your images) are cached by its service worker, so it works
offline; see [Install and offline](install-and-offline.md).

Saving is best-effort: if the browser refuses storage (some private modes,
full disks, blocked site data), the tool works as before and simply doesn't
restore.

## A strict content security policy

The app allows scripts only from itself, plus `worker-src 'self' blob:` for
the worker. No inline scripts and no `eval` (paper.js is the core build, which
has none). The page doesn't allow WebAssembly either. Only the AI worker
(background removal, upscaling and text recognition) compiles any, so only that one file is
served with `'wasm-unsafe-eval'`, its policy otherwise the same as the app's.
`'wasm-unsafe-eval'` lets a script compile WebAssembly; it doesn't allow
`eval`, inline scripts or anything from another site, and the WebAssembly can
only come from this site, since `connect-src` is `'self'`. (The docs site
allows WebAssembly for its search, on its own policy.)

The policy is **tested, not trusted**. Without the worker allowance the page
loads, accepts a drop and never traces. So:

- `npm run hosting:check` fails the build if the worker allowance goes
  missing, if the page's policy allows WebAssembly, if the AI worker's policy
  differs from the app's by anything but `'wasm-unsafe-eval'`, or if the AI
  worker's file is renamed so that its policy no longer reaches it.
- `npm run preview` serves the real headers from `vercel.json`, so local testing
  runs under the production policy.
- `npm run verify` fails on any CSP violation in the console.

## Untrusted output stays out of the markup

The trace is shown inline (overlays and hit targets need real DOM paths), so
everything that becomes markup is checked first:

- Every `d`, `fill` and `transform` is validated against what the tracers emit.
- Edited path data is validated once per shape before it's drawn.
- Recolors and the background are normalized hex, or ignored.

## Hosting

The site and the app are one Vercel project at inlaytrace.com: the landing
page and docs at the root, the app at `/app/`, each with its own security
policy. The app's old address, mattblack.space/tools/img-to-svg/, redirects
there permanently.
