/**
 * Counts for mattblack.space's dashboard, through the peepless package
 * (mtblck/peepless; mtblck/dashboard docs/events.md, ADR 0033; here ADR 0008). Sends only an
 * event's name, never the image, its name, the settings or anything about the
 * visitor. Same-origin: vercel.json rewrites /_mb/events to the counter, so the
 * CSP stays connect-src 'self'. peepless sends nothing off inlaytrace.com, in
 * automated browsers, on a device opted out with ?mb-ignore or one sending Global Privacy Control.
 */
import { start, track as send } from 'peepless'

/**
 * The actions Inlay counts; each must be listed for "inlay" in the dashboard's projects.json.
 * `guided`: the first download of an image after arriving from the site (?guide), once per image. `sticker`: an export with a sticker on.
 * `edited`: the first change to an image's colors or shapes. `ai_cleanup`: background removal,
 * upscaling or text recognition finished. `use_guide`: the app opened from a use-case page's link
 * (/app/?guide=cricut and so on, lib/uses.ts); which job isn't sent.
 */
export type UsedIt = 'traced' | 'downloaded' | 'copied' | 'sampled' | 'svg_opened' | 'edited' | 'ai_cleanup' | 'batch' | 'guided' | 'sticker' | 'use_guide'

/** Page types, the same as projects.json's for "inlay" and the site's data-routes. Only the matching pattern is sent. */
export const ROUTES = ['/', '/app/*', '/docs/*', '/svg-editor/*', '/privacy/*', '/terms/*', '/cricut/*', '/laser-cutting/*', '/single-line-svg/*', '/screen-printing/*', '/blurry-logo-to-vector/*', '/compare/*', '/articles/*']

/** Page views and engaged visits for the app. Call once. */
export const startCounting = () =>
  // Matt's counter and opt-out name, not peepless's defaults (/api/peepless, ?peepless-ignore).
  start({ project: 'inlay', host: 'inlaytrace.com', endpoint: '/_mb/events', ignoreParam: 'mb-ignore', routes: ROUTES, respectGPC: true })

/** @param key Count this event once per key per page load, e.g. once per image. */
export const track = (event: UsedIt, key?: string) => send(event, key)
