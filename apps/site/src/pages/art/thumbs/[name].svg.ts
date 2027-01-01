/**
 * The header menu's two drawn thumbnails (components/NavThumb.astro) as image
 * files, so the menu's HTML, on every page, stays small and they load only when
 * the Make panel opens: /art/thumbs/sticker.svg (a close-up of the skater's
 * head inside her cut line) and /art/thumbs/blurry.svg (the soft photo and its trace, split).
 */
import type { APIRoute } from 'astro'
import art from '../../../data/art.json'

const paths = (list: { d: string; fill: string }[]) => list.map((p) => `<path d="${p.d}" fill="${p.fill}"/>`).join('')

function sticker(): string {
  const s = art.sticker
  // A close-up of her head, with the cut line round it: at 64 px the whole skater is too small to read.
  const view = '328 -12 205 205'
  const line = s.cutLine ? `<path d="${s.cutLine}" fill="none" stroke="#ec008c" stroke-width="1" vector-effect="non-scaling-stroke"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}"><path d="${s.backing.d}" fill="${s.backing.fill}"/>${paths(s.art)}${line}</svg>`
}

function blurry(): string {
  const t = art.softDeblurred
  const { width: w, height: h } = t
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><clipPath id="l"><rect width="${w / 2}" height="${h}"/></clipPath><clipPath id="r"><rect x="${w / 2}" width="${w / 2}" height="${h}"/></clipPath></defs>` +
    `<image href="${art.softJpeg}" width="${w}" height="${h}" clip-path="url(#l)"/><g clip-path="url(#r)">${paths(t.paths)}</g>` +
    `<rect x="${w / 2 - 2}" width="4" height="${h}" fill="#16201c"/></svg>`
  )
}

const THUMBS: Record<string, () => string> = { sticker, blurry }

export function getStaticPaths() {
  return Object.keys(THUMBS).map((name) => ({ params: { name } }))
}

export const GET: APIRoute = ({ params }) => new Response(THUMBS[params.name!](), { headers: { 'Content-Type': 'image/svg+xml' } })
