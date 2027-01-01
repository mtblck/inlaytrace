/**
 * A text page's sections: each h2 in its rendered HTML gets an id from its
 * words, for the page's "On this page" list and for links (LegalPage.astro,
 * ArticlePage.astro).
 */
export type Section = { id: string; label: string }

/** The heading's words without its tags, stripped until none are left (a tag can't hide inside another). */
function plain(html: string): string {
  let text = html
  for (let before = ''; before !== text; ) {
    before = text
    text = text.replace(/<[^>]*>?/g, '')
  }
  return text
}

const slug = (s: string) =>
  plain(s)
    .replace(/'|&#39;|’/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The HTML with an id on every plain `<h2>`, and the sections in order. */
export function withSections(html: string): { body: string; sections: Section[] } {
  const sections: Section[] = []
  const body = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner: string) => {
    const id = slug(inner)
    sections.push({ id, label: plain(inner) })
    return `<h2 id="${id}">${inner}</h2>`
  })
  return { body, sections }
}
