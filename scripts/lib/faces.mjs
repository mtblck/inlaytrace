/**
 * Faces for `npm run score:detail --part faces,marks`: small faces drawn by code on
 * varied skins and backgrounds (`buildFaceSheets`), the hand-placed eyes, brows and
 * mouths of the app's own sample images (`scripts/fixtures/face-marks.json`, read by
 * `markTruths`), and whether a kept feature came out in the right color (`featureColor`,
 * `isRightColor`).
 *
 * Kept or lost is judged exactly as on the feature card (`scoreFeature` and `isKept`
 * in ./detail-card.mjs): a feature's own color is its ink, its background the skin it
 * sits on. A kept feature has the **right color** when the color most of its traced
 * pixels have (of those nearer its ink than the skin) is within `COLOR_NEAR` of its ink
 * in OKLab: a dark eye drawn in the palette's dark, not in a third color such as a
 * green or a brown that a blend of the ink and the skin landed on.
 *
 * Deterministic: the sheets are SVG built from numbers, rendered by resvg.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderOnWhite, root } from './bench-files.mjs'
import { dot, K, line, rgbOf, truthOf } from './detail-card.mjs'

/**
 * How far (OKLab ΔE) a kept feature's color may be from its ink and still be right. Two
 * picks of the same ink differ by a few hundredths (a JPEG's dark drifts by up to about 0.05);
 * a blend that landed on a third color is 0.15 or more away (a brown eye on skin: the green
 * `#455d3f` is 0.2 from `#231c12`).
 */
export const COLOR_NEAR = 0.1

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** OKLab of an sRGB [r, g, b] (0–255). */
export function oklab([r, g, b]) {
  const [R, G, B] = [r, g, b].map((v) => linear(v / 255))
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

/** OKLab distance between two sRGB colors. */
export function deltaE(a, b) {
  const p = oklab(a)
  const q = oklab(b)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
export const hexOf = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`

/**
 * The color a feature came out in: of the pixels inside its truth mask that are nearer its ink than its
 * background (the ones `scoreFeature` counts as hits), the commonest. Anti-aliased edge pixels are each a
 * slightly different blend, so the shape's own fill wins. Null when no pixel is on the ink's side.
 */
export function featureColor(f, colorAt) {
  const { x0, y0, W, H, mask } = f.truth
  const counts = new Map()
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue
      const c = colorAt(x0 * K + x, y0 * K + y)
      if (!c || dist2(c, f.fgRgb) >= dist2(c, f.bgRgb)) continue
      const key = (c[0] << 16) | (c[1] << 8) | c[2]
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  let best = -1
  let n = 0
  for (const [key, count] of counts) if (count > n || (count === n && key < best)) (best = key), (n = count)
  return best < 0 ? null : [best >> 16, (best >> 8) & 255, best & 255]
}

/** Whether `color` is within COLOR_NEAR of the feature's ink, or of one of the other inks it may rightly take (`f.inks`). */
export function isRightColor(f, color) {
  if (!color) return false
  return [f.fgRgb, ...(f.inksRgb ?? [])].some((ink) => deltaE(color, ink) <= COLOR_NEAR)
}

// ---- The face sheets ----

/** Ink, skins, hair and backgrounds. Each sheet is one skin, so the palette of each trace stays that of a small illustration. */
export const FACE = {
  ink: '#1b1b28',
  skins: [
    { id: 'light', skin: '#f6d5bf', hair: '#7a4a26' },
    { id: 'medium', skin: '#e8b88f', hair: '#d8b060' },
    { id: 'tan', skin: '#c98e5e', hair: '#2b2422' },
    { id: 'brown', skin: '#8d5a3b', hair: '#4a2c18' },
    { id: 'deep', skin: '#5a3825', hair: '#15110f' },
  ],
  /** Light, dark, saturated, and a mid-tone 0.06–0.1 from the skin (the skin a third of the way to a cool gray). */
  backgrounds: ['paper', 'navy', 'green', 'near-skin'],
  paper: '#f4ecd8',
  navy: '#1f2a3d',
  green: '#3f9a3a',
  gray: '#9aa0a8',
  /** Face widths (px; each is 1.2 times as tall), and the eyes' width at each. */
  sizes: [10, 14, 18, 26, 38],
  eyes: [1, 1.5, 2, 2.5, 3],
}
const TILE = 180
const ROW = 62
const TOP = 6
export const SHEET = { width: TILE * FACE.backgrounds.length, height: TOP * 2 + ROW * 2 }

const n = (v) => +v.toFixed(3)
const mix = (a, b, t) => hexOf(rgbOf(a).map((v, i) => Math.round(v + (rgbOf(b)[i] - v) * t)))
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/** The background color of a tile, for a skin. */
export const backgroundOf = (bg, skin) => (bg === 'near-skin' ? mix(skin, FACE.gray, 0.33) : FACE[bg])

/**
 * One face: its SVG under the features, and its features (eyes, brows, mouth), each tagged with what it
 * is (`kind`), the face's size, skin, background and variant, and whether it touches the outline or the hair.
 * `outlined` faces have an ink outline and no hair; the others have hair and no outline. With `touch`,
 * the eyes meet the outline's inside (outlined) or the fringe's edge (hair, and then no brows).
 */
function face({ tag, cx, cy, sz, eye, skin, hair, bg, outlined, touch, tags }) {
  const under = []
  const feats = []
  const ry = sz * 0.6
  const stroke = clamp(sz / 14, 0.8, 2)
  const ey = cy - 0.08 * sz
  const eyeR = eye / 2
  const browW = clamp(sz / 16, 0.9, 1.6)
  const browLen = Math.max(2, 0.18 * sz)
  const browY = ey - eyeR - Math.max(1.2, 0.07 * sz) - browW / 2
  /** The face's half-width at height y, inside the outline when there is one. */
  const inside = (y) => (sz / 2) * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2)) - (outlined ? stroke / 2 : 0)
  let ex = 0.21 * sz
  if (touch && outlined) ex = inside(ey) - eyeR
  under.push(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(sz / 2)}" ry="${n(ry)}" fill="${skin}"${outlined ? ` stroke="${FACE.ink}" stroke-width="${n(stroke)}"` : ''}/>`)
  if (!outlined) {
    // A cap of hair: the face's top, a little larger, down to a straight fringe.
    const fringe = touch ? ey - eyeR : browY - browW / 2 - 1.5
    const hx = sz / 2 + 0.6
    const hy = ry + 0.6
    const pts = []
    for (let k = 0; k <= 48; k++) {
      const a = Math.PI + (Math.PI * k) / 48
      const y = cy + hy * Math.sin(a)
      if (y <= fringe) pts.push([cx + hx * Math.cos(a), y])
    }
    const w = hx * Math.sqrt(Math.max(0, 1 - ((fringe - cy) / hy) ** 2))
    pts.unshift([cx - w, fringe])
    pts.push([cx + w, fringe])
    under.push(`<path d="M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z" fill="${hair}"/>`)
  }
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'L' : 'R'
    const x = cx + s * ex
    const e = dot(`${tag}/eye${side}`, 'faces', x, ey, eye, FACE.ink, skin)
    e.draw = (c) => `<ellipse cx="${n(x)}" cy="${n(ey)}" rx="${n(eyeR)}" ry="${n(eyeR * 1.15)}" fill="${c}"/>`
    feats.push(Object.assign(e, { tags: { ...tags, kind: touch ? (outlined ? 'eye at outline' : 'eye at hair') : 'eye' } }))
    if (!(touch && !outlined)) {
      // Brows over the eyes; beside an outline, kept clear of it by 0.8 px.
      let bx = x
      if (touch) bx = cx + s * Math.min(ex, inside(browY) - 0.8 - browLen / 2)
      feats.push(Object.assign(line(`${tag}/brow${side}`, 'faces', bx, browY, browLen, -s * 8, browW, FACE.ink, skin), { tags: { ...tags, kind: 'brow' } }))
    }
  }
  const mouth = line(`${tag}/mouth`, 'faces', cx, cy + 0.25 * sz, Math.max(3, 0.28 * sz), 3, clamp(sz / 16, 0.9, 1.8), FACE.ink, skin)
  feats.push(Object.assign(mouth, { tags: { ...tags, kind: 'mouth' } }))
  return { under, feats }
}

/**
 * The face sheets: one per skin, each four tiles wide (paper, navy, green, and a mid-tone near the skin), with
 * two rows of five faces 10 to 38 px wide in each tile: outlined (the 14 and 26 px faces' eyes touching the
 * outline), and with hair instead (the 14 and 26 px faces' eyes touching the fringe). Each sheet is
 * `SHEET.width` × `SHEET.height`; each feature has `alone`, the SVG of it in black on white, for `addTruth`.
 */
export function buildFaceSheets() {
  return FACE.skins.map(({ id, skin, hair }, si) => {
    const under = []
    const feats = []
    FACE.backgrounds.forEach((bgName, ti) => {
      const bg = backgroundOf(bgName, skin)
      under.push(`<rect x="${ti * TILE}" y="0" width="${TILE}" height="${SHEET.height}" fill="${bg}"/>`)
      ;[true, false].forEach((outlined, ri) => {
        let fx = ti * TILE + 10
        FACE.sizes.forEach((sz, k) => {
          // Sub-pixel offsets that differ from face to face and sheet to sheet.
          const cx = fx + sz / 2 + ((si * 0.37 + ti * 0.23 + k * 0.31) % 1)
          const cy = TOP + ri * ROW + ROW / 2 + ((si * 0.19 + ti * 0.41 + k * 0.17) % 1) - 0.5
          const touch = k === 1 || k === 3
          const tag = `${id}/${bgName}/${outlined ? 'outlined' : 'hair'}/${sz}px`
          const tags = { skin: id, bg: bgName, size: `${sz}px`, variant: outlined ? 'outlined' : 'hair' }
          const one = face({ tag, cx, cy, sz, eye: FACE.eyes[k], skin, hair, bg, outlined, touch, tags })
          under.push(...one.under)
          feats.push(...one.feats)
          fx += sz + 12
        })
      })
    })
    const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET.width}" height="${SHEET.height}" viewBox="0 0 ${SHEET.width} ${SHEET.height}">`
    const svg = `${head}${under.join('')}${feats.map((f) => f.draw(f.fg)).join('')}</svg>`
    for (const f of feats) f.alone = `${head}<rect width="${SHEET.width}" height="${SHEET.height}" fill="#fff"/>${f.draw('#000')}</svg>`
    return { id, svg, feats, ...SHEET }
  })
}

// ---- Marks on the sample images ----

/**
 * `colorAt` for a traced SVG of an image `width` px wide, drawn only over `crop` (x0, y0, x1, y1 in the image's
 * pixels) at K×, in K× the image's own coordinates as the marks' truths are; null outside the crop. Drawing just
 * the faces keeps a 1600 px poster's render at a few megapixels.
 */
export function cropColor(svg, width, [x0, y0, x1, y1]) {
  const [vx, vy, vw] = svg.match(/viewBox="([^"]+)"/)[1].trim().split(/[\s,]+/).map(Number)
  const u = vw / width
  const view = `viewBox="${vx + x0 * u} ${vy + y0 * u} ${(x1 - x0) * u} ${(y1 - y0) * u}"`
  const cropped = svg.replace(/viewBox="[^"]+"/, view).replace(/ width="[^"]*" height="[^"]*"/, ` width="${x1 - x0}" height="${y1 - y0}"`)
  const r = renderOnWhite(cropped, (x1 - x0) * K)
  const pixels = r.pixels // a copy each time it is read
  return (X, Y) => {
    const x = X - x0 * K
    const y = Y - y0 * K
    if (x < 0 || y < 0 || x >= r.width || y >= r.height) return null
    const i = (y * r.width + x) * 4
    return [pixels[i], pixels[i + 1], pixels[i + 2]]
  }
}

export const MARKS_FILE = join(root, 'scripts/fixtures/face-marks.json')

/** The marks file: images, each with faces, each with a skin, an ink and its marks' boxes. */
export const loadMarks = () => JSON.parse(readFileSync(MARKS_FILE, 'utf8'))

/**
 * The marks of one image as features `scoreFeature` can judge: each mark's truth is the pixels of its box
 * (x0, y0, x1, y1 in source pixels, x1 and y1 past the end) nearer the face's ink than its skin in the
 * image as given (`rgba`, its own size), at K×. Its background is the skin; `inks` are the image's other
 * inks a mark may rightly come out in (a poster's outline black beside its eyes' dark brown).
 */
export function markTruths(image, rgba) {
  const feats = []
  const inksRgb = (image.inks ?? []).map(rgbOf)
  for (const fc of image.faces) {
    const fgRgb = rgbOf(fc.ink ?? image.ink)
    const bgRgb = rgbOf(fc.skin)
    for (const [name, [x0, y0, x1, y1]] of Object.entries(fc.marks)) {
      // Judged up to 3 px round the mark, as on the card: the truth's frame is the box and that margin.
      const fx = Math.max(0, x0 - 3)
      const fy = Math.max(0, y0 - 3)
      const W = (Math.min(rgba.width, x1 + 3) - fx) * K
      const H = (Math.min(rgba.height, y1 + 3) - fy) * K
      const mask = new Uint8Array(W * H)
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * rgba.width + x) * 4
          const c = [rgba.data[i], rgba.data[i + 1], rgba.data[i + 2]]
          if (dist2(c, fgRgb) >= dist2(c, bgRgb)) continue
          for (let dy = 0; dy < K; dy++) for (let dx = 0; dx < K; dx++) mask[((y - fy) * K + dy) * W + (x - fx) * K + dx] = 1
        }
      }
      feats.push({ id: `${fc.id}/${name}`, kind: 'mark', box: [x0, y0, x1, y1], fg: hexOf(fgRgb), bg: fc.skin, fgRgb, bgRgb, inksRgb, truth: truthOf(mask, W, H, fx, fy) })
    }
  }
  return feats
}
