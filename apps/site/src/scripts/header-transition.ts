/**
 * The header's link swap between the site and the docs is a cross-document view
 * transition (styles/text-pages.css, styles/docs.css). Only the site and the docs
 * opt in, so on the way to anywhere else (the app) the browser drops the
 * transition and rejects its promises: skip it outright, and catch them so they
 * aren't reported as errors.
 */
type SwapEvent = Event & {
  viewTransition: { skipTransition(): void; finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void> } | null
  activation: { entry: { url: string } } | null
}

addEventListener('pageswap', (event) => {
  const { viewTransition, activation } = event as SwapEvent
  if (!viewTransition) return
  for (const p of [viewTransition.finished, viewTransition.ready, viewTransition.updateCallbackDone]) p.catch(() => {})
  const to = activation?.entry.url ? new URL(activation.entry.url) : null
  if (!to || to.origin !== location.origin || to.pathname.startsWith('/app/')) viewTransition.skipTransition()
})
