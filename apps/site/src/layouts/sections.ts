/**
 * A text page's sections: each h2 in its rendered HTML gets an id from its
 * words, for the page's "On this page" list and for links (LegalPage.astro,
 * ArticlePage.astro).
 */
export type Section = { id: string; label: string }

const slug = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/'|&#39;|’/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The HTML with an id on every plain `<h2>`, and the sections in order. */
export function withSections(html: string): { body: string; sections: Section[] } {
  const sections: Section[] = []
  const body = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner: string) => {
    const id = slug(inner)
    sections.push({ id, label: inner.replace(/<[^>]+>/g, '') })
    return `<h2 id="${id}">${inner}</h2>`
  })
  return { body, sections }
}
