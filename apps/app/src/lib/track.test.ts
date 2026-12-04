// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://inlaytrace.com/app/"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let sent: Record<string, unknown>[]
beforeEach(() => {
  sent = []
  vi.resetModules()
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (_: string, body: string) => (sent.push(JSON.parse(body)), true) })
  Object.defineProperty(document, 'referrer', { configurable: true, value: '' })
})
afterEach(() => vi.useRealTimers())

describe('track', () => {
  it('counts the app page as an App page view, and events by name only', async () => {
    const { startCounting, track } = await import('./track')
    startCounting()
    track('copied')
    expect(sent).toEqual([
      { project: 'inlay', event: 'pageview', route: '/app/*', visit: true, ref: '' },
      { project: 'inlay', event: 'copied' },
    ])
  })

  it('counts a keyed event once per key', async () => {
    const { startCounting, track } = await import('./track')
    startCounting()
    sent = []
    track('traced', 'logo.png')
    track('traced', 'logo.png')
    track('traced', 'badge.png')
    expect(sent).toHaveLength(2)
  })

  it('lists the same page types as the site', async () => {
    const { ROUTES } = await import('./track')
    const { readFileSync } = await import('node:fs')
    // Tests run from the repo root (one npm workspace).
    const page = readFileSync('apps/site/src/layouts/Page.astro', 'utf8')
    const config = readFileSync('apps/site/astro.config.mjs', 'utf8')
    for (const text of [page, config]) expect(text).toContain(ROUTES.join(' '))
  })
})
