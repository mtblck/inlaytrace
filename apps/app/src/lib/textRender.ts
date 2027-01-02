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

/** The text's outlines as path data, in the drawing's units, and the characters the font doesn't have. */
export function renderText(paper: typeof PaperNS, font: Font, t: Omit<TextInfo, 'of'>): { d: string; missing: string[] } {
  const missing = new Set<string>()
  const scale = t.size / font.unitsPerEm
  const gap = (t.spacing / 100) * t.size
  const [a, b, c, e, x0, y0] = t.at
  const out: string[] = []
  // Composed, so an accent typed apart from its letter finds the font's accented one.
  t.words.normalize('NFC').split('\n').forEach((line, row) => {
    const commands: PathCommand[] = []
    let x = 0
    let prev: ReturnType<Font['charToGlyph']> | null = null
    for (const ch of line) {
      const g = font.charToGlyph(ch)
      if (!g.index) {
        if (ch.trim()) missing.add(ch)
        continue
      }
      if (prev) x += font.getKerningValue(prev, g) * scale + gap
      commands.push(...g.getPath(x, 0, t.size).commands)
      x += (g.advanceWidth ?? 0) * scale
      prev = g
    }
    const dx = t.align === 'left' ? 0 : t.align === 'center' ? -x / 2 : -x
    const dy = row * t.leading * t.size
    const at = (px: number, py: number) => `${a * (px + dx) + c * (py + dy) + x0} ${b * (px + dx) + e * (py + dy) + y0}`
    for (const k of commands) out.push(k.type === 'Z' ? 'Z' : k.type === 'Q' ? `Q${at(k.x1, k.y1)} ${at(k.x, k.y)}` : k.type === 'C' ? `C${at(k.x1, k.y1)} ${at(k.x2, k.y2)} ${at(k.x, k.y)}` : `${k.type}${at(k.x, k.y)}`)
  })
  if (!out.length) return { d: '', missing: [...missing] }
  const s = scopeFor(paper)
  const letters = new s.CompoundPath({ pathData: out.join(''), insert: false })
  const welded = letters.unite(undefined as never, { insert: false }) as InstanceType<typeof PaperNS.PathItem>
  return { d: serializePath(parsePath(welded.pathData)), missing: [...missing] }
}
