/**
 * The clean-up passes over the labels (#361), declared in the order they run: when each runs, what it needs from
 * the passes before it, and what it leaves for the ones after. Every pass rewrites the labels in place; the order
 * is the reasons below, one per pass, and changing it changes traces.
 *
 * Three lists, one a stage. SETTLE (palette mode, not pixel art) settles one shade split between close colors,
 * before any piece is judged by its size; CLEAN takes out spurs, specks and slivers and settles what is left;
 * REGIONS works on whole regions (gradients, faint shading and strokes, thin lines, measured colors), after which
 * the regions are final and fitted (fitting.ts).
 *
 * The regions of the labels are found when a pass asks for them and kept until a pass changes a label
 * (`RegionMap`): `regions`, of the drawn labels, which the regions stage and fitting read, and `pieces`, of every
 * label, which the specks and slivers read. A pass that changed nothing hands on the regions it found.
 */
import { hexToRgb, oklab, type Rgb } from './palette'
import { faintShadeSteps, shadingSteps, type Gradient } from './gradient'
import { passHook, stage } from './stages'
import { within, type Pauses } from './pause'
import { thinLineSteps, type ThinLine } from './ridges'
import { RegionMap, VOID } from './regions'
import { closeInkGaps, mergedInto, mergeLabels } from './labels'
import { despur, GROWN_MOST, joinDashes, joinDiagonals, keepGlints, mergeSlivers, mergeSpeckSteps, sizesAt, STAND_OUT, STAND_OUT_LOSSY, type CleanSizes, type Marks } from './specks'
import { PHOTO_CLOSE_PAIR, PHOTO_INTERLEAVED, settleClosePairs, settleEdges, settleLines, settleStems, splitFringes } from './settle'
import { faintStrokeSteps } from './veins'
import { splitNecks } from './necks'
import { fadedLines } from './faded'
import { joinTapers } from './tapers'
import { fadedEnds, ownPatches } from './shadows'
import { seamLines } from './seams'
import { joinSameShade, ownShadeSteps } from './recolor'
import { parsePath, type Pt, type Subpath } from './path'
import { hairlinesOf, strokesOf } from './strokes'
import type { InlayOptions, InlayPath, TraceStage, TraceStep } from './inlay'

/** What the passes share from the start: the image, the options, and the labels they rewrite in place. */
export type Labelled = {
  rgba: ArrayLike<number>
  w: number
  h: number
  o: InlayOptions
  labels: Int32Array
  /** Each label's color; the regions passes add colors (gradients, measured shades, thin lines). */
  colors: string[]
  drawn: boolean[]
  /** Flat art in palette mode (not a photo or pixel art): its edges are placed between pixels. */
  clean: boolean
  /** And saved without loss (`lossless`): its blends are read exactly, so the JPEG passes skip it. */
  exact: boolean
  /** The label each pixel had before your merges (-1 where it had the one it has), or null. */
  mergedFrom: Int32Array | null
  /** The regions of the drawn labels, and the pieces of every label, kept until a pass changes a label. */
  regions: RegionMap
  pieces: RegionMap
}

/** And from the clean-up on: its sizes, and what the passes found. */
export type Trace = Labelled & {
  /** Palette mode, a photo. */
  photo: boolean
  /** Each drawn label's color in OKLab (palette mode); `labs` the same, but not for photos. */
  allLabs: (Rgb | null)[] | undefined
  labs: (Rgb | null)[] | undefined
  /** The clean-up's sizes, and the speck size, in pixels². */
  sizes: CleanSizes
  speck: number
  /** What a small mark that stands out from what is around it is measured with (palette mode, not pixel art). */
  marks: Marks | undefined
  /** Outline art's lines. */
  lines: InlayPath[]
  /** The labels drawn as gradients, with their gradients. */
  gradientOf: Map<number, Gradient>
  /** The pixels of faint shading taken as one flat color, or null. */
  faintPx: Uint8Array | null
  /** Thin lines found in the image (ridges.ts). */
  thin: ThinLine[]
  /** The middles of the hairlines drawn as strokes, as points along each: the shapes under a stroke meet on it. */
  tracks: Pt[][]
  /** The pixels joinTapers followed out to a point (their centers): the fit holds such a point's corner to them. */
  tips: Pt[]
  /** The picture's lines were drawn by hand (hairlinesOf found much of them swelling): its small marks are fitted as curves, never as polygons or bars. */
  brushed: boolean
}

/** Each subpath as points along it, a curve in eight steps. */
function flatten(subs: Subpath[]): Pt[][] {
  return subs.map(({ nodes, closed }) => {
    const out: Pt[] = nodes.length ? [{ x: nodes[0].x, y: nodes[0].y }] : []
    // A closed line's last stretch runs back to its first node.
    for (let k = 1; k < nodes.length + (closed && nodes.length > 1 ? 1 : 0); k++) {
      const a = nodes[k - 1]
      const b = nodes[k % nodes.length]
      if (!a.out && !b.in) {
        out.push({ x: b.x, y: b.y })
        continue
      }
      const c1 = a.out ?? a
      const c2 = b.in ?? b
      for (let s = 1; s <= 8; s++) {
        const t = s / 8
        const u = 1 - t
        out.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y })
      }
    }
    return out
  })
}

/** One pass. */
type Pass<T> = {
  /** What it runs. */
  name: string
  /** When it runs. */
  when: (t: T) => boolean
  /** What it needs from the passes before it, and why it comes where it does. */
  needs: string
  /** What it leaves for the passes after it. */
  leaves: string
  /**
   * The pass, as a plain call or as steps (which pause, at `at` through the stage). Returns false when it changed
   * no label, so the regions found before it still stand; anything else, and they are found again when next asked.
   */
  run?: (t: T) => boolean | void
  steps?: (t: T) => Pauses<boolean | void>
  at?: number
  /** It keeps `pieces` up to date itself (it finds them again between its own rounds). */
  keepsPieces?: true
  /** A pause at this point of the stage before it, whether it runs or not. */
  pause?: number
  /** A pause at this point after it, when it changed the labels. */
  after?: number
  /** After it, run or not, the labels go to the stage hook (stages.ts, `npm run score:detail`) as this stage. */
  hook?: string
}

/** Run passes in order, each when its gate holds. */
function* runPasses<T extends Labelled>(stageName: TraceStage, passes: readonly Pass<T>[], t: T): Generator<TraceStep, void> {
  const hook = passHook()
  for (const p of passes) {
    if (p.pause !== undefined) yield { stage: stageName, done: p.pause }
    if (p.when(t) && !hook?.skip.has(p.name)) {
      const started = hook?.took && performance.now()
      const changed = p.steps ? yield* within(stageName, p.at!, p.steps(t)) : p.run!(t)
      if (started !== undefined) hook!.took!(p.name, performance.now() - started, changed !== false)
      if (changed !== false) {
        t.regions.changed()
        if (!p.keepsPieces) t.pieces.changed()
        if (p.after !== undefined) yield { stage: stageName, done: p.after }
      }
    }
    if (p.hook) stage(p.hook, t.labels, t.colors)
  }
}

/**
 * Settling, in palette mode except pixel art (stage `label`): one shade that the labels split between two close
 * colors, pixel by pixel, takes one of them, before the clean-up judges pieces by their size (a blotched patch
 * would be all specks).
 */
const SETTLE: readonly Pass<Labelled>[] = [
  {
    name: 'settleLines',
    // Not your own palette (`faint: false`): its every color was chosen, where a cluster is only a mean.
    when: ({ o }) => !!o.photo && o.faint !== false,
    needs: "A photo's labels as picked (clusters).",
    leaves: 'Each line blotched with a chain of close clusters in one color, end to end, before the pairs settle patch by patch.',
    steps: ({ labels, rgba, w, h, colors, o }) => settleLines(labels, rgba, w, h, colors, o.lines),
    at: 0.4,
  },
  {
    name: 'settleClosePairs (photo)',
    when: ({ o }) => !!o.photo && o.faint !== false,
    needs: 'The lines settled.',
    leaves: "Only clusters closer still than flat art's, and regions more blotched (PHOTO_CLOSE_PAIR), in one color.",
    steps: ({ labels, rgba, w, h, colors, o }) => settleClosePairs(labels, rgba, w, h, colors, o.lines, PHOTO_CLOSE_PAIR, PHOTO_INTERLEAVED),
    at: 0.6,
  },
  {
    name: 'settleClosePairs',
    when: ({ o }) => !o.photo,
    needs: "Flat art's labels as picked.",
    leaves: 'One shade split between two close colors, pixel by pixel, in one of them.',
    steps: ({ labels, rgba, w, h, colors, o }) => settleClosePairs(labels, rgba, w, h, colors, o.lines),
    at: 0.4,
  },
  {
    name: 'settleStems',
    when: ({ o }) => !o.photo,
    needs: 'The close pairs settled, which leaves a stem drawn between two colors as lengths of each.',
    leaves: "A stem in a shade between two of the palette's in one of them, end to end.",
    steps: ({ labels, rgba, w, h, colors, o }) => settleStems(labels, rgba, w, h, colors, o.lines),
    at: 0.7,
  },
  {
    name: 'splitFringes',
    when: ({ clean, exact }) => clean && !exact,
    needs: 'A JPEG; the shades settled, so a blend between two fills is the third color it was labeled.',
    leaves: 'Each such blend pixel given to the fill it is as bright as.',
    steps: ({ labels, rgba, w, h, colors, drawn, o }) => splitFringes(labels, rgba, w, h, colors, drawn, o.lines),
    pause: 0.9,
    at: 0.9,
  },
]

/** Clean-up (stage `clean`): spurs, specks and slivers, then pieces settled by their shade, and Outline art's lines. */
const CLEAN: readonly Pass<Trace>[] = [
  {
    name: 'joinDashes',
    // Not in a JPEG, whose corner blends are as much its noise as a line's: there it cost the benchmark's badge 0.04 points.
    when: ({ marks, exact }) => !!marks && exact,
    needs: 'An image saved without loss.',
    leaves: "A line labeled as dashes joined up, so the passes after it don't clean it away dash by dash.",
    run: ({ labels, w, h, rgba, colors, drawn, sizes }) => joinDashes(labels, w, h, rgba, colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null)), sizes),
  },
  {
    name: 'joinTapers',
    // A JPEG's flat art: there a point fades into blends the palette gives other colors (lossless art keeps its points).
    when: ({ marks, exact, o, photo }) => !!marks && !exact && !photo && !o.pixels,
    needs: 'The labels as the palette gave them, before any clean-up reads a fading point as specks.',
    leaves: 'A shape that narrows to a point joined to that point, and across the breaks where it dimmed, so the clean-up keeps it whole.',
    run: ({ labels, w, h, rgba, colors, drawn, o, tips }) => joinTapers(labels, w, h, o.given ?? rgba, colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null)), o.scale, tips),
  },
  {
    name: 'despur',
    // A lone pixel in pixel art is deliberate, not a stray.
    when: ({ o }) => !o.pixels,
    needs: "Dashes joined (a dash's end looks like a spur).",
    leaves: 'No pixel jutting out of an edge or nicked into one; a small mark that stands out is kept.',
    run: ({ labels, w, h, marks, labs }) => despur(labels, w, h, marks, labs),
    hook: 'despur',
  },
  {
    name: 'joinDiagonals',
    // Not photos: there it traded 2% less error for 5% more size (score:photos).
    when: ({ o }) => !o.pixels && !(o.mode === 'palette' && o.photo),
    needs: "Spurs gone, so a spur isn't joined on.",
    leaves: 'A one-pixel line at a slant joined at its corners, so it is no longer specks for mergeSpecks to erase.',
    // A JPEG's blur leaves a thin line's staircase between two colors, not one: joined there too (`speck`).
    run: ({ labels, w, h, rgba, drawn, speck, o, exact, pieces }) => joinDiagonals(labels, w, h, rgba, drawn, exact ? 0 : speck, o.given ?? rgba, pieces),
    pause: 0.1,
  },
  {
    name: 'keepGlints',
    when: ({ photo, allLabs, marks }) => (photo || !!marks) && !!allLabs,
    needs: "A photo's or flat art's pieces as they will be judged by size.",
    leaves: "A glint, or a small mark blurred into the palette's mid-tones (a core inside a ring of blends, all specks), as one region in its core's color, which mergeSpecks keeps.",
    steps: ({ labels, w, h, speck, allLabs, sizes, pieces, photo }) => keepGlints(labels, w, h, speck, allLabs!, sizes, pieces, !photo),
    at: 0.2,
    keepsPieces: true,
    pause: 0.2,
  },
  {
    name: 'mergeSpecks',
    when: () => true,
    needs: 'Shades settled and glints kept, so what is left that small is noise, unless it stands out.',
    leaves: 'No region under the speck size, but those that stand out from what is around them.',
    steps: ({ labels, w, h, speck, allLabs, photo, marks, sizes, pieces }) => mergeSpeckSteps(labels, w, h, speck, allLabs, photo, marks, sizes, pieces),
    at: 0.3,
    keepsPieces: true,
    hook: 'specks',
  },
  {
    name: 'ownPatches',
    // A JPEG's flat art: lossless art has no such blends, and a photo's shades are its own.
    when: ({ marks, exact, o, photo }) => !!marks && !exact && !photo && !o.pixels,
    needs: 'Specks merged, so what is left that small was kept for standing out.',
    leaves: 'A small patch whose pixels are nearer the shape beside it than the color it was named for, given to that shape.',
    run: ({ labels, w, h, rgba, colors, drawn, o, pieces }) => ownPatches(labels, w, h, o.given ?? rgba, colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null)), o.scale, pieces),
  },
  {
    name: 'fadedEnds',
    when: ({ marks, exact, o, photo }) => !!marks && !exact && !photo && !o.pixels,
    needs: 'Specks merged, so the pieces of a line\'s pale end are one region.',
    leaves: 'The faded end of a drawn line, named for a mid-tone, in the line\'s color.',
    run: ({ labels, w, h, rgba, colors, drawn, o, pieces }) => fadedEnds(labels, w, h, o.given ?? rgba, colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null)), o.scale, pieces),
  },
  {
    name: 'closeInkGaps',
    when: ({ o }) => o.mode === 'binary' && !!o.closeGaps,
    needs: "Line art's ink cleaned of specks, so a gap is between real ends.",
    leaves: 'Small breaks in a line joined; joins can close off a pocket of paper too small to keep, so specks again.',
    *steps(t) {
      const { labels, w, h, o, speck, sizes, pieces } = t
      if (!closeInkGaps(labels, w, h, o.scale)) return false
      pieces.changed()
      yield* mergeSpeckSteps(labels, w, h, speck, undefined, false, undefined, sizes, pieces)
    },
    at: 0.5,
    keepsPieces: true,
  },
  {
    name: 'mergeSlivers',
    when: ({ labs, o }) => !!labs && !o.pixels,
    needs: "Specks gone, so a sliver's neighbors are the shapes it lies between.",
    leaves: "Slivers of one ink's two shades folded together; a drawn line's pieces kept apart from the shapes it parts.",
    steps: ({ labels, w, h, labs, o, marks, sizes, pieces }) => mergeSlivers(labels, w, h, labs!, o.lines, marks, sizes, pieces),
    at: 0.6,
    keepsPieces: true,
    pause: 0.6,
    hook: 'slivers',
  },
  {
    name: 'joinSameShade',
    when: ({ clean }) => clean,
    needs: 'The pieces final in size, so each region is large enough to measure its shade.',
    leaves: 'A piece given the wrong one of two colors joined to the region beside it that is the same shade.',
    run: ({ labels, rgba, w, h, colors, drawn, regions }) => joinSameShade(labels, rgba, w, h, colors, drawn, regions),
    pause: 0.8,
  },
  {
    name: 'settleEdges',
    when: ({ clean, exact }) => clean && !exact,
    needs: 'A JPEG; the clean-up done, which can leave an edge pixel on the wrong side.',
    leaves: 'Such a pixel given to the fill it is as bright as.',
    run: ({ labels, rgba, w, h, colors, drawn, o }) => settleEdges(labels, rgba, w, h, colors, drawn, o.lines),
    pause: 0.9,
    hook: 'cleaned',
  },
  {
    name: 'splitNecks',
    // A JPEG: saved without loss, a gap a pixel wide keeps its color, and shapes that touch at a corner were drawn so.
    when: ({ clean, exact, o }) => clean && !exact && !o.photo,
    needs: 'A JPEG; the clean-up done, so each small region is whole and its neighbor is the fill around it.',
    leaves: 'Two small shapes joined where the thin gap between them faded (keys on a keyboard), or touching only at a corner across it, parted by that gap again.',
    run: ({ labels, rgba, w, h, colors, drawn, o, pieces }) => splitNecks(labels, o.given ?? rgba, w, h, colors, drawn, pieces),
  },
  {
    name: 'strokesOf',
    when: ({ o, labs }) => o.mode === 'palette' && !!o.strokes && !!labs && !o.pixels,
    needs: 'Outline art; the labels cleaned, so its lines are whole.',
    leaves: 'Its lines as strokes (`lines`), and their pixels handed to the shapes either side, which meet under them.',
    run: (t) => {
      t.lines = strokesOf(t.rgba, t.labels, t.w, t.h, t.colors, t.labs!, t.drawn, t.o)
    },
    pause: 0.95,
  },
]

/**
 * Thin lines are looked for in an image enlarged up to this many times. The app enlarges a small image up to 8×, with
 * a blur of half the factor: from 256 px (4×) the pass still finds the hairlines the blur left (the card's Logo
 * 10 / 8 / 6 to 14 / 25 / 20), but from 128 px (8×) a line there is under a sixth of a source pixel, the blur's
 * tails between two marks read as one, and it joined separate marks with hairs for 3 features.
 */
const THIN_MOST = 4

/** Whole regions (stage `regions`): the drawn labels' 4-connected regions, everything else VOID. */
const REGIONS: readonly Pass<Trace>[] = [
  {
    name: 'shadingSteps',
    when: ({ o }) => !!o.gradients && o.mode === 'palette' && !o.pixels,
    needs: 'The regions final but for their colors.',
    leaves: 'Each run of bands that one gradient draws as one region, with a label of its own (`gradientOf`).',
    *steps(t) {
      const { labels, rgba, w, h, colors, drawn, gradientOf } = t
      const { comp, compLabel } = t.regions.get()
      const found = yield* shadingSteps(rgba, w, h, comp, compLabel.length, (id) => hexToRgb(colors[compLabel[id]]))
      if (!found.length) return false
      const relabel = new Int32Array(compLabel.length).fill(-1)
      for (const s of found) {
        const l = colors.length
        colors.push(s.mean)
        drawn.push(true)
        gradientOf.set(l, s.gradient)
        for (const id of s.comps) relabel[id] = l
      }
      for (let i = 0; i < labels.length; i++) if (comp[i] !== VOID && relabel[comp[i]] >= 0) labels[i] = relabel[comp[i]]
    },
    at: 0.1,
  },
  {
    name: 'faintShadeSteps',
    when: ({ o }) => o.mode === 'palette' && !o.pixels && !o.photo && o.faint !== false,
    needs: 'Gradients found, which it leaves alone.',
    leaves: 'Faint shading (a barely-there gradient banded by close tints) as one flat color, and its pixels (`faintPx`), which sub-pixel edges skip.',
    *steps(t) {
      const { labels, rgba, w, h, colors, drawn, o, gradientOf } = t
      const { comp, compLabel, compArea } = t.regions.get()
      const rgbs = colors.map((c, l) => (c && drawn[l] && !gradientOf.has(l) ? hexToRgb(c) : null))
      const into = yield* faintShadeSteps(o.given ?? rgba, w, h, comp, compLabel.length, (id) => compLabel[id], rgbs, (id) => compArea[id], (id) => gradientOf.has(compLabel[id]))
      if (!into.some((l) => l >= 0)) return false
      const faintPx = (t.faintPx = new Uint8Array(labels.length))
      for (let i = 0; i < labels.length; i++)
        if (comp[i] !== VOID && into[comp[i]] >= 0) {
          labels[i] = into[comp[i]]
          faintPx[i] = 1
        }
    },
    at: 0.4,
    pause: 0.4,
  },
  {
    name: 'faintStrokeSteps',
    // Not where lines are drawn as strokes: there the fills run on under them.
    when: ({ clean, exact, o }) => clean && !exact && !o.strokes && o.faint !== false,
    needs: "A JPEG; faint shading joined, so a faint stroke is measured against its shape's one shade.",
    leaves: "A faint stroke inside a flat shape (a vein's far end), which the labels gave to the shape, as a shape of its own.",
    *steps(t) {
      const { labels, rgba, w, h, colors, drawn, gradientOf, faintPx, regions } = t
      return (yield* faintStrokeSteps(labels, rgba, w, h, colors, drawn, (l) => gradientOf.has(l), faintPx, regions)) > 0
    },
    at: 0.5,
    pause: 0.5,
    after: 0.55,
  },
  {
    name: 'thinLineSteps',
    // Not in an image enlarged past THIN_MOST: see there.
    when: ({ clean, o }) => clean && !o.strokes && o.faint !== false && (o.scale ?? 1) <= THIN_MOST,
    needs: "The faint strokes found, which a line found first would carry on into the pixels beside a shape's edge.",
    leaves: 'Thin lines the labels miss (`thin`, ridges.ts), read from the image as it was given (smoothing takes them out), each a region; your merges applied to them.',
    *steps(t) {
      const { labels, rgba, w, h, colors, drawn, o, exact, mergedFrom, gradientOf, faintPx } = t
      const before = mergedFrom && labels.slice()
      t.thin = yield* thinLineSteps(labels, o.given ?? rgba, w, h, colors, drawn, { exact: exact && !o.given, scale: o.scale, skip: (l) => gradientOf.has(l), faint: faintPx })
      const found = t.thin.length > 0
      if (found && o.mode === 'palette' && o.merge) {
        // Merged as you asked. A line drawn over pixels whose color you merged away is that color again, measured
        // anew: it stays merged. A line in a color you merged goes where that color went.
        if (mergedFrom && before)
          t.thin = t.thin.filter((line) => {
            let away = 0
            for (const i of line.pixels) if (mergedFrom[i] >= 0) away++
            if (away * 2 <= line.pixels.length) return true
            for (const i of line.pixels) labels[i] = before[i]
            return false
          })
        mergeLabels(labels, colors, o.merge)
      }
      return found
    },
    at: 0.55,
  },
  {
    name: 'seamLines',
    when: ({ clean, exact, o }) => clean && !exact && !o.strokes && !o.photo && o.faint !== false,
    needs: 'A JPEG; the thin lines over one color found, so what is left is a line between two.',
    leaves: "A thin line along the seam between two colors (a laptop case's edge on its base), which the clean-up took as dashes, as a region a pixel wide.",
    run: ({ labels, rgba, w, h, colors, drawn, o, gradientOf, pieces }) => seamLines(labels, o.given ?? rgba, w, h, colors, drawn, (l) => gradientOf.has(l), pieces) > 0,
  },
  {
    name: 'fadedLines',
    when: ({ clean, exact, o }) => clean && !exact && !o.strokes && !o.photo && o.faint !== false,
    needs: 'A JPEG; every thin line found and drawn as a region.',
    leaves: "A thin line's faded stretch, labelled an in-between gray, in the line's own color; the fit reads its true width there.",
    run: ({ labels, w, h, colors, drawn, gradientOf, pieces }) => fadedLines(labels, w, h, colors, drawn, (l) => gradientOf.has(l), pieces) > 0,
  },
  {
    name: 'hairlinesOf',
    // Not tiled: there every shape is cut out and nothing overlaps, so a line stays a shape in a hole of its own.
    when: ({ clean, exact, o }) => clean && !exact && !o.strokes && !o.photo && o.faint !== false && !!o.wholeBackground && !o.stacked,
    needs: "A JPEG; every thin line whole and in its own color (seamLines, fadedLines), so a line's pieces are one network.",
    leaves: 'Hairlines of any color (the white lines between a low-poly drawing\'s facets) as strokes (`lines`), their pixels handed to the shapes either side, which meet under them.',
    run: (t) => {
      const placed = new Uint8Array(t.w * t.h)
      for (const line of t.thin) for (const i of line.pixels) placed[i] = 1
      const found = hairlinesOf(t.o.given ?? t.rgba, t.labels, t.w, t.h, t.colors, t.drawn, t.o, (l) => t.gradientOf.has(l), placed, t, t.regions)
      t.lines = [...t.lines, ...found]
      for (const line of found) t.tracks.push(...flatten(parsePath(line.d)))
      return found.length > 0
    },
  },
  {
    name: 'ownShadeSteps',
    when: ({ clean, o }) => clean && !!o.shades,
    needs: 'Every other region final, so each shape is measured whole.',
    leaves: 'Each shape whose shade lies clearly off its palette color in a color of its own, your merges applied to the new colors.',
    *steps(t) {
      const { labels, rgba, w, h, colors, drawn, o, gradientOf, faintPx, mergedFrom, regions } = t
      const first = colors.length
      // It tells `regions` itself when it moved labels without adding a color.
      if (!(yield* ownShadeSteps(labels, rgba, w, h, colors, drawn, o.shades!, (l) => gradientOf.has(l), faintPx, mergedFrom, regions))) return false
      // A merge you made of one of the new colors, which the palette did not have when merges were applied.
      if (o.mode === 'palette' && o.merge) {
        const merge = o.merge
        const index = new Map<string, number>()
        colors.forEach((c, l) => c && drawn[l] && !gradientOf.has(l) && !index.has(c) && index.set(c, l))
        const remap = new Map<number, number>()
        for (let l = first; l < colors.length; l++) {
          const to = mergedInto(colors[l], l, merge, index)
          if (to !== l) remap.set(l, to)
        }
        if (remap.size) for (let i = 0; i < labels.length; i++) if (remap.has(labels[i])) labels[i] = remap.get(labels[i])!
      }
    },
    at: 0.6,
    pause: 0.6,
  },
]

/** Every pass's name, in order (`scripts/ablate.mjs` leaves them out one at a time). */
export const PASS_NAMES: readonly string[] = [...SETTLE, ...CLEAN, ...REGIONS].map((p) => p.name)

/**
 * The passes over the labels, from the labels as picked to the final regions, pausing as they go. Returns what
 * they found; `regions` then holds the final regions.
 */
export function* cleanSteps(l: Labelled): Generator<TraceStep, Trace> {
  const { o, labels, colors, drawn, exact, rgba } = l
  if (o.mode === 'palette' && !o.pixels) yield* runPasses('label', SETTLE, l)
  stage('settle', labels, colors)
  yield { stage: 'clean', done: 0 }
  const photo = o.mode === 'palette' && !!o.photo
  const allLabs = o.mode === 'palette' ? colors.map((c, k) => (c && drawn[k] ? oklab(hexToRgb(c)) : null)) : undefined
  const labs = photo ? undefined : allLabs
  // The clean-up's sizes, grown with the enlargement, and the speck size asked for (in the source's pixels) with them.
  // Flat art only. Photos (Poster) keep a spot by its size, and line art's ink has no gate for a mark that stands out
  // (`standsOut`): grown 2×, the card's Poster lost 31 of 336 features and the benchmark's lemon line art 0.24 points.
  // And only up to GROWN_MOST: see there.
  const sizes = sizesAt(photo || o.mode === 'binary' || (o.scale ?? 1) > GROWN_MOST ? 1 : o.scale)
  const speck = Math.round(Math.max(0, o.speckle) * sizes.k) ** 2
  // A small mark that stands out from what is around it is kept (see `standsOut`). Photos too: Poster's card kept
  // 15 more of 672 features, and its photos came 0.02 closer for 0.7% more bytes (`score:photos`).
  const marks: Marks | undefined = o.mode === 'palette' && !o.pixels ? { rgba, least: exact ? STAND_OUT : STAND_OUT_LOSSY, sizes, labs: allLabs!, flat: !photo, at: { stamp: null, n: 0, tip: [0, 0, 0], mean: [0, 0, 0] } } : undefined
  const t: Trace = { ...l, photo, allLabs, labs, sizes, speck, marks, lines: [], gradientOf: new Map(), faintPx: null, thin: [], tracks: [], tips: [], brushed: false }
  yield* runPasses('clean', CLEAN, t)
  yield { stage: 'regions', done: 0 }
  yield* runPasses('regions', REGIONS, t)
  return t
}
