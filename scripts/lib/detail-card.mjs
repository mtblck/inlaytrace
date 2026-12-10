/**
 * The fine-detail test card for `npm run score:detail`: an 800 × 800 image of
 * 224 small features whose every position and color is known, drawn by code
 * (no fixtures), and the scoring of each feature kept or lost in a trace.
 *
 * Deterministic: the card is an SVG built from numbers, rendered by resvg with
 * no system fonts (the text uses Roboto from apps/app/public/models/fonts, its
 * WOFF unwrapped by ./woff.mjs), and encoded by pure-JS encoders.
 *
 * A feature is *kept* when, in the traced picture at 4×, the pixels nearer its
 * color than its background's (within 3 source px of it):
 *  - hit at least half of the feature alone (recall ≥ 0.5), and
 *  - spill outside it, more than 1 source px from its edge and where the clean card doesn't have that color, by no more than its own area (spill ≤ 1);
 *  - and for a line, cover at least 80% of its centerline in one piece.
 * These cut-offs were tuned once, by eye on a few traces, and are kept as they are so runs can be compared.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { root } from './bench-files.mjs'
import { woffToSfnt } from './woff.mjs'

export const SIZE = 800
/** Truth masks and scoring are at this many times the card's size. */
export const K = 4
export const KEPT = { recall: 0.5, spill: 1, cover: 0.8 }

export const C = {
  paper: '#f4ecd8',
  ink: '#1b1b28',
  green: '#4f7a34',
  vein: '#6f9645',
  red: '#c8322b',
  blue: '#2a5fb8',
  panel: '#5d86a8',
  skin: '#e8b88f',
  pot: '#d15c26',
  stem: '#486026',
  white: '#ffffff',
}

const FONT = 'Roboto'
const FONT_WOFF = join(root, 'apps/app/public/models/fonts/Roboto-400.woff')
const TEXT = 'Inlay traces fine detail 0123'
/** Where the unwrapped font is written for resvg, which loads fonts from paths. */
const FONT_CACHE = join(root, '.cache/detail')

/** The path of the card's font as a plain TrueType file, made on first use. */
export function fontFile() {
  mkdirSync(FONT_CACHE, { recursive: true })
  const path = join(FONT_CACHE, `${FONT}-400.ttf`)
  writeFileSync(path, woffToSfnt(readFileSync(FONT_WOFF)))
  return path
}

/** resvg's options for the card: no system fonts, only the card's. */
const resvgOptions = (width, fonts) => ({ fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false, fontFiles: fonts, defaultFontFamily: FONT } })

const n = (v) => +v.toFixed(3)

/** A straight feature: its centerline sampled every quarter pixel, and how to draw it in a color. */
export function line(id, group, x, y, len, deg, width, fg, bg) {
  const a = (deg * Math.PI) / 180
  const dx = (Math.cos(a) * len) / 2
  const dy = (Math.sin(a) * len) / 2
  const pts = []
  for (let t = 0; t <= len; t += 0.25) pts.push([x - dx + (2 * dx * t) / len, y - dy + (2 * dy * t) / len])
  return { id, group, kind: 'line', width, fg, bg, pts, draw: (c) => `<line x1="${n(x - dx)}" y1="${n(y - dy)}" x2="${n(x + dx)}" y2="${n(y + dy)}" stroke="${c}" stroke-width="${n(width)}"/>` }
}

export function dot(id, group, x, y, d, fg, bg) {
  return { id, group, kind: 'dot', width: d, fg, bg, pts: [[x, y]], draw: (c) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(d / 2)}" fill="${c}"/>` }
}

function text(id, group, x, y, px, fg, bg) {
  return {
    id,
    group,
    kind: 'text',
    width: px,
    fg,
    bg,
    pts: [],
    // Wide enough for the string in any sans font; the truth mask is only what is drawn.
    box: [x - 2, y - px - 1, x + px * 17 + 2, y + px * 0.4 + 1],
    draw: (c) => `<text x="${n(x)}" y="${n(y)}" font-family="${FONT}" font-size="${px}" fill="${c}">${TEXT}</text>`,
  }
}

/** The card: its SVG, and its features (each with `alone`, the SVG of that feature in black on white). */
export function buildCard() {
  const feats = []
  const under = [`<rect width="${SIZE}" height="${SIZE}" fill="${C.paper}"/>`]
  const widths = [0.5, 0.75, 1, 1.5, 2, 3]
  const angles = [0, 7, 30, 45, 90]
  // Hairlines: ink on paper, and vein on green.
  under.push(`<rect x="330" y="10" width="310" height="260" fill="${C.green}"/>`)
  for (const [gx, group, fg, bg] of [[10, 'ink-on-paper', C.ink, C.paper], [335, 'vein-on-green', C.vein, C.green]]) {
    widths.forEach((w, i) => angles.forEach((deg, j) => feats.push(line(`${group}/w${w}/a${deg}`, group, gx + 27.3 + i * 50, 10 + 28.6 + j * 50, 38, deg, w, fg, bg))))
  }
  // A block of every ink, so the palette has each.
  under.push(`<rect x="655" y="15" width="60" height="40" fill="${C.ink}"/>`, `<rect x="725" y="15" width="40" height="40" fill="${C.blue}"/>`, `<rect x="655" y="65" width="40" height="40" fill="${C.vein}"/>`, `<rect x="705" y="65" width="40" height="40" fill="${C.stem}"/>`)
  // Lines of a color used nowhere else (red), and of one that also has a block (blue).
  for (const [fg, group, y0] of [[C.red, 'red-unique', 285], [C.blue, 'blue-with-block', 405]]) {
    widths.forEach((w, i) => [0, 30].forEach((deg, j) => feats.push(line(`${group}/w${w}/a${deg}`, group, 10 + 27.3 + i * 50, y0 + 28.6 + j * 50, 38, deg, w, fg, C.paper))))
  }
  // Dots, three of each size at different sub-pixel offsets: ink on paper, vein on green, white on ink.
  under.push(`<rect x="335" y="375" width="305" height="60" fill="${C.green}"/>`, `<rect x="335" y="455" width="305" height="60" fill="${C.ink}"/>`)
  for (const [fg, bg, group, y0] of [[C.ink, C.paper, 'dot-ink-on-paper', 300], [C.vein, C.green, 'dot-vein-on-green', 380], [C.white, C.ink, 'dot-white-on-ink', 460]]) {
    ;[1, 1.5, 2, 3, 4, 6].forEach((d, i) => [0, 1, 2].forEach((k) => feats.push(dot(`${group}/d${d}/${k}`, group, 350.3 + i * 50 + k * 14.37, y0 + 12.4 + k * 14.61, d, fg, bg))))
  }
  // Gaps of paper between two ink blocks.
  ;[0.5, 1, 1.5, 2, 3].forEach((g, i) => {
    const x = 660.4 + i * 26.3
    under.push(`<rect x="${n(x - 10)}" y="290" width="${n(10 - g / 2)}" height="60" fill="${C.ink}"/>`, `<rect x="${n(x + g / 2)}" y="290" width="${n(10 - g / 2)}" height="60" fill="${C.ink}"/>`)
    const gap = line(`gap/w${g}`, 'gap-in-ink', x, 320, 52, 90, g, C.paper, C.ink)
    gap.draw = (c) => `<rect x="${n(x - g / 2)}" y="294" width="${g}" height="52" fill="${c}"/>`
    feats.push(gap)
  })
  // A leaf on a pot, with a midrib, veins and stems that cross the pot.
  under.push(`<rect x="650" y="380" width="140" height="140" fill="${C.pot}"/>`, `<ellipse cx="720" cy="430" rx="50" ry="22" fill="${C.green}" transform="rotate(-20 720 430)"/>`)
  const rot = (px, py, deg, cx, cy) => {
    const a = (deg * Math.PI) / 180
    return [cx + (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a), cy + (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a)]
  }
  feats.push(line('leaf/midrib/w1.5', 'leaf', 720, 430, 84, -20, 1.5, C.vein, C.green))
  ;[-28, -12, 6, 22].forEach((off, k) => {
    const [vx, vy] = rot(720 + off, 422, -20, 720, 430)
    feats.push(line(`leaf/vein-up${k}/w0.8`, 'leaf', vx, vy, 14, -65, 0.8, C.vein, C.green))
    const [ux, uy] = rot(720 + off, 438, -20, 720, 430)
    feats.push(line(`leaf/vein-down${k}/w0.8`, 'leaf', ux, uy, 14, 25, 0.8, C.vein, C.green))
  })
  feats.push(line('leaf/stem-on-pot/w2', 'leaf', 700, 492, 90, 8, 2, C.stem, C.pot))
  feats.push(line('leaf/stem-on-pot/w1', 'leaf', 700, 506, 90, -5, 1, C.stem, C.pot))
  // Faces on a panel: eyes 2.2 × 1.6 px, brows 0.8 px and a mouth 0.9 px at 17 px wide, all scaled with the face.
  // The second row has 17 px faces at different sub-pixel offsets (the poster that prompted the 2× change had 17 px faces).
  under.push(`<rect x="10" y="530" width="390" height="260" fill="${C.panel}"/>`)
  for (const [row, sizes] of [[575, [10, 14, 17, 24, 34, 48]], [700, [17, 17, 17, 24, 24, 34]]]) {
    let fx = 34.3
    sizes.forEach((sz, k) => {
      const cx = fx + sz / 2 + (row === 700 ? k * 0.21 : 0)
      const cy = row + (row === 700 ? k * 0.37 : 0.4)
      const u = sz / 17
      const tag = `face${sz}${row === 700 ? `b${k}` : ''}`
      under.push(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(sz / 2)}" ry="${n(sz * 0.6)}" fill="${C.skin}" stroke="${C.ink}" stroke-width="${n(u)}"/>`)
      for (const s of [-1, 1]) {
        const ex = cx + s * 3.6 * u
        const ey = cy - 1.5 * u
        const eye = dot(`${tag}/eye${s < 0 ? 'L' : 'R'}`, `face${sz}`, ex, ey, 1.6 * u, C.ink, C.skin)
        eye.draw = (c) => `<ellipse cx="${n(ex)}" cy="${n(ey)}" rx="${n(1.1 * u)}" ry="${n(0.8 * u)}" fill="${c}"/>`
        feats.push(eye)
        feats.push(line(`${tag}/brow${s < 0 ? 'L' : 'R'}`, `face${sz}`, ex, ey - 2.6 * u, 3.6 * u, -s * 12, 0.8 * u, C.ink, C.skin))
      }
      feats.push(line(`${tag}/mouth`, `face${sz}`, cx, cy + 4.6 * u, 5 * u, 4, 0.9 * u, C.ink, C.skin))
      fx += sz + 22
    })
  }
  // Text: ink on paper at 5 to 16 px, paper on green at 6 to 12 px.
  ;[5, 6, 8, 10, 12, 16].forEach((px, i) => feats.push(text(`text/${px}px`, 'text', 415.3, 548 + i * 22 + px * 0.35, px, C.ink, C.paper)))
  ;[6, 8, 10, 12].forEach((px, i) => {
    const y = 700 + i * 20
    under.push(`<rect x="412" y="${y - 12}" width="226" height="18" fill="${C.green}"/>`)
    feats.push(text(`text-on-green/${px}px`, 'text-on-green', 415.3, y + 0.3, px, C.paper, C.green))
  })
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`
  const svg = `${head}${under.join('')}${feats.map((f) => f.draw(f.fg)).join('')}</svg>`
  for (const f of feats) f.alone = `${head}<rect width="${SIZE}" height="${SIZE}" fill="#fff"/>${f.draw('#000')}</svg>`
  return { svg, feats }
}

/** The card's pixels (or another sheet's, `width` wide): RGBA at `width` × the factor. */
export function renderCard(svg, factor = 1, width = SIZE) {
  const r = new Resvg(svg, resvgOptions(width * factor, [fontFile()])).render()
  return { width: r.width, height: r.height, data: new Uint8ClampedArray(r.pixels) }
}

/** `mask` grown by `r` pixels in every direction (a square), in two passes. */
export function dilate(mask, W, H, r) {
  const rows = new Uint8Array(mask.length)
  for (let y = 0; y < H; y++) {
    let last = -1e9
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x]) last = x
      if (x - last <= r) rows[y * W + x] = 1
    }
    last = 1e9
    for (let x = W - 1; x >= 0; x--) {
      if (mask[y * W + x]) last = x
      if (last - x <= r) rows[y * W + x] = 1
    }
  }
  const out = new Uint8Array(mask.length)
  for (let x = 0; x < W; x++) {
    let last = -1e9
    for (let y = 0; y < H; y++) {
      if (rows[y * W + x]) last = y
      if (y - last <= r) out[y * W + x] = 1
    }
    last = 1e9
    for (let y = H - 1; y >= 0; y--) {
      if (rows[y * W + x]) last = y
      if (last - y <= r) out[y * W + x] = 1
    }
  }
  return out
}

export const rgbOf = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]

/**
 * Each feature's truth: the feature alone, black on white, at K× inside its own box
 * (`mask`), that grown by one source pixel (`near`, for spill) and by three (`band`, where it is judged).
 * The card is `SIZE` square; another sheet gives its own `width` and `height`.
 */
export function addTruth(feats, { width = SIZE, height = SIZE } = {}) {
  const fonts = [fontFile()]
  for (const f of feats) {
    let [x0, y0, x1, y1] = f.box ?? [0, 0, 0, 0]
    if (!f.box) {
      const xs = f.pts.map((p) => p[0])
      const ys = f.pts.map((p) => p[1])
      const pad = f.width / 2 + 3
      ;[x0, y0, x1, y1] = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad]
    }
    x0 = Math.max(0, Math.floor(x0))
    y0 = Math.max(0, Math.floor(y0))
    x1 = Math.min(width, Math.ceil(x1))
    y1 = Math.min(height, Math.ceil(y1))
    const bw = x1 - x0
    const bh = y1 - y0
    const svg = f.alone.replace(/viewBox="[^"]+"/, `viewBox="${x0} ${y0} ${bw} ${bh}"`).replace(/width="\d+" height="\d+"/, `width="${bw}" height="${bh}"`)
    // Only text needs the font: resvg loads it again for every render, which adds up over 224 features.
    const r = new Resvg(svg, resvgOptions(bw * K, f.kind === 'text' ? fonts : [])).render()
    const mask = new Uint8Array(r.width * r.height)
    let area = 0
    const pixels = r.pixels // a copy each time it is read
    for (let i = 0; i < mask.length; i++) if (pixels[i * 4] < 128) (mask[i] = 1), area++
    f.truth = { x0, y0, W: r.width, H: r.height, mask, area, near: dilate(mask, r.width, r.height, K), band: dilate(mask, r.width, r.height, 3 * K) }
    f.fgRgb = rgbOf(f.fg)
    f.bgRgb = rgbOf(f.bg)
  }
}

/** A truth (see `addTruth`) from a mask already at K×, `W` × `H`, placed at (`x0`, `y0`) in source pixels. */
export function truthOf(mask, W, H, x0, y0) {
  let area = 0
  for (let i = 0; i < mask.length; i++) area += mask[i]
  return { x0, y0, W, H, mask, area, near: dilate(mask, W, H, K), band: dilate(mask, W, H, 3 * K) }
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/**
 * How one feature fares in a picture: `colorAt(X, Y)` gives [r, g, b] (or null for none) at K× the card's coordinates.
 * `cleanAt` is the same for the clean card: where it has this feature's color for another feature (a brow beside an eye,
 * the face's outline) a pixel of that color is no spill.
 */
export function scoreFeature(f, colorAt, cleanAt) {
  const { x0, y0, W, H, mask, near, band, area } = f.truth
  const feature = new Uint8Array(W * H)
  let hit = 0
  let spill = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x
      if (!band[p]) continue
      const c = colorAt(x0 * K + x, y0 * K + y)
      if (!c || dist2(c, f.fgRgb) >= dist2(c, f.bgRgb)) continue
      feature[p] = 1
      if (mask[p]) hit++
      else if (!near[p]) {
        const clean = cleanAt(x0 * K + x, y0 * K + y)
        if (dist2(clean, f.fgRgb) >= dist2(clean, f.bgRgb)) spill++
      }
    }
  }
  const out = { recall: hit / area, spill: spill / area }
  if (f.kind === 'line') {
    // How much of the centerline has the feature within half a pixel, and in how many pieces (a gap of a whole pixel splits one).
    let covered = 0
    let pieces = 0
    let gap = Infinity
    for (const [px, py] of f.pts) {
      const cx = Math.round((px - x0) * K)
      const cy = Math.round((py - y0) * K)
      let on = false
      for (let dy = -2; dy <= 2 && !on; dy++) {
        for (let dx = -2; dx <= 2 && !on; dx++) {
          const X = cx + dx
          const Y = cy + dy
          if (X >= 0 && Y >= 0 && X < W && Y < H && feature[Y * W + X]) on = true
        }
      }
      if (on) {
        covered++
        if (gap >= 4) pieces++
        gap = 0
      } else gap++
    }
    out.cover = covered / f.pts.length
    out.pieces = pieces
  }
  return out
}

/** Whether a score counts as the feature kept. */
export function isKept(f, s) {
  if (s.spill > KEPT.spill) return false
  return f.kind === 'line' ? s.cover >= KEPT.cover && s.pieces === 1 : s.recall >= KEPT.recall
}

/** `colorAt` for a label map (`labels`, with `colors` by label) traced at `scale`× the card's size, `w` wide. */
export function labelColor(labels, colors, w, scale) {
  const rgb = colors.map((c) => (c ? rgbOf(c) : null))
  return (X, Y) => rgb[labels[Math.floor((Y / K) * scale) * w + Math.min(w - 1, Math.floor((X / K) * scale))]] ?? null
}

/** `colorAt` for RGBA pixels traced at `scale`× the card's size, `w` wide. */
export function pixelColor(data, w, scale) {
  return (X, Y) => {
    const i = (Math.floor((Y / K) * scale) * w + Math.min(w - 1, Math.floor((X / K) * scale))) * 4
    return [data[i], data[i + 1], data[i + 2]]
  }
}

/** `colorAt` for an SVG rendered at K× the card's size. */
export function renderedColor(r) {
  const pixels = r.pixels // a copy each time it is read
  return (X, Y) => {
    const i = (Y * r.width + X) * 4
    return [pixels[i], pixels[i + 1], pixels[i + 2]]
  }
}
