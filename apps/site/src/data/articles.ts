/**
 * The site's articles (pages/articles/), newest first on the list: how-tos
 * for jobs people search for, each showing real Inlay traces
 * (data/article-art.json, scripts/article-art.mjs) and opening the app set up
 * for the job. An article that covers a use-case page's job (data/uses.ts)
 * links to that page for the short version rather than repeating it.
 */
import { USE_PAGES, type UsePage } from './uses'

export type Article = {
  /** The page's path. */
  href: string
  /** The page's heading, and its name in lists. */
  title: string
  /** The browser title and the search result's: the query first. */
  seoTitle: string
  description: string
  /** The paragraph under the heading. */
  lede: string
  /** The app link its buttons open: a guide set up for the job (apps/app/src/lib/uses.ts), or the plain guide. */
  app: string
  /** The button's words. */
  cta: string
  /** The use-case page for the same job, if there is one. */
  use?: UsePage
  /** ISO dates. */
  published: string
  updated?: string
}

const guide = (use: string) => `/app/?guide=${use}`

export const ARTICLES = {
  logo: {
    href: '/articles/logo-to-svg/',
    title: 'How to turn a logo into a clean SVG',
    seoTitle: 'How to turn a logo into a clean SVG, free · Inlay',
    description: 'Turn a PNG or JPG logo into a small, clean SVG with flat colors and smooth edges: which image to start from, the settings that matter, and how to check the result.',
    lede: 'A logo as a PNG or JPG is a grid of pixels: it blurs when it grows and it can’t be recolored or cut. As an SVG it is a handful of shapes. Here is how to get there with the fewest, cleanest shapes.',
    app: guide('logo'),
    cta: 'Trace a logo',
    published: '2027-01-01',
  },
  blurry: {
    href: '/articles/fix-blurry-logo/',
    title: 'How to fix a blurry or pixelated logo',
    seoTitle: 'How to fix a blurry or pixelated logo, free · Inlay',
    description: 'Why blurry and pixelated logos trace badly, how Remove blur and Upscale 4× fix them, how blurry is too blurry, and when redrawing is the better answer.',
    lede: 'The only copy of a logo is often a screenshot, a phone photo or a tiny JPEG from an old website. Tracing one as it is gives halos and lumps. Here is what goes wrong, what fixes it, and where the fixes stop.',
    app: guide('blurry-logo'),
    cta: 'Fix a blurry logo',
    use: USE_PAGES.blurry,
    published: '2027-01-01',
  },
  cricut: {
    href: '/articles/layered-svg-for-cricut/',
    title: 'How to make a layered SVG for Cricut',
    seoTitle: 'How to make a layered SVG for Cricut, free · Inlay',
    description: 'Make a layered SVG for Cricut Design Space or Silhouette from a picture: fewer colors, no specks, layers that stack with no gaps, and the right size before you cut.',
    lede: 'A layered SVG is one shape per color, each cut from its own vinyl and stacked. The cut is only as good as the file: specks you can’t weed, layers that don’t meet, a design that comes in at the wrong size. Here is how to avoid all three.',
    app: guide('cricut'),
    cta: 'Trace for Cricut',
    use: USE_PAGES.cricut,
    published: '2027-01-01',
  },
  stencil: {
    href: '/articles/stencil-that-holds-together/',
    title: 'How to make a stencil that holds together',
    seoTitle: 'How to make a stencil SVG that holds together · Inlay',
    description: 'Make a stencil from a logo or lettering that doesn’t fall apart: why the middles of O, A and B drop out, where bridges go, how wide to make them, and how to cut it.',
    lede: 'Cut the letter O out of a sheet and its middle falls out, leaving a blob where the O should be. Every stencil has the same problem wherever a cut goes all the way round. Bridges fix it.',
    app: guide('stencil'),
    cta: 'Make a stencil',
    published: '2027-01-01',
  },
  formats: {
    href: '/articles/svg-dxf-eps-or-pdf/',
    title: 'SVG, DXF, EPS or PDF: which file to send',
    seoTitle: 'SVG, DXF, EPS or PDF: which vector file to send · Inlay',
    description: 'Which vector format a print shop, a Cricut, a laser cutter, a CNC router or a website wants, what each one keeps and loses, and how to check a file before you send it.',
    lede: 'Every vector format holds the same kind of thing, shapes made of curves, but each program expects its own. Here is which one to send where, and what each one quietly leaves out.',
    app: '/app/?guide',
    cta: 'Open Inlay',
    published: '2027-01-01',
  },
} satisfies Record<string, Article>

/** The list on /articles/, in this order. */
export const ARTICLE_LIST: Article[] = [ARTICLES.logo, ARTICLES.blurry, ARTICLES.cricut, ARTICLES.stencil, ARTICLES.formats]
