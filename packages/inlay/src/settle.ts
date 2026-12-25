/**
 * Clean-up (step 2 of inlay.ts), the passes that settle one shade split between two close colors: pixel by pixel
 * (`settleClosePairs`), along a stroke (`settleStems`) or a photo's line (`settleLines`), and a JPEG's blended edge
 * pixels (`splitFringes`, `settleEdges`).
 */
import { hexToRgb, oklab, oklabInto, type Rgb } from './palette'
import { hypot3 } from './hypot'
import { EVERY, rows, type Pauses } from './pause'
import { VOID, labelled, pixelsOf, components, thinPartSteps } from './regions'

// ---- 2b. Specks ------------------------------------------------------------------------

/** Two palette colours closer than this (OKLab) can split one shade between them, pixel by pixel. */
const CLOSE_PAIR = 0.07
/** Pale pairs are a fill and its paper, which meet along a clean edge: left alone. */
const CLOSE_PALE = 0.85
/** A pixel further than this share of the pair's distance from the line between the two colours is neither of them nor a shade between: it has no say in which the region takes. */
const BETWEEN = 0.5
/** Edges between the two colours, per pixel of the rarer one, past which a region is speckled with both, not two fills side by side. */
const INTERLEAVED = 0.1
/**
 * Photos (Poster): the same, between clusters this close, in regions this
 * blotched. A cluster is a mean, not a colour that is there, and 24 of them
 * put several along one shade: a drawing's black outline took five, 0.02–0.03
 * from one to the next, blotched into each other at 0.9–1.3 edges a pixel,
 * and traced as hundreds of pieces with a kink where each pair met. Its
 * shading's two tints are 0.05 apart and meet along one edge (0.01 a pixel),
 * so they stay two. The distance is what a photo allows: a wooden table's
 * grain is two tints 0.035–0.04 apart, as blotched as the ink, and at 0.04
 * it went flat; at flat art's 0.07 and 0.1 photos were 17% further from the
 * photo. At these they are 1% closer than without, in 9% fewer bytes
 * (`score:photos`). At 0.5 edges a pixel the outline stayed in pieces.
 */
export const PHOTO_CLOSE_PAIR = 0.035
export const PHOTO_INTERLEAVED = 0.2

/**
 * A shade between two close palette colours goes one way, for the whole
 * region it fills, not pixel by pixel. A truck's bumper (#4e5057) lay between
 * its blue-grey cab and its neutral-grey bars, 0.03 from each, and noise
 * flipped it from one to the other in blotches. Each region of the two
 * colours together, when it is blotched with both (more than INTERLEAVED
 * edges between them per pixel of the rarer), takes whichever its pixels lie
 * nearer on the whole: flat art asks only those near the line between the
 * two (BETWEEN), since strokes and soft edges of some third colour pulled a
 * pot's patch to its shadow's colour; a photo's clusters take the one nearer
 * the region's mean. Two fills that meet along a clean edge are left as they are,
 * and so are painted lines marked by keepOutlines. `close` and `interleaved`
 * are CLOSE_PAIR and INTERLEAVED, or a photo's.
 */
export function* settleClosePairs(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], lines?: ArrayLike<number>, close = CLOSE_PAIR, interleaved = INTERLEAVED, fills = close === CLOSE_PAIR): Pauses<void> {
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  // Each colour's pixels, so a pair costs only as much as the two of them cover (a photo's 24 clusters make dozens of close pairs).
  const of = pixelsOf(labels, colors.length)
  // The pair a pixel was last reached for, so each is walked once per pair.
  const reached = new Int32Array(labels.length)
  let pair = 0
  for (let a = 0; a < colors.length; a++)
    for (let b = a + 1; b < colors.length; b++) {
      const la = labs[a]
      const lb = labs[b]
      if (!la || !lb || !of[a].length || !of[b].length || dist(la, lb) >= close || la[0] >= CLOSE_PALE || lb[0] >= CLOSE_PALE) continue
      pair++
      const ab = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]]
      const apart = dist(la, lb)
      const at = new Float64Array(3)
      // A region is everything the two fill together (4-connected); marked painted lines keep their own.
      const inPair = (j: number) => (labels[j] === a || labels[j] === b) && !lines?.[j]
      const region = new Int32Array(of[a].length + of[b].length)
      let changed = false
      // Pieces that are their colour in the image, not a shade between the two, are fills of their own (flat art only: a photo's clusters are means).
      const real = fills ? yield* realPieces(labels, rgba, w, h, a, b, la, lb, of, inPair) : null
      const sum = [0, 0, 0]
      // The region being walked, kept between calls so a large one pauses part way (see pause.ts).
      const walking = { open: false, n: 0, k: 0, na: 0, edges: 0, loose: 0, along: 0, voters: 0 }
      /** Settles the regions seeded from `seeds[from]` on, for about EVERY pixels; where it stopped. A plain function (see pause.ts). */
      const settleFrom = (seeds: Int32Array, from: number) => {
        const p = pair
        let budget = EVERY + 1
        let next = from
        let { open, n, k, na, edges, loose, along, voters } = walking
        while (budget > 0) {
          if (!open) {
            if (next >= seeds.length) break
            const seed = seeds[next++]
            budget--
            if (reached[seed] === p || lines?.[seed]) continue
            n = 0
            region[n++] = seed
            reached[seed] = p
            k = na = edges = loose = along = voters = 0
            sum[0] = sum[1] = sum[2] = 0
            open = true
          }
          for (; k < n && budget > 0; k++, budget--) {
            const i = region[k]
            const x = i % w
            if (labels[i] === a) na++
            if (!real?.[i]) {
              loose++
              if (!fills) for (let c = 0; c < 3; c++) sum[c] += rgba[i * 4 + c]
              else {
                // Where it lies from one colour (0) to the other (1), when it lies near the line between them.
                oklabInto(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], at, 0)
                const p0 = at[0] - la[0]
                const p1 = at[1] - la[1]
                const p2 = at[2] - la[2]
                const t = (p0 * ab[0] + p1 * ab[1] + p2 * ab[2]) / (apart * apart)
                if (p0 * p0 + p1 * p1 + p2 * p2 - t * t * apart * apart < (BETWEEN * apart) ** 2) (along += t), voters++
              }
            }
            const right = x < w - 1 ? i + 1 : -1
            const down = i + w < w * h ? i + w : -1
            if (right >= 0 && inPair(right) && labels[right] !== labels[i] && !(real?.[i] && real[right])) edges++
            if (down >= 0 && inPair(down) && labels[down] !== labels[i] && !(real?.[i] && real[down])) edges++
            if (right >= 0 && reached[right] !== p && inPair(right)) (reached[right] = p), (region[n++] = right)
            if (down >= 0 && reached[down] !== p && inPair(down)) (reached[down] = p), (region[n++] = down)
            if (x > 0 && reached[i - 1] !== p && inPair(i - 1)) (reached[i - 1] = p), (region[n++] = i - 1)
            if (i >= w && reached[i - w] !== p && inPair(i - w)) (reached[i - w] = p), (region[n++] = i - w)
          }
          if (k < n) break
          open = false
          const nb = n - na
          if (!na || !nb || !loose || edges <= interleaved * Math.min(na, nb)) continue
          let to: number
          if (fills) to = (voters ? along <= voters / 2 : na >= nb) ? a : b
          else {
            const mean = oklab([sum[0] / loose, sum[1] / loose, sum[2] / loose])
            to = dist(mean, la) <= dist(mean, lb) ? a : b
          }
          for (let j = 0; j < n; j++) if (!real?.[region[j]]) labels[region[j]] = to
          changed = true
        }
        Object.assign(walking, { open, n, k, na, edges, loose, along, voters })
        return next
      }
      for (const seeds of [of[a], of[b]])
        for (let k = 0; k < seeds.length || walking.open; ) {
          k = settleFrom(seeds, k)
          yield
        }
      if (changed) {
        yield
        const all = new Int32Array(of[a].length + of[b].length)
        all.set(of[a])
        all.set(of[b], of[a].length)
        of[a] = labelled(all, labels, a)
        yield
        of[b] = labelled(all, labels, b)
      }
    }
}

/** Two palette colours closer than this (OKLab) can split one thin stroke between them, a length of each. */
const STEM_PAIR = 0.1
/** A stroke is no wider than this, in pixels. */
const STEM_WIDEST = 8
/** It holds at least this many pixels of each colour: fewer is an edge's fringe, which `splitFringes` and the specks pass see to. */
const STEM_MIN = 8
/**
 * And no more than this share of the two colors' pixels in it lies against a broad shape of either: a strip along a
 * broad shape's rim is thin and long too, but it is that shape's shading, not a stroke. (A broad shape of some other
 * color beside it says nothing: a stem crossing a pot lies against the pot all along.)
 */
const STEM_TOUCH = 0.15
/** A stroke whose pixels lie on the whole within this of halfway between the two (0–1) takes the one more of them were labelled. */
const STEM_EVEN = 0.1

/**
 * A thin stroke in a shade between two palette colours takes one of them, end to end. A vine's stems (#506827 fading
 * to #5f7628) lay between a still life's dark green and its mid green, 0.093 apart: too far for `settleClosePairs`,
 * and each stretch took whichever it was nearer, so a stem came out in lengths of both with a slanted seam between
 * them, and a branch outside the window as a patchwork. Colours chained by pairs under STEM_PAIR count as one ink
 * here; of what they cover together, each thin, long part (`thinParts`, STEM_WIDEST) that holds two close colours
 * (STEM_MIN of each) gives both to the one their pixels lie nearer on the whole, asked as `settleClosePairs` asks
 * (BETWEEN). Broad shapes keep their colours, so a leaf and its stem still part where they meet, and a vein inside
 * a leaf is part of the leaf here, not a stroke. Flat art only; a photo's lines are `settleLines`'.
 */
export function* settleStems(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], lines?: ArrayLike<number>): Pauses<void> {
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const nc = colors.length
  const close = (a: number, b: number) => {
    const la = labs[a]
    const lb = labs[b]
    return !!la && !!lb && la[0] < CLOSE_PALE && lb[0] < CLOSE_PALE && dist(la, lb) < STEM_PAIR
  }
  // Inks: colours chained by close pairs. A colour with no close one has no stroke to share.
  const ink = Array.from({ length: nc }, (_, l) => l)
  const root = (l: number) => {
    while (ink[l] !== l) l = ink[l]
    return l
  }
  const paired = new Uint8Array(nc)
  for (let a = 0; a < nc; a++)
    for (let b = a + 1; b < nc; b++)
      if (close(a, b)) {
        paired[a] = paired[b] = 1
        ink[root(b)] = root(a)
      }
  if (!paired.includes(1)) return
  const n = w * h
  const inks = new Int32Array(n)
  inksOf()
  yield
  const { thin, thick } = yield* thinPartSteps(inks, w, h, (l) => l >= 0, STEM_WIDEST)
  yield
  thinOnly()
  const parts = components(inks, w, h, (l) => l >= 0)
  yield
  const np = parts.compArea.length
  const { held, shared, ns, total } = measure()
  if (!ns) return
  const { start, pixels } = lists()
  const at = new Float64Array(3)
  for (let c = 0; c < np; c++) {
    if (shared[c] < 0) continue
    settle(c)
    yield
  }

  // The loops, in plain functions (see pause.ts).

  function inksOf() {
    for (let i = 0; i < n; i++) inks[i] = paired[labels[i]] && !lines?.[i] ? root(labels[i]) : VOID
  }

  function thinOnly() {
    for (let i = 0; i < n; i++) if (!thin[i]) inks[i] = VOID
  }

  /** Each part's pixels of each colour, and the parts that hold two close colours. */
  function measure() {
    // Each part's pixels of each colour.
    const held = new Int32Array(np * nc)
    for (let i = 0; i < n; i++) if (parts.comp[i] !== VOID) held[parts.comp[i] * nc + labels[i]]++
    // The parts that hold two close colours, with their pixels.
    const shared = new Int32Array(np).fill(-1)
    let ns = 0
    let total = 0
    for (let c = 0; c < np; c++) {
      let two = false
      for (let a = 0; a < nc && !two; a++) if (held[c * nc + a] >= STEM_MIN) for (let b = a + 1; b < nc && !two; b++) if (held[c * nc + b] >= STEM_MIN && close(a, b)) two = true
      if (!two) continue
      shared[c] = ns++
      total += parts.compArea[c]
    }
    return { held, shared, ns, total }
  }

  /** Those parts' pixels, part by part. */
  function lists() {
    const start = new Int32Array(ns + 1)
    for (let c = 0; c < np; c++) if (shared[c] >= 0) start[shared[c] + 1] = parts.compArea[c]
    for (let k = 0; k < ns; k++) start[k + 1] += start[k]
    const pixels = new Int32Array(total)
    const fill = start.slice(0, ns)
    for (let i = 0; i < n; i++) {
      const c = parts.comp[i]
      if (c !== VOID && shared[c] >= 0) pixels[fill[shared[c]]++] = i
    }
    return { start, pixels }
  }

  /** Part `c`'s close colours each given to the one their pixels lie nearer. */
  function settle(c: number) {
    const k = shared[c]
    for (let a = 0; a < nc; a++)
      for (let b = a + 1; b < nc; b++) {
        if (held[c * nc + a] < STEM_MIN || held[c * nc + b] < STEM_MIN || !close(a, b)) continue
        const la = labs[a]!
        const lb = labs[b]!
        const ab = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]]
        const apart = dist(la, lb)
        // Lying against a broad shape of either color along too much of their length: that shape's rim, not a stroke.
        let both = 0
        let against = 0
        const broad = (i: number) => thick[i] && (labels[i] === a || labels[i] === b)
        for (let j = start[k]; j < start[k + 1]; j++) {
          const i = pixels[j]
          if (labels[i] !== a && labels[i] !== b) continue
          both++
          const x = i % w
          if ((x > 0 && broad(i - 1)) || (x < w - 1 && broad(i + 1)) || (i >= w && broad(i - w)) || (i + w < n && broad(i + w))) against++
        }
        if (against > STEM_TOUCH * both) continue
        let along = 0
        let voters = 0
        for (let j = start[k]; j < start[k + 1]; j++) {
          const i = pixels[j]
          if (labels[i] !== a && labels[i] !== b) continue
          oklabInto(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], at, 0)
          const p0 = at[0] - la[0]
          const p1 = at[1] - la[1]
          const p2 = at[2] - la[2]
          const t = (p0 * ab[0] + p1 * ab[1] + p2 * ab[2]) / (apart * apart)
          if (p0 * p0 + p1 * p1 + p2 * p2 - t * t * apart * apart < (BETWEEN * apart) ** 2) (along += t), voters++
        }
        // A shade near the middle is a toss-up: then the color more of its pixels were given.
        const even = !voters || Math.abs(along / voters - 0.5) < STEM_EVEN
        const to = (even ? held[c * nc + a] >= held[c * nc + b] : along <= voters / 2) ? a : b
        const from = to === a ? b : a
        for (let j = start[k]; j < start[k + 1]; j++) if (labels[pixels[j]] === from) labels[pixels[j]] = to
        held[c * nc + to] += held[c * nc + from]
        held[c * nc + from] = 0
      }
  }
}

/** A piece of one of a close pair's colours counts as a fill of its own from this many pixels: smaller, its mean says little. */
const REAL_AREA = 32
/** Such a piece's mean lies no further than this share of the way from its own colour to the other's; a shade between the two lies near the middle. */
const REAL_SHARE = 0.25
/** And across its edge with the other colour the image steps by at least this share of the way between them, measured two pixels in on each side. */
const REAL_STEP = 0.6
/**
 * A piece that lies beside the other color along no more than this share of its outline is no band of a fade, which runs along the next band
 * for most of its length (0.39 to 0.71 of the outline in a soft shadow's bands): for it a softer step will do, REAL_SOFT of the way, what a
 * JPEG leaves of a hard edge between colors this close. A pot's soil (0.066 from the leaves that hang over one end of it, 0.18 of its
 * outline, a step of 0.57) was not a fill by REAL_STEP, and neither were the leaves (0.54 to 0.59): the soil turned the leaves' green.
 */
const REAL_BESIDE = 0.25
const REAL_SOFT = 0.5

/**
 * The pixels of a close pair's colours that `settleClosePairs` leaves alone: pieces (4-connected, one colour) that are
 * that colour in the image and meet the other at a step. A terracotta pot's shadow under its rim (#ae4615, 8 px wide,
 * on #d15c26) is 0.06 from the pot, and one blotched patch elsewhere on the pot took the whole pot, shadow and all, to
 * one colour. The shadow's mean lies at its own colour and the image steps across its edge, so it is a fill; a shade
 * between the two that noise splits lies near the middle, and a fade's bands run into each other without a step (a
 * soft shadow's bands stayed four fills where they had been two).
 */
function* realPieces(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, a: number, b: number, la: Rgb, lb: Rgb, of: Int32Array[], inPair: (j: number) => boolean): Pauses<Uint8Array> {
  const real = new Uint8Array(labels.length)
  const seen = new Uint8Array(labels.length)
  const d = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]]
  const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  const stack: number[] = []
  const sum = [0, 0, 0]
  // The piece being measured, kept between calls so a large one pauses part way (see pause.ts):
  // walking it (1), going round its outline (2), or neither (0); how far through it, and what its outline holds so far.
  const piece = { phase: 0, k: 0, o: 0, step: 0, edges: 0, around: 0 }
  for (const l of [a, b])
    for (let k = 0; k < of[l].length || piece.phase; ) {
      k = piecesFrom(l, k)
      yield
    }
  return real

  /** How far along the way from colour `l` to the other the pixel `i` lies. */
  function along(i: number, l: number) {
    const q = oklab([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]])
    const v = ((q[0] - la[0]) * d[0] + (q[1] - la[1]) * d[1] + (q[2] - la[2]) * d[2]) / dd
    return l === b ? 1 - v : v
  }

  /** Measures the pieces of `l` seeded from `of[l][from]` on, for about EVERY pixels; where it stopped. A plain function (see pause.ts). */
  function piecesFrom(l: number, from: number) {
    let budget = EVERY + 1
    let next = from
    let { phase, k, o, step, edges, around } = piece
    while (budget > 0) {
      if (!phase) {
        if (next >= of[l].length) break
        const seed = of[l][next++]
        budget--
        if (seen[seed] || !inPair(seed)) continue
        stack.length = 0
        stack.push(seed)
        seen[seed] = 1
        sum[0] = sum[1] = sum[2] = 0
        phase = 1
        k = 0
      }
      if (phase === 1) {
        for (; k < stack.length && budget > 0; k++, budget--) {
          const i = stack[k]
          const x = i % w
          for (let c = 0; c < 3; c++) sum[c] += rgba[i * 4 + c]
          for (let q = 0; q < 4; q++) {
            const j = q === 0 ? (x < w - 1 ? i + 1 : -1) : q === 1 ? (i + w < w * h ? i + w : -1) : q === 2 ? (x > 0 ? i - 1 : -1) : i - w
            if (j >= 0 && !seen[j] && labels[j] === l && inPair(j)) (seen[j] = 1), stack.push(j)
          }
        }
        if (k < stack.length) break
        phase = 0
        const n = stack.length
        if (n < REAL_AREA) continue
        const m = oklab([sum[0] / n, sum[1] / n, sum[2] / n])
        // How far along the way from its own colour to the other the piece's mean lies.
        let t = ((m[0] - la[0]) * d[0] + (m[1] - la[1]) * d[1] + (m[2] - la[2]) * d[2]) / dd
        if (l === b) t = 1 - t
        if (t > REAL_SHARE) continue
        // And it meets the other colour at a step, where a fade's bands run into each other.
        o = l === a ? b : a
        phase = 2
        k = step = edges = around = 0
      }
      for (; k < stack.length && budget > 0; k++, budget--) {
        const i = stack[k]
        const x = i % w
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx
          const j = i + dx + dy * w
          // Its whole outline, to see how much of it lies beside the other color.
          if (nx < 0 || nx >= w || j < 0 || j >= w * h || labels[j] !== l) around++
          if (nx < 0 || nx >= w || j < 0 || j >= w * h || labels[j] !== o || !inPair(j)) continue
          // Two pixels in on each side where there are two, past the soft pixel at the edge.
          const x2 = x - dx
          const i2 = i - dx - dy * w
          const inner = x2 >= 0 && x2 < w && i2 >= 0 && i2 < w * h && labels[i2] === l ? i2 : i
          const x3 = nx + dx
          const j2 = j + dx + dy * w
          const outer = x3 >= 0 && x3 < w && j2 >= 0 && j2 < w * h && labels[j2] === o ? j2 : j
          step += along(outer, l) - along(inner, l)
          edges++
        }
      }
      if (k < stack.length) break
      phase = 0
      if (edges && step / edges < (edges <= REAL_BESIDE * around ? REAL_SOFT : REAL_STEP)) continue
      for (const i of stack) real[i] = 1
    }
    Object.assign(piece, { phase, k, o, step, edges, around })
    return next
  }
}

/**
 * The two fills either side of a fringe differ by at least this much in brightness, or in one chroma channel (0–255). At 48, what an edge read
 * between pixels needs, a dark olive leaf on a terracotta pot (39 apart) was left out and kept a notch in its edge.
 */
const FRINGE_CONTRAST = 32
/** A fringe pixel's brightness and its two chroma channels lie between the two fills', give or take this (0–255): a mix of them, not a third colour. */
const FRINGE_MARGIN = 12
/** The fills are found within this many pixels either way: a JPEG spreads an edge's colour over two or three. */
const FRINGE_REACH = 2
/** And each goes on for this many pixels more: an edge has a fill each side, where a ramp's thin bands follow one another. */
const FRINGE_DEEP = 2
/** A pixel within this much (per channel) of its own palette colour is that colour, not a blend: a thin line in a colour between its neighbours stays. */
const FRINGE_OWN = 16
const FRINGE_DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]] as const

/**
 * JPEGs: the blend between two fills, labelled as a third colour, goes to the two fills pixel by pixel. A JPEG keeps
 * colour at half resolution and brightness at full, so where dark green meets orange the pixels beside the edge come
 * out brown: nearest the palette's brown, in a fringe none to two pixels wide. `mergeSpecks` and `mergeSlivers`
 * folded each piece of it whole into whichever fill its colour was nearer, so the edge stepped in and out by the
 * fringe's width (a leaf's edge on a terracotta pot was ragged, its stem knotted). Brightness says where the edge
 * is: a pixel with a fill each side (FRINGE_REACH, FRINGE_DEEP), the two FRINGE_CONTRAST apart, whose own colour
 * lies between theirs in brightness and in both chroma channels (FRINGE_MARGIN) and is not solidly its label's
 * (FRINGE_OWN), takes the fill it is nearer in brightness. Two fills as bright as each other but FRINGE_CONTRAST
 * apart in a chroma channel (a mid-green leaf on the same pot, 14 apart in brightness and 67 in red-difference) are
 * told by all three channels together: coarser, since the colour is at half resolution, but the leaf's edge no
 * longer steps by the fringe's width. Of several such pairs around it, the one with most contrast.
 * Not painted lines marked in `lines`, and not images saved without loss, whose blends `labelPalette` reads exactly.
 */
export function* splitFringes(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], lines?: ArrayLike<number>): Pauses<void> {
  // Each colour as brightness and the two chroma channels a JPEG stores.
  const ycc = (r: number, g: number, b: number): Rgb => [0.299 * r + 0.587 * g + 0.114 * b, -0.169 * r - 0.331 * g + 0.5 * b, 0.5 * r - 0.419 * g - 0.081 * b]
  const of = colors.map((c, l) => (c && drawn[l] ? ycc(...hexToRgb(c)) : null))
  const rgbs = colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null))
  const from = labels.slice()
  // Row by row, in a plain function (see pause.ts).
  yield* rows(0, h, (y) => {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const c = from[i]
      if (!of[c] || lines?.[i]) continue
      const own = rgbs[c]!
      if (Math.abs(rgba[i * 4] - own[0]) <= FRINGE_OWN && Math.abs(rgba[i * 4 + 1] - own[1]) <= FRINGE_OWN && Math.abs(rgba[i * 4 + 2] - own[2]) <= FRINGE_OWN) continue
      const p = ycc(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])
      let best = -1
      let bestContrast = 0
      for (const [dx, dy] of FRINGE_DIRS) {
        // The first other colour each way, within reach.
        const side = (sx: number, sy: number) => {
          for (let k = 1; k <= FRINGE_REACH; k++) {
            const nx = x + sx * k
            const ny = y + sy * k
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) return -1
            const l = from[ny * w + nx]
            if (l === c) continue
            // And it goes on being that colour: an edge has a fill each side, a ramp's bands follow one another.
            for (let m = 1; m <= FRINGE_DEEP; m++) {
              const fx = nx + sx * m
              const fy = ny + sy * m
              if (fx < 0 || fy < 0 || fx >= w || fy >= h || from[fy * w + fx] !== l) return -1
            }
            return l
          }
          return -1
        }
        const a = side(dx, dy)
        const b = a < 0 ? -1 : side(-dx, -dy)
        if (a < 0 || b < 0 || a === b) continue
        const A = of[a]
        const B = of[b]
        if (!A || !B) continue
        // Brightness, or where the two are as bright (a green leaf on terracotta), the chroma channel they differ most in.
        const light = Math.abs(A[0] - B[0])
        const contrast = Math.max(light, Math.abs(A[1] - B[1]), Math.abs(A[2] - B[2]))
        if (contrast < FRINGE_CONTRAST || contrast <= bestContrast) continue
        let blend = true
        for (let k = 0; k < 3; k++) if (p[k] < Math.min(A[k], B[k]) - FRINGE_MARGIN || p[k] > Math.max(A[k], B[k]) + FRINGE_MARGIN) blend = false
        if (!blend) continue
        bestContrast = contrast
        if (light >= FRINGE_CONTRAST) best = Math.abs(p[0] - A[0]) <= Math.abs(p[0] - B[0]) ? a : b
        else {
          // By all three channels together: which fill it lies nearer along the line between them.
          let dot = 0
          let len = 0
          for (let k = 0; k < 3; k++) (dot += (p[k] - A[k]) * (B[k] - A[k])), (len += (B[k] - A[k]) ** 2)
          best = dot <= len / 2 ? a : b
        }
      }
      if (best >= 0) labels[i] = best
    }
  })
}

/** An edge pixel moves across when it lies no further than this (0–1) of the way in brightness from the fill beside it to its own. */
const EDGE_NEAR = 0.4
/** The fill it moves to goes on this many pixels from it, and its own this many past it: an edge between two fills, not a thin line's side. */
const EDGE_INTO = 3
const EDGE_OWN = 2
/** And five of the eight around it are its own: a straight stretch of edge, not a corner, a line's end or the step of a slanted line two pixels wide. */
const EDGE_AROUND = 5

/**
 * JPEGs: the last pixel of an edge goes to the fill it is as bright as. `splitFringes` shares out a blend that got a
 * third color; a blend labelled as one of the two fills themselves, or a piece of fringe that the specks pass folded
 * whole into the fill of nearer color, stays where it fell. A saucer's rim (4 px, orange) ended against a dark
 * leaf: an 8 px block's edge left one column inside the leaf brownish, labelled like the rim, and the rim cut a
 * notch one to two pixels deep into the leaf's edge. After the clean-up, where a pixel has another fill beside it
 * that goes on EDGE_INTO pixels and its own goes on EDGE_OWN past it, the two FRINGE_CONTRAST apart in brightness,
 * and the pixel lies within EDGE_NEAR of the way from the other fill to its own, it is the other's. One pixel, once:
 * the fitted edge is then read between pixels as before.
 * Not painted lines marked in `lines`, and not images saved without loss. Whether any pixel moved.
 */
export function settleEdges(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], lines?: ArrayLike<number>): boolean {
  let moved = false
  const light = colors.map((c, l) => {
    if (!c || !drawn[l]) return -1
    const [r, g, b] = hexToRgb(c)
    return 0.299 * r + 0.587 * g + 0.114 * b
  })
  const from = labels.slice()
  // The eight around a pixel, in a ring: each beside the next.
  const AROUND = [-w - 1, -w, -w + 1, 1, w + 1, w, w - 1, -1]
  const sides = [1, -1, w, -w]
  for (let y = EDGE_INTO; y < h - EDGE_INTO; y++)
    for (let x = EDGE_INTO; x < w - EDGE_INTO; x++) {
      const i = y * w + x
      const own = from[i]
      if (light[own] < 0 || lines?.[i]) continue
      for (const d of sides) {
        const other = from[i - d]
        if (other === own || light[other] < 0 || Math.abs(light[other] - light[own]) < FRINGE_CONTRAST) continue
        let goesOn = true
        for (let k = 2; k <= EDGE_INTO && goesOn; k++) if (from[i - k * d] !== other) goesOn = false
        for (let k = 1; k <= EDGE_OWN && goesOn; k++) if (from[i + k * d] !== own) goesOn = false
        if (!goesOn) continue
        // Where a third fill meets the two, the pixel is at their junction, and moving it puts a jog there: only a spur's
        // tip goes. Elsewhere, only a pixel on a straight stretch of the edge.
        let third = false
        let around = 0
        for (const q of AROUND) {
          if (from[i + q] === own) around++
          else if (from[i + q] !== other) third = true
        }
        if (third ? +(from[i - 1] === own) + +(from[i + 1] === own) + +(from[i - w] === own) + +(from[i + w] === own) > 1 : around < EDGE_AROUND) continue
        // Its own fill stays in one piece without it: a thin line's pixel, which holds the line together, does not go.
        let runs = 0
        for (let k = 0; k < 8; k++) {
          if (from[i + AROUND[k]] !== own || from[i + AROUND[(k + 7) % 8]] === own) continue
          // A run of its own starts here; one that is a lone corner touches the pixel at a point only.
          if (k % 2 === 1 || from[i + AROUND[(k + 1) % 8]] === own) runs++
        }
        if (runs > 1) continue
        const p = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
        if ((p - light[other]) / (light[own] - light[other]) < EDGE_NEAR) {
          labels[i] = other
          moved = true
          break
        }
      }
    }
  return moved
}

/** A line of ink in a photo is no wider than this, in pixels (a 2048 px drawing's outline was 9–11); more in a larger image, in step with its long edge. */
const SHADE_LINE_WIDEST = 16
const SHADE_LINE_AT = 2048
/**
 * This share of a line's region is thin, long parts: an outline's were
 * 0.66–1, a drawing's fills 0–0.1, a cat's fur 0.33. (Its own number, not
 * Outline art's LINE_SHARE, which the fur passes.)
 */
const SHADE_LINE_SHARE = 0.5
/**
 * The colours a line's region holds are no further apart than this (OKLab):
 * an outline's five near-blacks were 0.078 end to end. Past it the chain is a
 * ramp, shading along a thin feature (a bar from #1e1e1e to #3c3c3c is 0.12),
 * however evenly its pixels sit around their mean.
 */
const SHADE_EXTENT = 0.1
/** Pixels further than this (OKLab) from their region's mean are another shade: a drawing's two tints of shading were 0.05 apart. */
const SHADE_SPREAD = 0.05
/** One shade has at most this share of such pixels: ink's anti-aliased rims gave 0.03–0.05, a cat's fur 0.3–0.5. */
const SHADE_STRAYS = 0.2

/**
 * Photos (Poster): a line drawn in one ink takes one colour, end to end.
 * `settleClosePairs` settles two clusters at a time, so of the five an outline
 * was blotched with, each stretch went to whichever of its two was nearer: the
 * line came out in two or three near-blacks, lengths of each side by side,
 * with a kink where each seam met the line's edge and a step in its width
 * (each claims the soft rim differently). Here the blotched regions of every
 * close pair are joined where they overlap, so a chain of clusters along one
 * line is one region, and the region takes the colour, of those it holds,
 * nearest its mean. A chain can also drift a long way (a cat's fur ran through
 * 17 clusters, a pot's two tints through the one between them), so only a
 * region that is a line settles: SHADE_LINE_SHARE of it in thin, long parts,
 * its colours within SHADE_EXTENT of each other, and its pixels one shade
 * (SHADE_STRAYS). The rest is left to `settleClosePairs`.
 */
export function* settleLines(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], lines?: ArrayLike<number>): Pauses<void> {
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const of = pixelsOf(labels, colors.length)
  const reached = new Int32Array(labels.length)
  // The region each pixel is joined into (union-find); -1 while it is in none.
  const parent = new Int32Array(labels.length).fill(-1)
  const find = (i: number) => {
    let r = i
    while (parent[r] !== r) r = parent[r]
    while (parent[i] !== r) {
      const next = parent[i]
      parent[i] = r
      i = next
    }
    return r
  }
  let pair = 0
  let any = false
  for (let a = 0; a < colors.length; a++)
    for (let b = a + 1; b < colors.length; b++) {
      const la = labs[a]
      const lb = labs[b]
      if (!la || !lb || !of[a].length || !of[b].length || dist(la, lb) >= PHOTO_CLOSE_PAIR || la[0] >= CLOSE_PALE || lb[0] >= CLOSE_PALE) continue
      pair++
      const inPair = (j: number) => (labels[j] === a || labels[j] === b) && !lines?.[j]
      const region = new Int32Array(of[a].length + of[b].length)
      // The region being walked, kept between calls so a large one pauses part way (see pause.ts).
      const walking = { open: false, n: 0, k: 0, na: 0, edges: 0 }
      /** Joins the regions seeded from `seeds[from]` on, for about EVERY pixels; where it stopped. A plain function (see pause.ts). */
      const joinFrom = (seeds: Int32Array, from: number) => {
        const p = pair
        let budget = EVERY + 1
        let next = from
        let { open, n, k, na, edges } = walking
        while (budget > 0) {
          if (!open) {
            if (next >= seeds.length) break
            const seed = seeds[next++]
            budget--
            if (reached[seed] === p || lines?.[seed]) continue
            n = 0
            region[n++] = seed
            reached[seed] = p
            k = na = edges = 0
            open = true
          }
          for (; k < n && budget > 0; k++, budget--) {
            const i = region[k]
            const x = i % w
            if (labels[i] === a) na++
            const right = x < w - 1 ? i + 1 : -1
            const down = i + w < w * h ? i + w : -1
            if (right >= 0 && inPair(right) && labels[right] !== labels[i]) edges++
            if (down >= 0 && inPair(down) && labels[down] !== labels[i]) edges++
            if (right >= 0 && reached[right] !== p && inPair(right)) (reached[right] = p), (region[n++] = right)
            if (down >= 0 && reached[down] !== p && inPair(down)) (reached[down] = p), (region[n++] = down)
            if (x > 0 && reached[i - 1] !== p && inPair(i - 1)) (reached[i - 1] = p), (region[n++] = i - 1)
            if (i >= w && reached[i - w] !== p && inPair(i - w)) (reached[i - w] = p), (region[n++] = i - w)
          }
          if (k < n) break
          open = false
          const nb = n - na
          if (!na || !nb || edges <= PHOTO_INTERLEAVED * Math.min(na, nb)) continue
          any = true
          let root = -1
          for (let j = 0; j < n; j++) {
            const i = region[j]
            if (parent[i] < 0) parent[i] = root < 0 ? (root = i) : root
            else {
              const r = find(i)
              if (root < 0) root = r
              else if (r !== root) parent[r] = root
            }
          }
        }
        Object.assign(walking, { open, n, k, na, edges })
        return next
      }
      for (const seeds of [of[a], of[b]])
        for (let k = 0; k < seeds.length || walking.open; ) {
          k = joinFrom(seeds, k)
          yield
        }
    }
  if (!any) return
  yield
  // Number the joined regions, with the colours each holds. Two colours are one pair's region, which `settleClosePairs` settles the same way.
  const { part, has } = numbered()
  // Measure each: its area, how much of it is thin and long, its mean colour, the pixels far from that.
  const np = has.length
  yield
  const { thin } = yield* thinPartSteps(part, w, h, (l) => l >= 0, Math.max(SHADE_LINE_WIDEST, Math.round((SHADE_LINE_WIDEST * Math.max(w, h)) / SHADE_LINE_AT)))
  yield
  settle()

  // The loops, in plain functions (see pause.ts).

  function numbered() {
    const ids = new Map<number, number>()
    const has: Set<number>[] = []
    const part = new Int32Array(labels.length).fill(VOID)
    for (let i = 0; i < labels.length; i++) {
      if (parent[i] < 0) continue
      const r = find(i)
      let id = ids.get(r)
      if (id === undefined) ids.set(r, (id = has.push(new Set()) - 1))
      part[i] = id
      has[id].add(labels[i])
    }
    for (let i = 0; i < labels.length; i++) if (part[i] !== VOID && has[part[i]].size < 3) part[i] = VOID
    return { part, has }
  }

  /** Each line, measured, to the colour of its own it is nearest. */
  function settle() {
    const area = new Int32Array(np)
    const inLines = new Int32Array(np)
    const sum = new Float64Array(np * 3)
    for (let i = 0; i < labels.length; i++) {
      const c = part[i]
      if (c < 0) continue
      area[c]++
      if (thin[i]) inLines[c]++
      for (let k = 0; k < 3; k++) sum[c * 3 + k] += rgba[i * 4 + k]
    }
    const extent = (held: Set<number>) => {
      let most = 0
      for (const p of held) for (const q of held) if (p < q) most = Math.max(most, dist(labs[p]!, labs[q]!))
      return most
    }
    const line = Array.from(area, (n, c) => n > 0 && inLines[c] >= SHADE_LINE_SHARE * n && extent(has[c]) <= SHADE_EXTENT)
    const means = Array.from(area, (n, c) => oklab([sum[c * 3] / n, sum[c * 3 + 1] / n, sum[c * 3 + 2] / n]))
    const strays = new Int32Array(np)
    for (let i = 0; i < labels.length; i++) {
      const c = part[i]
      if (c >= 0 && line[c] && dist(oklab([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]), means[c]) > SHADE_SPREAD) strays[c]++
    }
    const to = new Int32Array(np).fill(-1)
    for (let c = 0; c < np; c++) {
      if (!line[c] || strays[c] > SHADE_STRAYS * area[c]) continue
      let nearest = Infinity
      for (const l of [...has[c]].sort((p, q) => p - q)) {
        const d = dist(means[c], labs[l]!)
        if (d < nearest) (nearest = d), (to[c] = l)
      }
    }
    for (let i = 0; i < labels.length; i++) {
      const c = part[i]
      if (c >= 0 && to[c] >= 0) labels[i] = to[c]
    }
  }
}
