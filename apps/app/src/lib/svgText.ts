/** Whether pasted text is SVG code: an `<svg` tag after any XML declaration, comments and doctype. */
export function isSvgText(text: string): boolean {
  let t = text.trimStart()
  // Walked, not matched with one regular expression, which backtracks badly on many comments.
  for (let n = 0; n < 100; n++) {
    const close = t.startsWith('<?') ? '?>' : t.startsWith('<!--') ? '-->' : /^<!doctype/i.test(t) ? '>' : null
    if (!close) break
    const end = t.indexOf(close, 2)
    if (end < 0) return false
    t = t.slice(end + close.length).trimStart()
  }
  return /^<svg[\s>]/i.test(t)
}
