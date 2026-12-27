/*
 * Vercel Web Analytics: cookieless page views, for Vercel's own dashboard.
 *
 * Vercel serves /_vercel/insights/ only on its own deployments, so the script
 * is left out on localhost, where it would 404.
 * A file rather than an inline script, because the CSP is script-src 'self'.
 * Counts page views only: no cookies, and never the images (docs/features/privacy-and-security.md).
 * Keep apps/app/public/analytics.js and apps/site/public/analytics.js identical (ADR 0001).
 * The shared counter for mattblack.space is peepless: the app bundles it (src/lib/track.ts),
 * the site loads /peepless.js (ADR 0008).
 * Left out, like peepless, for a browser opted out with ?mb-ignore (its flag, or the
 * link itself, which peepless may not have read yet) and one sending Global Privacy Control.
 */
;(function () {
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return
  if (navigator.globalPrivacyControl === true) return
  var param = new URLSearchParams(location.search).get('mb-ignore')
  if (param !== null && param !== 'off') return
  try {
    if (param === null && localStorage.getItem('peepless:ignore') === '1') return
  } catch (e) {}
  var s = document.createElement('script')
  s.defer = true
  s.src = '/_vercel/insights/script.js'
  document.head.appendChild(s)
})()

