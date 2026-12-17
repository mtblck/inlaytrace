/**
 * Recognise text, after OCR: pick the closest of our fonts for each block of
 * text and redraw its words as outlined glyphs, so text comes out as type
 * rather than traced blobs.
 *
 * OCR has already said what the letters are, so instead of classifying the
 * font cold, every candidate draws the same words, scaled onto the word's
 * ink, and the one whose ink overlaps best wins (soft IoU). The same pass
 * gives the size and the position. On 60 images of known fonts, against all
 * the bundled styles, this picked the right family 57 times and the weight 54,
 * with sizes within about 1%. On shrunk JPEGs (a 70-family trial) it held at
 * 18 px and up, 31 of 36, but got under half right below that. A block that matches no font well enough stays
 * traced, which also screens out OCR's misreads of artwork.
 *
 * Pure (no DOM): the AI worker runs it, and tests run it in Node.
 */
import type { Font, PathCommand } from 'opentype.js'
import { rasterize } from './raster'

export type Box = { x0: number; y0: number; x1: number; y1: number }
export type OcrWord = { text: string; conf: number; box: Box }
export type OcrLine = { words: OcrWord[] }
export type FontStyle = { id: string; family: string; weight: number; font: Font }
/** One line of recognised text, outlined. Coordinates are the image's pixels. */
export type TextRun = {
  text: string
  family: string
  weight: number
  /** Font size in pixels. */
  size: number
  fill: string
  /** The glyph outlines, one subpath per contour. */
  d: string
  /** How well the font's ink matched the image's, 0–1. */
  score: number
  /** The words' boxes, which paintOut fills with their background; one on artwork carries its `ink`, and only pixels of that colour are painted out, each with the picture's colour nearest it. */
  boxes: (Box & { bg: [number, number, number, number]; ink?: [number, number, number] })[]
}

/** Words OCR read with less confidence than this (0–100) are left to the tracer. */
const MIN_CONFIDENCE = 30
/** A block whose best font overlaps the image's ink less than this stays traced. */
export const MIN_SCORE = 0.5
/** Words are compared at most this tall: bigger only costs time. */
const MAX_HEIGHT = 40
/** On a background that isn't flat, a pixel is ink from this near the ink's colour (0 the background's, 1 the ink's). */
const BUSY_INK = 0.5
/** …and a row of a word in capitals belongs to it from this share of its fullest row's ink. */
const CAPS_ROW = 0.3
/** …and the rows above, holding a taller first letter's top alone, when the topmost of them is this inked across that letter (a capital's top: a serif, a bar, two stems). */
const LEAD_TOP = 0.3
/** A word on artwork is redrawn only when OCR read it with at least this confidence (0–100). */
const BUSY_CONFIDENCE = 80
/** A word under this tall (image pixels of ink) is small: in a block that matched, it passes from SMALL_SCORE. */
const SMALL_WORD = 16
const SMALL_SCORE = 0.4
/** In a line that matches as a whole, a word passes from this much under its own mark. */
const LINE_SLACK = 0.1
/** …and a block of nothing but small words matches from this. */
const SMALL_BLOCK = 0.45
/** A word whose box is under this tall (image pixels) is measured enlarged to about this, */
const FINE_BELOW = 20
/** by this at most. */
const FINE_MOST = 3
/** Words this short (in compared pixels) say too little about the font to judge it. */
const MIN_HEIGHT = 6
/** Words per block the font is judged on (the longest). */
const JUDGED_WORDS = 4
/** Fonts kept after the first, quick pass, for the finer second one. */
const SHORTLIST = 30
/** A font whose letters' proportions are off by more than this (log ratio) isn't drawn at all. */
const ASPECT_SLACK = 0.15
/** Scale nudges tried around the ink-box fit in the second pass. */
const NUDGES = [0.96, 0.98, 1, 1.02, 1.04]
/** Sideways shifts (compared pixels) tried for each word at its line's size: its ink box can miss a faint end. */
const SLIDES = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2]

/**
 * Tesseract's TSV output as lines of words. Columns: level, page, block,
 * paragraph, line, word, left, top, width, height, confidence, text; level 5
 * rows are words.
 */
export function linesFromTsv(tsv: string, scale = 1): OcrLine[] {
  const lines = new Map<string, OcrLine>()
  for (const row of tsv.split('\n')) {
    const c = row.split('\t')
    if (c[0] !== '5' || c.length < 12) continue
    const text = c.slice(11).join('\t').trim()
    const conf = Number(c[10])
    if (!text || conf < MIN_CONFIDENCE || !/[A-Za-z0-9]/.test(text)) continue
    const [left, top, w, h] = c.slice(6, 10).map(Number)
    const key = c.slice(1, 5).join('.')
    if (!lines.has(key)) lines.set(key, { words: [] })
    lines.get(key)!.words.push({
      text,
      conf,
      box: { x0: Math.floor(left / scale), y0: Math.floor(top / scale), x1: Math.ceil((left + w) / scale), y1: Math.ceil((top + h) / scale) },
    })
  }
  return [...lines.values()]
}

type Rgba = [number, number, number, number]

/** A word measured off the image, at compared size (`k` image pixels a pixel). */
type Measured = OcrWord & {
  /** The word's box with a margin, in image pixels: what gets painted out. */
  crop: Box
  x: number
  y: number
  w: number
  h: number
  k: number
  cover: Float32Array
  ink: Box
  area: number
  colour: [number, number, number]
  bg: Rgba
  /** The background around the word is one colour, so painting the word out leaves no mark. */
  flat: boolean
  /** Measured on a copy of its crop enlarged this many times (1: as it is). */
  up: number
  /** Set in small capitals: the letters from `from` on are capitals drawn `ratio` as tall. */
  low?: Low
}

/** Small capitals: the letters from `from` on (0, or 1 after a full capital) are drawn `ratio` as tall. */
type Low = { from: number; ratio: number }

/** Over white, so transparent pixels read as paper rather than black. */
function rgbAt(rgba: ArrayLike<number>, i: number): [number, number, number] {
  const a = rgba[i + 3] / 255
  return [rgba[i] * a + 255 * (1 - a), rgba[i + 1] * a + 255 * (1 - a), rgba[i + 2] * a + 255 * (1 - a)]
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** The offsets into RGBA of a box's border pixels. */
function edge(width: number, b: Box) {
  const out: number[] = []
  for (let x = b.x0; x < b.x1; x++) out.push((b.y0 * width + x) * 4, ((b.y1 - 1) * width + x) * 4)
  for (let y = b.y0 + 1; y < b.y1 - 1; y++) out.push((y * width + b.x0) * 4, (y * width + b.x1 - 1) * 4)
  return out
}

/** The median colour, alpha included, of a box's border. */
function edgeColour(rgba: ArrayLike<number>, width: number, height: number, b: Box): Rgba {
  const ring = edge(width, { x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(width, b.x1), y1: Math.min(height, b.y1) })
  return [0, 1, 2, 3].map((c) => median(ring.map((i) => rgba[i + c]))) as Rgba
}

function measure(rgba: ArrayLike<number>, width: number, height: number, word: OcrWord): Measured | null {
  const pad = Math.max(2, Math.round((word.box.y1 - word.box.y0) * 0.08))
  const x = Math.max(0, word.box.x0 - pad)
  const y = Math.max(0, word.box.y0 - pad)
  const W = Math.min(width, word.box.x1 + pad) - x
  const H = Math.min(height, word.box.y1 + pad) - y
  if (W < 3 || H < 3) return null
  const bg = edgeColour(rgba, width, height, { x0: x, y0: y, x1: x + W, y1: y + H })
  // Small text is measured enlarged: at its own size a letter's edge, and so its height and the font's size, is known to a pixel in six.
  const up = H < FINE_BELOW ? Math.min(FINE_MOST, Math.ceil(FINE_BELOW / H)) : 1
  const crop = { x0: x, y0: y, x1: x + W, y1: y + H }
  if (up > 1) {
    rgba = enlarged(rgba, width, x, y, W, H, up)
    width = W * up
    return measured(rgba, width, 0, 0, W * up, H * up, word, crop, bg, up)
  }
  return measured(rgba, width, x, y, W, H, word, crop, bg, 1)
}

/** A `W` × `H` piece of `rgba` at (`x`, `y`), `up` times the size, smoothly (bilinear). */
function enlarged(rgba: ArrayLike<number>, width: number, x: number, y: number, W: number, H: number, up: number) {
  const out = new Float32Array(W * up * H * up * 4)
  for (let j = 0; j < H * up; j++) {
    const fy = Math.min(H - 1, Math.max(0, (j + 0.5) / up - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(H - 1, y0 + 1)
    for (let i = 0; i < W * up; i++) {
      const fx = Math.min(W - 1, Math.max(0, (i + 0.5) / up - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(W - 1, x0 + 1)
      for (let c = 0; c < 4; c++) {
        const at = (yy: number, xx: number) => rgba[((y + yy) * width + x + xx) * 4 + c]
        const top = at(y0, x0) + (at(y0, x1) - at(y0, x0)) * (fx - x0)
        const low = at(y1, x0) + (at(y1, x1) - at(y1, x0)) * (fx - x0)
        out[(j * W * up + i) * 4 + c] = top + (low - top) * (fy - y0)
      }
    }
  }
  return out
}

/** `word` measured off the `W` × `H` piece of `rgba` at (`x`, `y`), which is its `crop` of the image `up` times the size. */
function measured(rgba: ArrayLike<number>, width: number, x: number, y: number, W: number, H: number, word: OcrWord, crop: Box, bg: Rgba, up: number): Measured | null {
  // The background: the median of the box's edge.
  const ring = edge(width, { x0: x, y0: y, x1: x + W, y1: y + H })
  const ringRgb = ring.map((i) => rgbAt(rgba, i))
  const bgRgb = [0, 1, 2].map((c) => median(ringRgb.map((p) => p[c]))) as [number, number, number]
  const flat = ringRgb.filter((p) => dist(p, bgRgb) < 24).length >= 0.9 * ringRgb.length
  // Distance from the background, and the ink's colour from the strongest pixels.
  const d = new Float32Array(W * H)
  let max = 0
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const v = dist(rgbAt(rgba, ((y + j) * width + x + i) * 4), bgRgb)
      d[j * W + i] = v
      if (v > max) max = v
    }
  if (max < 40) return null
  const strong: [number, number, number][] = []
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (d[j * W + i] > 0.9 * max) strong.push(rgbAt(rgba, ((y + j) * width + x + i) * 4))
  const colour = [0, 1, 2].map((c) => strong.reduce((s, p) => s + p[c], 0) / strong.length) as [number, number, number]
  const full = dist(colour, bgRgb) || 1
  // Soft coverage, at compared size.
  const k = up > 1 ? 1 : Math.max(1, Math.ceil(H / MAX_HEIGHT))
  const w = Math.ceil(W / k)
  const h = Math.ceil(H / k)
  const cover = new Float32Array(w * h)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      // On artwork, how near the ink's own colour, from halfway: the picture behind the letters is no flat ground to measure from.
      const near = flat ? Math.min(1, d[j * W + i] / full) : Math.max(0, 1 - dist(rgbAt(rgba, ((y + j) * width + x + i) * 4), colour) / full)
      const v = flat ? near : near < BUSY_INK ? 0 : near
      cover[Math.floor(j / k) * w + Math.floor(i / k)] += (v < 0.12 ? 0 : v) / (k * k)
    }
  // The ink's box at half coverage, where an anti-aliased edge really is.
  const ink = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 }
  let area = 0
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const v = cover[j * w + i]
      area += v
      if (v <= 0.5) continue
      ink.x0 = Math.min(ink.x0, i)
      ink.y0 = Math.min(ink.y0, j)
      ink.x1 = Math.max(ink.x1, i + 1)
      ink.y1 = Math.max(ink.y1, j + 1)
    }
  if (ink.x1 < 0) return null
  // Capitals on artwork: every row from their tops to the baseline is well inked, so a row with little ink above or
  // below is the picture's (a streak of rain crossing the word), not the word's.
  if (!flat && /^[A-Z0-9.,!?&'-]+$/.test(word.text)) {
    const rows = Array.from({ length: h }, (_, j) => {
      let sum = 0
      for (let i = 0; i < w; i++) sum += cover[j * w + i]
      return sum
    })
    const least = CAPS_ROW * Math.max(...rows)
    const top = ink.y0
    while (ink.y1 - ink.y0 > 1 && rows[ink.y0] < least) ink.y0++
    while (ink.y1 - ink.y0 > 1 && rows[ink.y1 - 1] < least) ink.y1--
    // Across, only what those rows hold: the streak's ends reach past the word's.
    const across = () => {
      let x0 = w
      let x1 = -1
      for (let j = ink.y0; j < ink.y1; j++)
        for (let i = 0; i < w; i++)
          if (cover[j * w + i] > 0.5) {
            x0 = Math.min(x0, i)
            x1 = Math.max(x1, i + 1)
          }
      if (x1 > x0) {
        ink.x0 = x0
        ink.x1 = x1
      }
    }
    across()
    // Small capitals after a full one: the rows above them hold the first letter's top alone. They are the word's
    // where the first letter's own width is as inked as it is lower down.
    const lead = Math.min(w, ink.x0 + (ink.y1 - top))
    const first = (j: number) => {
      let sum = 0
      for (let i = ink.x0; i < lead; i++) sum += cover[j * w + i]
      return sum
    }
    let fullest = 0
    for (let j = ink.y0; j < ink.y1; j++) fullest = Math.max(fullest, first(j))
    let y0 = ink.y0
    while (fullest > 0 && y0 > top && first(y0 - 1) >= CAPS_ROW * fullest) y0--
    if (fullest > 0 && y0 < ink.y0 && first(y0) >= LEAD_TOP * fullest) {
      ink.y0 = y0
      across()
    }
  }
  return { ...word, crop, x: crop.x0, y: crop.y0, w, h, k: k / up, up, cover, ink, area: area / (up * up), colour, bg, flat }
}

// ---- Fonts --------------------------------------------------------------------------

type Laid = { commands: PathCommand[]; box: Box }
/** Laid-out words, kept for one matchText call (hundreds of styles × the words judged). */
let laidOut = new WeakMap<FontStyle, Map<string, Laid>>()

/**
 * `text` in `style` at 1000 px from the origin, with its ink box, `track` more (1000ths of the size) between letters. Characters,
 * advances and kerning only: opentype.js can't read some fonts' substitution
 * tables, and matching doesn't need ligatures.
 */
function layout(style: FontStyle, text: string, track = 0, low?: Low): Laid {
  let cache = laidOut.get(style)
  if (!cache) laidOut.set(style, (cache = new Map()))
  const key = track || low ? `${text}\n${track}\n${low ? `${low.from} ${low.ratio}` : ''}` : text
  let laid = cache.get(key)
  if (laid) return laid
  const { font } = style
  const scale = 1000 / font.unitsPerEm
  const commands: PathCommand[] = []
  let x = 0
  let prev = null
  let at = 0
  for (const ch of text) {
    const g = font.charToGlyph(ch)
    // A small capital is the capital, smaller: few of our fonts carry drawn ones, and at the sizes small capitals are set the difference is under a pixel.
    const by = low && at++ >= low.from ? low.ratio : 1
    if (prev) x += font.getKerningValue(prev, g) * scale * by + track
    commands.push(...g.getPath(x, 0, 1000 * by).commands)
    x += (g.advanceWidth ?? 0) * scale * by
    prev = g
  }
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const c of commands)
    if (c.type !== 'Z') {
      // The curve's control points bound it, near enough for a glyph.
      for (const [px, py] of c.type === 'C' ? [[c.x1, c.y1], [c.x2, c.y2], [c.x, c.y]] : c.type === 'Q' ? [[c.x1, c.y1], [c.x, c.y]] : [[c.x, c.y]]) {
        box.x0 = Math.min(box.x0, px)
        box.y0 = Math.min(box.y0, py)
        box.x1 = Math.max(box.x1, px)
        box.y1 = Math.max(box.y1, py)
      }
    }
  laid = { commands, box }
  cache.set(key, laid)
  return laid
}

function moved(commands: PathCommand[], s: number, dx: number, dy: number): PathCommand[] {
  return commands.map((c) => {
    if (c.type === 'Z') return c
    if (c.type === 'Q') return { type: 'Q', x1: c.x1 * s + dx, y1: c.y1 * s + dy, x: c.x * s + dx, y: c.y * s + dy }
    if (c.type === 'C') return { type: 'C', x1: c.x1 * s + dx, y1: c.y1 * s + dy, x2: c.x2 * s + dx, y2: c.y2 * s + dy, x: c.x * s + dx, y: c.y * s + dy }
    return { type: c.type, x: c.x * s + dx, y: c.y * s + dy }
  })
}

const covers = (style: FontStyle, text: string) => [...text].every((ch) => ch === ' ' || style.font.charToGlyphIndex(ch) > 0)

/** `word` drawn in `style`, scaled (times `nudge`) and centred onto its ink box: scale, offsets, overlap. */
function fit(style: FontStyle, word: Measured, nudge: number, track = 0) {
  const { commands, box } = layout(style, word.text, track, word.low)
  const s = ((word.ink.y1 - word.ink.y0) / (box.y1 - box.y0)) * nudge
  const dx = (word.ink.x0 + word.ink.x1) / 2 - ((box.x0 + box.x1) / 2) * s
  const dy = (word.ink.y0 + word.ink.y1) / 2 - ((box.y0 + box.y1) / 2) * s
  return { s, dx, dy, iou: overlap(word, moved(commands, s, dx, dy)) }
}

/** Coverage `W` × `H`, `up` times the size, as `enlarged` spreads the image (bilinear). */
function spread(cover: Float32Array, W: number, H: number, up: number) {
  const out = new Float32Array(W * up * H * up)
  for (let j = 0; j < H * up; j++) {
    const fy = Math.min(H - 1, Math.max(0, (j + 0.5) / up - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(H - 1, y0 + 1)
    for (let i = 0; i < W * up; i++) {
      const fx = Math.min(W - 1, Math.max(0, (i + 0.5) / up - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(W - 1, x0 + 1)
      const top = cover[y0 * W + x0] + (cover[y0 * W + x1] - cover[y0 * W + x0]) * (fx - x0)
      const low = cover[y1 * W + x0] + (cover[y1 * W + x1] - cover[y1 * W + x0]) * (fx - x0)
      out[j * W * up + i] = top + (low - top) * (fy - y0)
    }
  }
  return out
}

/** Soft IoU of `commands`, drawn at compared size, with the word's ink. */
function overlap(word: Measured, commands: PathCommand[], columns = word.w) {
  // An enlarged word's ink was sampled at the image's pixels and then spread between them, so the font's is too:
  // drawn sharp at the enlarged size it would read thinner than the same letters in the image, and a bolder weight would win.
  const drawn = word.up > 1 ? spread(rasterize(moved(commands, 1 / word.up, 0, 0), word.w / word.up, word.h / word.up), word.w / word.up, word.h / word.up, word.up) : rasterize(commands, word.w, word.h)
  let both = 0
  let either = 0
  for (let i = 0; i < drawn.length; i++) {
    if (i % word.w >= columns) continue
    const a = drawn[i]
    const b = word.cover[i]
    both += a < b ? a : b
    either += a > b ? a : b
  }
  return either ? both / either : 0
}

/** Each style's ink overlap with `words` (weighted by their ink), best first. `spaced`: with the letter-spacing that fits the words (`tracking`). */
function rank(styles: FontStyle[], words: Measured[], nudges: number[], spaced = false) {
  const total = words.reduce((s, w) => s + w.area, 0)
  const out: { style: FontStyle; score: number; track: number }[] = []
  for (const style of styles) {
    if (!words.every((w) => covers(style, w.text))) continue
    const track = spaced ? tracking(style, words) : 0
    if (track === null) continue
    // Proportions from the font's metrics alone rule most fonts out without drawing.
    let off = 0
    for (const w of words) {
      const { box } = layout(style, w.text, track, w.low)
      off += Math.abs(Math.log((box.x1 - box.x0) / (box.y1 - box.y0) / ((w.ink.x1 - w.ink.x0) / (w.ink.y1 - w.ink.y0)))) * w.area
    }
    if (off / total > ASPECT_SLACK) continue
    let score = 0
    for (const w of words) score += Math.max(...nudges.map((n) => fit(style, w, n, track).iou)) * w.area
    out.push({ style, score: score / total, track })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** Letter-spaced text is spaced by at least this (1000ths of its size): less is the font's own fit, */
const TRACK_LEAST = 40
/** and at most this: wider apart, the letters are no word. */
const TRACK_MOST = 600

/**
 * The letter-spacing (1000ths of the size) that makes `style`'s words as wide as the image's, at their height: the
 * median over the words of three letters or more. Null when the words aren't spaced out at all, or too far.
 */
function tracking(style: FontStyle, words: Measured[]): number | null {
  const each: number[] = []
  for (const w of words) {
    const gaps = [...w.text].length - 1
    if (gaps < 2) continue
    const { box } = layout(style, w.text, 0, w.low)
    const wide = ((w.ink.x1 - w.ink.x0) / (w.ink.y1 - w.ink.y0)) * (box.y1 - box.y0)
    each.push((wide - (box.x1 - box.x0)) / gaps)
  }
  if (!each.length) return null
  const track = Math.round(median(each) / 10) * 10
  return track >= TRACK_LEAST && track <= TRACK_MOST ? track : null
}

/** The best style for a block's words, how well it matched, and the letter-spacing it was drawn with. */
function bestFont(styles: FontStyle[], lines: Measured[][]) {
  const words = lines.flat()
  const judged = words
    .filter((w) => w.ink.y1 - w.ink.y0 >= MIN_HEIGHT && /[A-Za-z0-9]{2}/.test(w.text))
    .sort((a, b) => b.text.length - a.text.length)
    .slice(0, JUDGED_WORDS)
  if (!judged.length) return null
  const pick = (spaced: boolean) => {
    const quick = rank(styles, judged, [1], spaced).slice(0, SHORTLIST)
    return rank(quick.map((r) => r.style), judged, NUDGES, spaced)[0] ?? null
  }
  const plain = pick(false)
  // A word of capitals shorter than its line's others says small capitals, however well plain capitals did.
  const mixed = !!smallCaps(lines, 1)?.some((low, i) => low?.from === 0 && /[A-Z]{2}/.test(words[i].text))
  if (plain && plain.score >= MIN_SCORE && !mixed) return plain
  // Letter-spaced (a poster's line of capitals): no font fits its words as set, so each is tried spaced out to fit.
  const spaced = plain && plain.score >= MIN_SCORE ? null : pick(true)
  let best = spaced && (!plain || spaced.score > plain.score) ? spaced : plain
  if (best && best.score >= MIN_SCORE && !mixed) return best
  // …or most words' top rows hold far less ink than the rest (a first letter's top alone).
  if (!mixed && 2 * judged.filter(topLight).length < judged.length) return best
  // Small capitals: OCR reads them as capitals, and no font's capitals fit a word whose first letter stands taller than the rest.
  let lows: (Low | undefined)[] | null = null
  // Which fonts, at a middling height; then which height, for the few best of them.
  let few: FontStyle[][] | null = null
  for (const ratio of LOW_RATIOS) {
    const set = smallCaps(lines, ratio)
    if (!set) break
    words.forEach((w, i) => (w.low = set[i]))
    // Set tight and letter-spaced, both.
    for (const spacedOut of [false, true]) {
      const got = few ? rank(few[+spacedOut], judged, NUDGES, spacedOut)[0] : pick(spacedOut)
      if (got && (!best || got.score > best.score)) {
        best = got
        lows = set
      }
    }
    few ??= [false, true].map((spacedOut) => rank(styles, judged, [1], spacedOut).slice(0, LOW_STYLES).map((r) => r.style))
  }
  words.forEach((w, i) => (w.low = lows?.[i]))
  return best
}

/** Whether the top fifth of a word's ink holds under half the ink, row for row, of the rest: one tall letter before shorter ones. */
function topLight(w: Measured) {
  const row = (j: number) => {
    let sum = 0
    for (let i = w.ink.x0; i < w.ink.x1; i++) sum += w.cover[j * w.w + i]
    return sum
  }
  const split = w.ink.y0 + Math.max(1, Math.round((w.ink.y1 - w.ink.y0) * 0.2))
  let top = 0
  let rest = 0
  for (let j = w.ink.y0; j < w.ink.y1; j++) j < split ? (top += row(j)) : (rest += row(j))
  return w.ink.y1 > split && top / (split - w.ink.y0) < 0.5 * (rest / (w.ink.y1 - split))
}

/** Small capitals are tried at these heights, as a share of the capitals'. */
const LOW_RATIOS = [0.8, 0.7, 0.75, 0.85]
/** …the first by every font, the rest by the best few of them. */
const LOW_STYLES = 8
/** A word in capitals this much shorter than its line's tallest is all small capitals. */
const LOW_WORD = 0.88

/**
 * How a block's words (its lines' words, in order) would be set as small capitals `ratio` as tall, or null when they
 * can't be: a word not in capitals, or none of two letters. A word as tall as its line's tallest starts with a full
 * capital; a shorter one is small capitals all through ("to", "a", "is" in a title).
 */
function smallCaps(lines: Measured[][], ratio: number): (Low | undefined)[] | null {
  const words = lines.flat()
  if (!words.some((w) => /[A-Z]{2}/.test(w.text)) || words.some((w) => /[a-z]/.test(w.text))) return null
  const tall = (w: Measured) => (w.ink.y1 - w.ink.y0) * w.k
  const out: (Low | undefined)[] = []
  for (const line of lines) {
    const most = Math.max(...line.map(tall))
    for (const w of line) out.push(/[A-Z]/.test(w.text) ? { from: tall(w) <= LOW_WORD * most ? 0 : 1, ratio } : undefined)
  }
  return out
}

// ---- Blocks and lines -------------------------------------------------------------------

/**
 * Lines grouped into blocks, one font per block: a line joins a block of lines
 * of similar height that ends just above it and overlaps it across, so columns
 * side by side stay apart.
 */
function blocks(lines: Measured[][]) {
  const height = (l: Measured[]) => median(l.map((w) => w.box.y1 - w.box.y0))
  const out: { h: number; x0: number; x1: number; bottom: number; lines: Measured[][] }[] = []
  for (const l of [...lines].sort((a, b) => a[0].box.y0 - b[0].box.y0)) {
    const h = height(l)
    const top = Math.min(...l.map((w) => w.box.y0))
    const x0 = Math.min(...l.map((w) => w.box.x0))
    const x1 = Math.max(...l.map((w) => w.box.x1))
    const bottom = Math.max(...l.map((w) => w.box.y1))
    const block = out.find((b) => Math.abs(h - b.h) / b.h < 0.2 && top - b.bottom > -0.5 * h && top - b.bottom < 1.5 * h && x0 < b.x1 && x1 > b.x0)
    if (!block) out.push({ h, x0, x1, bottom, lines: [l] })
    else {
      block.lines.push(l)
      block.x0 = Math.min(block.x0, x0)
      block.x1 = Math.max(block.x1, x1)
      block.bottom = Math.max(block.bottom, bottom)
    }
  }
  return out
}

const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

function pathData(commands: PathCommand[]) {
  const n = (v: number) => String(Math.round(v * 100) / 100)
  return commands
    .map((c) => (c.type === 'Z' ? 'Z' : c.type === 'Q' ? `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}` : c.type === 'C' ? `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}` : `${c.type}${n(c.x)} ${n(c.y)}`))
    .join('')
}

/** `word`'s best fit in `style` over the scale nudges. */
function bestFit(style: FontStyle, word: Measured, track = 0) {
  return NUDGES.map((n) => fit(style, word, n, track)).reduce((a, b) => (b.iou > a.iou ? b : a))
}

type Fit = { word: Measured; s: number; dx: number; dy: number; iou: number }

/**
 * A line's words in `style` at one size and on one baseline (the medians of
 * the words' own fits), each slid across to where it overlaps best. A word's
 * own fit scales it to its ink box, which a faint apostrophe, comma or bracket
 * (under half coverage in small, light text) leaves short, so the word is
 * drawn too small and looks like a bad match; the line's consensus isn't fooled.
 */
function lineFits(style: FontStyle, words: Measured[], track = 0): Fit[] {
  const own = words.map((word) => ({ word, ...bestFit(style, word, track) }))
  // In image pixels: the line's scale (per layout unit), and its baseline.
  const size = median(own.map(({ word, s }) => s * word.k))
  const baseline = median(own.map(({ word, dy }) => word.y + dy * word.k))
  return own.map(({ word }) => {
    const s = size / word.k
    const dy = (baseline - word.y) / word.k
    // The slides are in the image's pixels at most: an enlarged word's are a part of one.
    const wide = Math.max(1, 1 / word.k)
    // In small capitals, with or without a full capital first. A word as tall as its line's tallest has one
    // (`smallCaps`); a shorter one may still: by its ink's box a pointed first letter (an A) stands no taller than the
    // rest. So that one is drawn both ways and judged over the first letter alone, where the two differ.
    const ways = word.low ? (word.low.from ? [word.low] : [0, 1].map((from) => ({ from, ratio: word.low!.ratio }))) : [undefined]
    const tried = ways.map((low) => {
      const { commands, box } = layout(style, word.text, track, low)
      const centre = (word.ink.x0 + word.ink.x1) / 2 - ((box.x0 + box.x1) / 2) * s
      const fit = SLIDES.map((d) => d * wide).map((d) => ({ word, s, dx: centre + d, dy, iou: overlap(word, moved(commands, s, centre + d, dy)) })).reduce((a, b) => (b.iou > a.iou ? b : a))
      const first = ways.length > 1 ? overlap(word, moved(commands, s, fit.dx, dy), Math.ceil(fit.dx + ((style.font.charToGlyph([...word.text][0]).advanceWidth ?? 0) * 1000 * s) / style.font.unitsPerEm)) : 0
      return { low, fit, first }
    })
    const best = tried.reduce((a, b) => (b.first > a.first ? b : a))
    word.low = best.low
    return best.fit
  })
}

/** One line's outlines, placed as fitted, in the image's pixels. */
function outline(style: FontStyle, line: Fit[], track = 0) {
  const commands: PathCommand[] = []
  for (const { word, s, dx, dy } of line) commands.push(...moved(layout(style, word.text, track, word.low).commands, s * word.k, word.x + dx * word.k, word.y + dy * word.k))
  return { size: line[0].s * line[0].word.k * 1000, d: pathData(commands) }
}

/**
 * The text runs to draw instead of tracing: lines from blocks whose best font
 * matched well enough, minus words that can't be painted out cleanly (on a
 * busy background), that the font can't draw, or that don't match it well
 * themselves (artwork OCR read as a word, beside real text).
 */
export function matchText(rgba: ArrayLike<number>, width: number, height: number, lines: OcrLine[], styles: FontStyle[]): TextRun[] {
  laidOut = new WeakMap()
  const measured = lines.map((l) => l.words.map((w) => measure(rgba, width, height, w)).filter((w): w is Measured => !!w)).filter((l) => l.length)
  const runs: TextRun[] = []
  for (const block of blocks(measured)) {
    const best = bestFont(styles, block.lines)
    if (!best) continue
    const { style, track } = best
    const fitted = block.lines.map((l) => l.filter((w) => covers(style, w.text))).map((l) => (l.length ? lineFits(style, l, track) : []))
    // The font's match, judged both ways: small, soft text can fail the words' own fits
    // (which the font was picked by) and still match well at its lines' size.
    const all = fitted.flat()
    const area = all.reduce((s, f) => s + f.word.area, 0)
    const score = Math.max(best.score, area ? all.reduce((s, f) => s + f.iou * f.word.area, 0) / area : 0)
    // A block of small words throughout is held to a little less, as a small word is below: nothing in it can do better.
    const small = all.length > 0 && all.every((f) => (f.word.ink.y1 - f.word.ink.y0) * f.word.k < SMALL_WORD)
    if (score < (small ? SMALL_BLOCK : MIN_SCORE)) continue
    // On artwork the letters alone are painted out (`paintOut`), so those words stay too. A small word's own match
    // runs low even in the right font (a 12 px capital's hairlines are half a pixel), so in a block that matched it passes lower.
    // …if OCR was sure of them: lettering drawn into a picture reads as some word or other, and matches some font or other.
    const passMark = (f: Fit) => ((f.word.ink.y1 - f.word.ink.y0) * f.word.k < SMALL_WORD ? SMALL_SCORE : MIN_SCORE)
    const passes = (f: Fit) => (f.word.flat || f.word.conf >= BUSY_CONFIDENCE) && f.iou >= passMark(f)
    // A line that matches as a whole keeps a word a little under its mark too: half a line set as type beside half traced
    // reads worse than either, and artwork misread as a word matches far worse than that.
    const whole = (l: Fit[]) => {
      const ink = l.reduce((s, f) => s + f.word.area, 0)
      return ink > 0 && l.reduce((s, f) => s + f.iou * f.word.area, 0) / ink >= (small ? SMALL_BLOCK : MIN_SCORE)
    }
    const sure = (f: Fit) => f.word.flat || f.word.conf >= BUSY_CONFIDENCE
    const kept = fitted.map((l) => (whole(l) ? l.filter((f) => sure(f) && (passes(f) || f.iou >= passMark(f) - LINE_SLACK)) : l.filter(passes))).filter((l) => l.length)
    if (!kept.length) continue
    const fill = hex([0, 1, 2].map((c) => median(kept.flat().map((f) => f.word.colour[c]))))
    for (const fits of kept) {
      const line = fits.map((f) => f.word)
      const { size, d } = outline(style, fits, track)
      runs.push({
        text: line.map((w) => w.text).join(' '),
        family: style.family,
        weight: style.weight,
        size: Math.round(size * 10) / 10,
        fill,
        d,
        score: Math.round(score * 1000) / 1000,
        boxes: line.map((w) => (w.flat ? { ...w.crop, bg: w.bg } : { ...w.crop, bg: w.bg, ink: w.colour.map(Math.round) as [number, number, number] })),
      })
    }
  }
  laidOut = new WeakMap()
  return runs
}

/**
 * Each word box's background again, from `rgba` as it is now: after background
 * removal, what paintOut fills with is the masked colour, not the original.
 */
export function rebackground(rgba: ArrayLike<number>, width: number, height: number, runs: TextRun[]) {
  for (const run of runs) for (const b of run.boxes) b.bg = edgeColour(rgba, width, height, b)
}

/** …within this many pixels (of the image the text was matched on) of a redrawn letter. */
const INK_REACH = 2

/** The commands of a run's `d`, as `pathData` wrote them. */
function outlines(d: string): PathCommand[] {
  const out: PathCommand[] = []
  for (const [, type, rest] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const v = rest.trim() ? rest.trim().split(/\s+/).map(Number) : []
    if (type === 'Z') out.push({ type: 'Z' })
    else if (type === 'Q') out.push({ type: 'Q', x1: v[0], y1: v[1], x: v[2], y: v[3] })
    else if (type === 'C') out.push({ type: 'C', x1: v[0], y1: v[1], x2: v[2], y2: v[3], x: v[4], y: v[5] })
    else out.push({ type: type as 'M' | 'L', x: v[0], y: v[1] })
  }
  return out
}

/** On artwork, a pixel is the text's from this near its ink's colour (0 the background's, 1 the ink's): its soft edge too. */
const INK_NEAR = 0.3

/**
 * Fills each run's word boxes with their background, so the tracer doesn't
 * draw the text as well. `scale` takes the runs' pixels to `rgba`'s. A word on
 * artwork (its box has `ink`) loses only its letters: each pixel near the ink's
 * colour, and those around it, takes the colour of the nearest pixel along its
 * row or column that is the picture's.
 */
export function paintOut(rgba: Uint8ClampedArray, width: number, height: number, runs: TextRun[], scale = 1) {
  for (const run of runs) {
    const glyphs = run.boxes.some((b) => b.ink) ? outlines(run.d) : []
    for (const b of run.boxes) {
      const x0 = Math.max(0, Math.floor(b.x0 * scale))
      const y0 = Math.max(0, Math.floor(b.y0 * scale))
      const x1 = Math.min(width, Math.ceil(b.x1 * scale))
      const y1 = Math.min(height, Math.ceil(b.y1 * scale))
      if (!b.ink) {
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba.set(b.bg, (y * width + x) * 4)
        continue
      }
      const w = x1 - x0
      const h = y1 - y0
      if (w < 1 || h < 1) continue
      const full = dist(b.ink, b.bg) || 1
      // Only where the redrawn letters are, or just beside them: the picture in the box may hold the ink's color too
      // (a pale face behind a white title), and is not the text's to take.
      const drawn = rasterize(moved(glyphs, scale, -x0, -y0), w, h, 2)
      const reach = Math.max(INK_REACH, Math.round(INK_REACH * scale))
      const beside = new Uint8Array(w * h)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (!drawn[y * w + x]) continue
          for (let dy = Math.max(0, y - reach); dy <= Math.min(h - 1, y + reach); dy++) beside.fill(1, dy * w + Math.max(0, x - reach), dy * w + Math.min(w - 1, x + reach) + 1)
        }
      const text = new Uint8Array(w * h)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = ((y0 + y) * width + x0 + x) * 4
          if (beside[y * w + x] && 1 - dist([rgba[i], rgba[i + 1], rgba[i + 2]], b.ink) / full >= INK_NEAR) text[y * w + x] = 1
        }
      // Grown by the soft edge's width.
      const grow = Math.max(1, Math.round(scale))
      const mask = new Uint8Array(w * h)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (!text[y * w + x]) continue
          for (let dy = -grow; dy <= grow; dy++)
            for (let dx = -grow; dx <= grow; dx++) if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) mask[(y + dy) * w + x + dx] = 1
        }
      // The box as it was, to fill from.
      const from = new Uint8ClampedArray(w * h * 4)
      for (let y = 0; y < h; y++) from.set(rgba.subarray(((y0 + y) * width + x0) * 4, ((y0 + y) * width + x1) * 4), y * w * 4)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (!mask[y * w + x]) continue
          let source = -1
          for (let r = 1; r < Math.max(w, h) && source < 0; r++)
            for (const [dx, dy] of [
              [-r, 0],
              [r, 0],
              [0, -r],
              [0, r],
            ]) {
              const nx = x + dx
              const ny = y + dy
              if (nx < 0 || nx >= w || ny < 0 || ny >= h || mask[ny * w + nx]) continue
              source = (ny * w + nx) * 4
              break
            }
          const at = ((y0 + y) * width + x0 + x) * 4
          if (source < 0) rgba.set(b.bg, at)
          else for (let c = 0; c < 4; c++) rgba[at + c] = from[source + c]
        }
    }
  }
}
