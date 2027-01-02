/**
 * Sets text in one of the app's fonts (public/models/fonts/, the ones
 * Recognize text matches against) and gives its letters' outlines. Loaded with
 * the Text tool, and one font at a time.
 *
 * Letters that overlap, as a script font's do and some fonts' own strokes, are
 * welded into one outline, so a cutting machine doesn't cut through the joins.
 */
import { parse, type Font, type PathCommand } from 'opentype.js'
import type PaperNS from 'paper/dist/paper-core'
import { scopeFor } from './mirror'
import { parsePath, serializePath } from './pathdata'
import { baselineOf } from './textPath'
import type { TextInfo } from './textShape'

export type FontKind = 'sans' | 'display' | 'serif' | 'script' | 'mono'
export type FontFamily = { family: string; kind: FontKind; styles: { id: string; weight: number }[] }

const BASE = `${import.meta.env.BASE_URL}models/fonts/`

/** Fetched once; one that fails is tried again the next time it's asked for. */
const kept = new Map<string, Promise<unknown>>()
function once<T>(file: string, read: (r: Response) => Promise<T>): Promise<T> {
  let p = kept.get(file) as Promise<T> | undefined
  if (!p) {
    p = fetch(BASE + file).then((r) => {
      if (!r.ok) throw new Error(String(r.status))
      return read(r)
    })
    kept.set(file, p)
    p.catch(() => kept.delete(file))
  }
  return p
}

/** The fonts there are, by family, each with its weights. */
export const fontFamilies = () =>
  once('index.json', async (r) => {
    const { styles } = (await r.json()) as { styles: { id: string; family: string; weight: number; kind: FontKind }[] }
    const out = new Map<string, FontFamily>()
    for (const { id, family, weight, kind } of styles) {
      const f = out.get(family) ?? { family, kind, styles: [] }
      f.styles.push({ id, weight })
      out.set(family, f)
    }
    return [...out.values()].sort((a, b) => a.family.localeCompare(b.family))
  })

export const loadFont = (id: string) => once(`${id}.woff`, async (r) => parse(await r.arrayBuffer()))

/** The text's outlines as path data, in the drawing's units, the characters the font doesn't have, and how many letters had no room round their line. */
export function renderText(paper: typeof PaperNS, font: Font, t: Omit<TextInfo, 'of'>): { d: string; missing: string[]; left?: number } {
  const missing = new Set<string>()
  const scale = t.size / font.unitsPerEm
  const gap = (t.spacing / 100) * t.size
  const [a, b, c, e, x0, y0] = t.at
  const out: string[] = []
  const line = t.along ? baselineOf(t.along) : null
  if (t.along && !line) return { d: '', missing: [] }
  let left = 0
  // Composed, so an accent typed apart from its letter finds the font's accented one.
  t.words.normalize('NFC').split('\n').forEach((words, row) => {
    /** Each letter, drawn from its own start: where that is along the words, and how wide it is. */
    let letters: { commands: PathCommand[]; x: number; w: number }[] = []
    let x = 0
    let prev: ReturnType<Font['charToGlyph']> | null = null
    for (const ch of words) {
      const g = font.charToGlyph(ch)
      if (!g.index) {
        if (ch.trim()) missing.add(ch)
        continue
      }
      if (prev) x += font.getKerningValue(prev, g) * scale + gap
      const w = (g.advanceWidth ?? 0) * scale
      letters.push({ commands: g.getPath(0, 0, t.size).commands, x, w })
      x += w
      prev = g
    }
    if (line?.closed) {
      // Round a shape, what doesn't fit would run into the start.
      const fits = letters.filter((l) => l.x + l.w <= line.length + 1e-6)
      left += letters.filter((l) => l.commands.length && !fits.includes(l)).length
      if (fits.length < letters.length) x = fits.length ? fits[fits.length - 1].x + fits[fits.length - 1].w : 0
      letters = fits
    }
    const dx = t.align === 'left' ? 0 : t.align === 'center' ? -x / 2 : -x
    const dy = row * t.leading * t.size
    for (const l of letters) {
      const on = line?.stand(line.start + dx + l.x + l.w / 2, l.w)
      const at = (px: number, py: number) => {
        let [u, v] = [px + l.x + dx, py + dy]
        if (on && t.along) {
          const [along, up] = [px - l.w / 2, t.along.off - v]
          ;[u, v] = [on.p.x + on.t.x * along + on.n.x * up, on.p.y + on.t.y * along + on.n.y * up]
        }
        return `${a * u + c * v + x0} ${b * u + e * v + y0}`
      }
      for (const k of l.commands) out.push(k.type === 'Z' ? 'Z' : k.type === 'Q' ? `Q${at(k.x1, k.y1)} ${at(k.x, k.y)}` : k.type === 'C' ? `C${at(k.x1, k.y1)} ${at(k.x2, k.y2)} ${at(k.x, k.y)}` : `${k.type}${at(k.x, k.y)}`)
    }
  })
  const rest = { missing: [...missing], ...(left ? { left } : {}) }
  if (!out.length) return { d: '', ...rest }
  const s = scopeFor(paper)
  const letters = new s.CompoundPath({ pathData: out.join(''), insert: false })
  const welded = letters.unite(undefined as never, { insert: false }) as InstanceType<typeof PaperNS.PathItem>
  return { d: serializePath(parsePath(welded.pathData)), ...rest }
}
