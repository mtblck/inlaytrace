// Inlay's logo: a green square with a yellow quarter-disc set into its corner.
// Two pieces, one shared edge, no gap and no overlap, which is what Inlay's
// tracer guarantees for shapes side by side. No tile around it: the square is the logo, and the app
// icons use it full bleed.
//
//   BRAND_KIT=<brand-kit>/skills/logo/scripts node brand/draw.mjs
//   node $BRAND_KIT/export.mjs brand/brand.json   (writes brand/kit/)
// BRAND_KIT is the scripts folder of the brand-kit plugin (github.com/mtblck/brand-kit).
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const kit = process.env.BRAND_KIT
if (!kit) throw new Error("Set BRAND_KIT to the brand-kit plugin's skills/logo/scripts folder")
const { loadFont, lockup, rect, svg, write } = await import(join(kit, 'brand.mjs'))
const here = dirname(fileURLToPath(import.meta.url))
const out = (f) => join(here, f)

const C = { mat: '#23443a', paper: '#f5f6f2', mark: '#f2c230', ink: '#16201c', text: '#eef2ee', night: '#131e1a', green: '#23614c' }

// Geometry: a 128 square; the quarter-disc has radius 72 (9/16 of the side),
// centred on the square's bottom-right corner, so its arc is a true circle.
const SQ = 128, Q = 72
function pieces(gap = 0) {
  // Square minus the quarter-disc (pulled back by the gap for one-colour use).
  const r = Q + gap
  const square = `M0 0H${SQ}V${SQ - r}A${r} ${r} 0 0 0 ${SQ - r} ${SQ}H0Z`
  const inlay = `M${SQ} ${SQ - Q}V${SQ}H${SQ - Q}A${Q} ${Q} 0 0 1 ${SQ} ${SQ - Q}Z`
  return { square, inlay }
}
const art = (squareFill, inlayFill, gap = 0, cls = '') => {
  const p = pieces(gap)
  return `<path${cls ? ` class="${cls}"` : ''} d="${p.square}" fill="${squareFill}"/><path d="${p.inlay}" fill="${inlayFill}"/>`
}

const markBody = art(C.mat, C.mark)
// Light grounds: mat green. Dark grounds: the square turns paper.
write(out('mark.svg'), svg({ w: SQ, h: SQ, title: 'Inlay', body: markBody }))
write(out('mark-dark.svg'), svg({ w: SQ, h: SQ, title: 'Inlay', body: art(C.paper, C.mark) }))
// Favicon: the mark, switching to the paper square in a dark browser theme.
write(out('favicon.svg'), svg({ w: SQ, h: SQ, title: 'Inlay', body: `<style>@media (prefers-color-scheme: dark){.sq{fill:${C.paper}}}</style>` + art(C.mat, C.mark, 0, 'sq') }))
// One colour: a gap of 8 tells the two pieces apart instead of colour.
const mono = art('#000', '#000', 8)
write(out('mark-mono.svg'), svg({ w: SQ, h: SQ, title: 'Inlay', body: mono }))

const font = await loadFont('Archivo', 700)
const HORIZ = (layout) => (layout === 'horizontal' ? { capRatio: 1, gap: 0.4 } : {})
for (const [layout, name] of [['horizontal', 'logo-horizontal'], ['stacked', 'logo-stacked']]) {
  for (const [suffix, color] of [['', C.ink], ['-dark', C.text]]) {
    const body = suffix ? art(C.paper, C.mark) : markBody
    // Horizontal: the square is exactly the cap height (top on the I's top,
    // bottom on the baseline), so it reads as the first letter of the word.
    // Stacked keeps a large mark over a smaller word.
    const l = lockup({ mark: { body, w: SQ, h: SQ }, font, name: 'Inlay', layout, color, tracking: -0.02, ...HORIZ(layout) })
    write(out(`${name}${suffix}.svg`), svg({ w: l.w, h: l.h, title: 'Inlay', body: l.body }))
  }
  const m = lockup({ mark: { body: mono, w: SQ, h: SQ }, font, name: 'Inlay', layout, color: '#000', tracking: -0.02, ...HORIZ(layout) })
  write(out(`${name}-mono.svg`), svg({ w: m.w, h: m.h, title: 'Inlay', body: m.body }))
}

const { alt: PORTFOLIO_ALT } = await import('./portfolio/draw.mjs')
write(out('brand.json'), JSON.stringify({
  name: 'Inlay',
  tagline: 'Trace images into vector shapes that fit together.',
  about: 'Inlay turns logos, illustrations, line art and pixel art into SVG. Every edge between two colors is traced once and shared by both shapes, so they fit together exactly, like inlaid wood: no gaps, no slivers, no partial overlaps. Shapes side by side share one line, and fine details sit whole on the shape beneath them.\n\nIt runs in the browser, keeps images on the device, and is free and open source, as an app and as the inlaytrace package.',
  construction: 'A square with a quarter-disc set into its corner: the disc’s radius is 9/16 of the side and its centre is the square’s corner, so the two pieces share one true arc.',
  colors: [
    { name: 'Ink', usage: 'Text and the wordmark.', hex: C.ink, role: 'primary' },
    { name: 'Mat', usage: 'The mark, dark panels and the app icon.', hex: C.mat, role: 'mat' },
    { name: 'Mark', usage: 'The inlaid piece and small highlights only; never for text on white.', hex: C.mark, role: 'accent' },
    { name: 'Paper', usage: 'Backgrounds, and the mark on dark grounds.', hex: C.paper, role: 'paper' },
    { name: 'Green', usage: 'Links and secondary accents.', hex: C.green, role: 'link' },
    { name: 'Night', usage: 'Dark-mode backgrounds.', hex: C.night, role: 'dark' },
  ],
  type: { display: { family: 'Archivo', weight: 700 }, text: { family: 'Archivo', weight: 400 } },
  logos: {
    mark: { file: 'mark.svg', dark: 'mark-dark.svg', black: 'mark-mono.svg', minWidth: 16 },
    horizontal: { file: 'logo-horizontal.svg', dark: 'logo-horizontal-dark.svg', black: 'logo-horizontal-mono.svg', minWidth: 120 },
    stacked: { file: 'logo-stacked.svg', dark: 'logo-stacked-dark.svg', black: 'logo-stacked-mono.svg', minWidth: 64 },
  },
  // Full bleed: the square is the icon. Platforms round or mask the corners.
  icon: { file: 'mark.svg', background: C.mat, scale: 1, maskableScale: 1, favicon: 'favicon.svg', themeColor: C.paper },
  website: 'inlaytrace.com',
  // Placeholder person for the email signature and business card templates.
  contact: { name: 'Your Name', role: 'Role', email: 'you@inlaytrace.com' },
  // Templates sit on the mat green; the email logo is served by the site (apps/site/public/brand/).
  templates: { background: C.mat, email: { logoUrl: 'https://inlaytrace.com/brand/email-logo.png' } },
  // Every part of the kit (brand-kit 1.7+); edit the list to make fewer.
  exports: 'all',
  // The website palette grows from the green the site already uses for buttons and links
  // (Ink, the primary, is near-black and would give a grey brand scale).
  palette: { brand: C.green },
  // The direction the logo was locked under, so a later refresh starts from it.
  direction: { words: ['precise', 'calm', 'crafted'], pairs: { tone: 'serious', era: 'modern', volume: 'quiet', finish: 'between' }, lives: 'web', weirdness: 2 },
  // The brand's own LICENSE and TRADEMARKS.md (brand-kit 1.6+): the name and logos are not MIT.
  legal: { owner: 'Matt Black', contact: 'hello@inlaytrace.com', codeLicense: 'MIT' },
  // Case-study and Ko-fi art (brand-kit 1.8+), drawn by portfolio/draw.mjs.
  portfolio: { cover: 'portfolio/cover.svg', mobile: 'portfolio/cover-mobile.svg', alt: PORTFOLIO_ALT, background: C.mat },
  clearSpace: 0.25,
  pngWidths: [512, 1024],
  out: 'kit',
}, null, 2) + '\n')
