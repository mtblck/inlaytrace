/*
 * Inlay's service worker, so the app installs and works offline.
 * Built by the Vite plugin in vite.config.ts, which fills in VERSION and the
 * app shell's files (every built file but the AI models and runtime).
 *
 * - The app shell is cached on install, all at once, and served from the
 *   cache: hashed files never change, so they're always right.
 * - Pages (navigations) go to the network first, so a new version shows on
 *   the next visit, and fall back to the cached page offline.
 * - The AI models, runtimes and text fonts (about 24 MB) are cached the first
 *   time they're used, not on install, so nobody downloads them who doesn't use them.
 *   So are the full-size sample images (about 0.7 MB); their thumbnails are in the shell.
 * - The last few versions' shells are kept: a tab opened before an update still asks for its own
 *   version's files, which the server no longer has. (Not the AI
 *   worker, cached only on use: an old tab is told to reload for it.) Older ones are deleted once the new one takes over.
 */
const VERSION = '__VERSION__'
const SHELL = __SHELL__
const BASE = '__BASE__'
const COUNTER = `${BASE}analytics.js`
const SHELL_CACHE = `inlay-shell-${VERSION}`
/** How many earlier versions' shells stay, about 3 MB each. */
const EARLIER = 3
// Versioned by the models' and runtime's contents, so a replaced model is fetched again.
const ON_USE_CACHE = `inlay-on-use-${'__ON_USE_VERSION__'}`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // The page counter on its own: ad blockers refuse it by name, and one refused file would leave the whole shell uncached.
      .then((c) => c.addAll(SHELL.filter((f) => f !== COUNTER)).then(() => c.add(COUNTER).catch(() => {})))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then(async (keys) => {
        // In the order they were first made. One left empty by an install that failed doesn't count as a version to keep.
        const shells = keys.filter((k) => k.startsWith('inlay-shell-') && k !== SHELL_CACHE)
        const sizes = await Promise.all(shells.map((k) => caches.open(k).then((c) => c.keys()).then((files) => files.length)))
        const keep = shells.filter((_, i) => sizes[i]).slice(-EARLIER)
        const gone = [...shells.filter((k) => !keep.includes(k)), ...keys.filter((k) => k.startsWith('inlay-on-use') && k !== ON_USE_CACHE)]
        return Promise.all(gone.map((k) => caches.delete(k)))
      })
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match(BASE, { cacheName: SHELL_CACHE }).then((r) => r || caches.match(`${BASE}index.html`))),
    )
    return
  }
  // Keep in step with onUse in vite.config.ts: the AI worker (prep-*) is cached on use, like the models it runs.
  const onUse = /\.(onnx|wasm)$/.test(url.pathname) || /\/assets\/prep-[\w-]+\.js$/.test(url.pathname) || url.pathname.startsWith(`${BASE}models/`) || (url.pathname.startsWith(`${BASE}samples/`) && !url.pathname.endsWith('-thumb.webp'))
  event.respondWith(
    // This version's first: files with no hash in their name are in the earlier shells too.
    caches.match(req, { cacheName: SHELL_CACHE }).then((hit) => hit || caches.match(req)).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (onUse && res.ok) {
            const copy = res.clone()
            caches.open(ON_USE_CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
