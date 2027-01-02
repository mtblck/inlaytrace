---
order: 8.5
---

# Install and offline

After one visit the app works offline: a service worker keeps the app's own
files in the browser, so it opens, traces, edits and exports with no
connection. It can also be **installed** as an app (in Chrome and Edge,
*Install Inlay* in the address bar or menu; on iOS, *Share → Add to Home
Screen*), opening in its own window.

What's cached, and when:

- **The app** (its code, styles, fonts and workers, about 1 MB) on the first
  visit, all at once. Pages check the network first, so a new version shows
  the next time you open it. The three versions before it are kept too
  (about 3 MB each once unpacked), so a tab you left open through an update
  still finds its own files; older ones are deleted. The AI tools are the
  exception: if you hadn't used them yet, that tab asks you to reload first.
- **The AI models, their runtimes and the text fonts** (*Prepare*, about 13 MB,
  and 11 MB more for *Recognize text*) only the first time you use them, then
  offline from then on. Nobody who doesn't use them downloads them. The Text
  tool fetches one font at a time, about 15 KB each, as you pick it.
- **The sample images** (*Try a sample*): their thumbnails come with the app;
  each full-size image (about 0.7 MB for all four) the first time you open it.
  Offline, one you haven't opened yet says it needs a connection; *Simple
  badge* is drawn by the app and always works.

Nothing about your images is in this cache: it's the app's files only. Your
session (the image and edits) is kept separately, as before; see
[Privacy and security](privacy-and-security.md). Clearing this site's data in
your browser removes both.

The service worker is built with the app (`apps/app/sw.template.js`, filled in
by a plugin in `apps/app/vite.config.ts` with the list of built files and a
version hash), and `hosting:check` fails the build if it's missing or would
download the models up front. `npm run verify` loads the app once, goes
offline, reloads and traces the sample.
