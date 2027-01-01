/**
 * The header's two menus (components/SiteNav.astro on wide screens, the
 * phone menu in layouts/Page.astro): Make, the jobs and tools, and Learn, the
 * articles and the pages about Inlay itself. The footer keeps its own columns.
 */
import { ARTICLE_LIST } from './articles'
import { USE_PAGES } from './uses'

export type Thumb = 'cricut' | 'sticker' | 'laser' | 'plotter' | 'screen' | 'blurry'
export type NavLink = { label: string; href: string; blurb?: string }

/** What people come to make, each with a small picture of a real trace (components/NavThumb.astro). */
export const MAKE: (NavLink & { thumb: Thumb })[] = [
  { ...USE_PAGES.cricut, blurb: 'Layers that line up, cut and weeded by color', thumb: 'cricut' },
  { ...USE_PAGES.laser, blurb: 'Outlines to cut, fills to engrave, as SVG or DXF', thumb: 'laser' },
  { ...USE_PAGES.sticker, blurb: 'A white backing and a cut line for the cutter', thumb: 'sticker' },
  { ...USE_PAGES.plotter, blurb: 'Single-line SVG, so the pen draws each line once', thumb: 'plotter' },
  { ...USE_PAGES.screen, blurb: 'One file per color, one for each screen', thumb: 'screen' },
  { ...USE_PAGES.blurry, blurb: 'Remove blur first, then trace', thumb: 'blurry' },
]

export const TOOLS: NavLink[] = [
  { label: 'SVG editor', href: '/svg-editor/', blurb: 'Open an SVG and fix it' },
  { label: 'inlaytrace for developers', href: '/docs/package/getting-started/', blurb: 'The same tracer on npm, for Node and the browser' },
]

export const ARTICLES: NavLink[] = ARTICLE_LIST.map((a) => ({ label: a.title, href: a.href }))

export const WHY: NavLink[] = [
  { label: 'How Inlay compares', href: '/compare/', blurb: 'Against Vectorizer.AI, Illustrator, VTracer and more' },
  { label: 'How we test', href: '/docs/how-it-works/measuring-quality/', blurb: 'Every tracer change scored, pixel by pixel' },
  { label: 'Your image stays here', href: '/privacy/', blurb: 'What the app contacts, and what it never sends' },
]

export const HELP: NavLink[] = [
  { label: 'Docs', href: '/docs/overview/', blurb: 'Every look, setting and file' },
  { label: 'Use the package', href: '/docs/package/getting-started/', blurb: 'npm, Node and the command line' },
  { label: 'Report a problem', href: 'https://github.com/mtblck/inlaytrace/issues', blurb: 'On GitHub' },
]

/** The phone menu's headings get a small line icon each (24 px box, drawn in currentColor by styles/nav.css). */
const icon = (d: string) => `<svg class="menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" /></svg>`
export const ICONS = {
  /** A craft knife's blade. */
  make: icon('M4 20l7-7M11 13l8.5-8.5L20 8l-7.5 7.5zM4 20h5'),
  /** An open book. */
  learn: icon('M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13'),
  /** A page with its corner folded. */
  docs: icon('M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6'),
}
