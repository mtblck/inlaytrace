/**
 * An opened SVG's own picture, made safe to keep around as a file.
 *
 * The shapes are read as data (svgImport.ts), but the original is still drawn
 * as the "before" picture and for the eyedropper, from a blob: URL on the
 * app's own origin. Drawn as an image, a browser runs nothing in it and loads
 * nothing else. Opened on its own (Open image in new tab), it's a document
 * that runs on the app's origin, and only the CSP the blob inherits holds it
 * back, which not every browser applies. So the picture is this copy: no
 * scripts, event handlers, embedded HTML or plugins, no animation that could
 * set a link or a handler, and no link, image, font or style sheet from
 * anywhere but the file itself (`#id`) or a `data:` image. What draws is kept.
 */

const SVG = 'http://www.w3.org/2000/svg'
/** Elements that run code, embed a page, or load one. */
const DROP = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'handler', 'listener', 'audio', 'video', 'canvas', 'discard'])
/** Animations, which can set any attribute: dropped when they aim at a link, a handler or a style. */
const ANIMATIONS = new Set(['set', 'animate', 'animatetransform', 'animatemotion', 'animatecolor'])
/** A reference this file may keep: to itself, or an image or font written into it. */
const SAFE_URL = /^(#|data:(image\/(png|jpe?g|gif|webp|avif|bmp)|font\/[\w.+-]+|application\/(x-)?font-[\w.+-]+)[;,])/i
/** url(...) in CSS, so outside ones can go. */
const CSS_URL = /url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi
/** What reaches out with no url(): an @import, or image-set() with plain strings. */
const CSS_REACH = /@import|image-set\(/i

/** CSS as a browser reads it, in one pass: escapes (`u\72l(`) decoded, line continuations joined. */
const decodeCss = (css: string) =>
  css.replace(/\\(?:\r?\n|([0-9a-f]{1,6})\s?|([\s\S]))/gi, (_, hex?: string, ch?: string) =>
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff) || 0xfffd) : (ch ?? ''),
  )
const reachesOut = (css: string) => CSS_REACH.test(css) || [...css.matchAll(CSS_URL)].some((m) => !SAFE_URL.test(m[2].trim()))
const dropOutside = (css: string) => css.replace(CSS_URL, (whole, _q, ref: string) => (SAFE_URL.test(ref.trim()) ? whole : 'none'))

/**
 * CSS with nothing that loads from outside the file. Written as files are, it
 * comes back as it was, less the outside url()s. One that still reaches out
 * once decoded (escapes, image-set, @import) is only ever a trick: it comes
 * back decoded, with no backslashes left to decode again, and cleaned.
 */
function cleanCss(css: string): string {
  const plain = dropOutside(css)
  if (!reachesOut(decodeCss(plain))) return plain
  const flat = dropOutside(decodeCss(css).replace(/\\/g, ''))
    .replace(/@import[^;]*;?/gi, '')
    .replace(/(-webkit-)?image-set\(/gi, 'none(')
  return reachesOut(flat) ? '' : flat
}

/** The SVG's text with everything that could run or reach out taken out; unreadable text comes back empty. */
export function cleanSvg(text: string): string {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return ''
  // Entities and processing instructions (an xml-stylesheet) go with everything outside the root.
  for (const node of Array.from(doc.childNodes)) if (node !== root) doc.removeChild(node)

  const walk = (el: Element) => {
    for (const kid of Array.from(el.children)) {
      const name = kid.localName.toLowerCase()
      // Anything outside SVG's own vocabulary (XHTML, MathML) is left out with what it holds,
      // except foreign namespaces editors use for metadata, which draw nothing.
      const foreign = kid.namespaceURI !== SVG && !!kid.namespaceURI && /\/(xhtml|MathML)$/i.test(kid.namespaceURI)
      if (DROP.has(name) || foreign) {
        kid.remove()
        continue
      }
      if (ANIMATIONS.has(name)) {
        const target = (kid.getAttribute('attributeName') ?? '').trim().toLowerCase()
        if (!target || /(^|:)href$|^on|^style$/.test(target)) {
          kid.remove()
          continue
        }
      }
      clean(kid)
      walk(kid)
    }
  }
  const clean = (el: Element) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.localName.toLowerCase()
      if (name.startsWith('on')) el.removeAttributeNode(attr)
      else if (name === 'href' || name === 'src') {
        if (!SAFE_URL.test(attr.value.trim())) el.removeAttributeNode(attr)
      } else if (name === 'style' || /url\(|\\/i.test(attr.value)) el.setAttribute(attr.name, cleanCss(attr.value))
    }
    if (el.localName === 'style') el.textContent = cleanCss(el.textContent ?? '')
  }
  clean(root)
  walk(root)
  return new XMLSerializer().serializeToString(doc)
}
