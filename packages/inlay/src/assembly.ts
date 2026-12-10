/**
 * Shapes (step 5 of inlay.ts): each region's outline built from the fitted chains it shares with its neighbors,
 * then the shapes written cut out, nested under what is painted on them, or stacked, in paint order.
 */
import { isFlat, line, type Cubic } from './fit'
import { serializePath, type PathNode, type Pt, type Subpath } from './path'
import { complete, endDir, sample, SHARP, SMOOTH, startDir, straightEnd, turn } from './layers'
import { type Gradient } from './gradient'
import { hypot2 } from './hypot'
import { maxBy, minBy, pushAll } from './bulk'
import { VOID } from './regions'
import { crackLength, type Chain } from './chains'
import type { InlayOptions, InlayPath, TraceStep } from './inlay'

/** Building the shapes pauses after this many (a power of two minus one, for a mask). */
const SHAPE_STEP = 255

/**
 * Flat art, stacked: each region whole, back to front. Which of two touching
 * regions is in front is voted at the ends of the boundary between them (the
 * one whose outline carries straight on is in front), and each run of a back
 * region's outline that a front one hides is replaced by its continuation
 * (layers.ts). Then, as for photos, a hole is dropped when the shapes in it
 * are all painted later and cover it, so a background is one whole shape.
 */
function layerShapes(loopsOf: Map<number, Loop[]>, comp: Int32Array, w: number, h: number, voids: Pt[]): { id: number; subs: Subpath[] }[] {
  // Each region's turn at each end of each of its chains.
  const turns = new Map<string, number>()
  const chains = new Map<number, Oriented>()
  for (const [id, loops] of loopsOf)
    for (const l of loops) {
      for (const c of l.chains) chains.set(c.i, c)
      const n = l.chains.length
      if (n < 2) continue
      for (let k = 0; k < n; k++) {
        const c = l.chains[k]
        const next = l.chains[(k + 1) % n]
        const u = endDir(c.cubics)
        const v = startDir(next.cubics)
        if (!u || !v) continue
        const at = c.reversed ? c.from : c.to
        const t = turn(u, v)
        turns.set(`${c.i}:${at}:${id}`, t)
        turns.set(`${next.i}:${at}:${id}`, t)
      }
    }
  // Votes for which side of each boundary is in front.
  const votes = new Map<string, number>()
  const vote = (a: number, b: number) => votes.set(`${a}>${b}`, (votes.get(`${a}>${b}`) ?? 0) + 1)
  for (const c of chains.values()) {
    if (c.closed || c.left === VOID || c.right === VOID) continue
    for (const at of [c.from, c.to]) {
      const tl = turns.get(`${c.i}:${at}:${c.left}`)
      const tr = turns.get(`${c.i}:${at}:${c.right}`)
      if (tl === undefined || tr === undefined) continue
      if (tl < SMOOTH && tr > SHARP) vote(c.left, c.right)
      else if (tr < SMOOTH && tl > SHARP) vote(c.right, c.left)
    }
  }
  const inFront = (a: number, b: number) => (votes.get(`${a}>${b}`) ?? 0) > 0 && !votes.get(`${b}>${a}`)

  // Paint order: back before front, and otherwise larger first (containers before their contents).
  const size = new Map([...loopsOf].map(([id, loops]) => [id, maxBy(loops, (l) => Math.abs(l.area))]))
  const ids = [...loopsOf.keys()].sort((a, b) => size.get(b)! - size.get(a)! || a - b)
  const behind = new Map<number, number[]>(ids.map((id) => [id, []]))
  const before = new Map<number, number>(ids.map((id) => [id, 0]))
  for (const key of votes.keys()) {
    const [a, b] = key.split('>').map(Number)
    if (!inFront(a, b) || !behind.has(a) || !behind.has(b)) continue
    behind.get(b)!.push(a)
    before.set(a, before.get(a)! + 1)
  }
  const order: number[] = []
  const done = new Set<number>()
  while (order.length < ids.length) {
    // The largest shape with nothing left behind it; on a cycle, the largest left.
    const next = ids.find((id) => !done.has(id) && before.get(id) === 0) ?? ids.find((id) => !done.has(id))!
    done.add(next)
    order.push(next)
    for (const a of behind.get(next)!) before.set(a, before.get(a)! - 1)
  }
  const rank = new Map(order.map((id, k) => [id, k]))

  // Is a point under one of these regions? A completion is only hidden by shapes painted after it.
  const under = (id: number, fronts: Set<number>) => {
    if ([...fronts].some((f) => rank.get(f)! < rank.get(id)!)) return null
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && fronts.has(comp[y * w + x])
    return {
      hidden: (p: Pt) => at(Math.floor(p.x), Math.floor(p.y)),
      // The share of the pixels inside a polygon that are under these regions.
      covered: (poly: Pt[]) => {
        let inside = 0
        let under = 0
        const y0 = Math.max(0, Math.floor(minBy(poly, (p) => p.y)))
        const y1 = Math.min(h - 1, Math.ceil(maxBy(poly, (p) => p.y)))
        for (let y = y0; y <= y1; y++) {
          const cy = y + 0.5
          const xs: number[] = []
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i]
            const b = poly[(i + 1) % poly.length]
            if (a.y <= cy !== b.y <= cy) xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x))
          }
          xs.sort((a, b) => a - b)
          for (let k = 0; k + 1 < xs.length; k += 2)
            for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) {
              inside++
              if (at(x, y)) under++
            }
        }
        return inside ? under / inside : 1
      },
    }
  }

  // Which regions touch which, to find everything inside a hole.
  const touching = new Map<number, Set<number>>()
  for (const c of chains.values()) {
    if (c.left === VOID || c.right === VOID) continue
    for (const [a, b] of [[c.left, c.right], [c.right, c.left]]) {
      const set = touching.get(a)
      if (set) set.add(b)
      else touching.set(a, new Set([b]))
    }
  }
  // Whether a shape painted before `id` is anywhere inside its hole `l`, not
  // only along its edge: an eye's dark rim, painted after the white inside it,
  // has a pale sliver between them, and dropping the hole because the sliver
  // comes later painted the white over (a fish's eye traced as a black disc).
  const earlierInside = (l: Loop, id: number) => {
    const seen = new Set<number>([id])
    const queue = [...l.across].filter((r) => r !== VOID)
    for (const r of queue) seen.add(r)
    for (let k = 0; k < queue.length; k++) {
      const r = queue[k]
      if (rank.has(r) && rank.get(r)! < rank.get(id)!) return true
      for (const n of touching.get(r) ?? []) {
        if (seen.has(n)) continue
        seen.add(n)
        queue.push(n)
      }
    }
    return false
  }

  return order.map((id) => {
    const loops = loopsOf.get(id)!
    const outer = loops.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a))
    const kept = loops.filter((l) => l === outer || l.touchesVoid || earlierInside(l, id) || voids.some((p) => encloses(l.pts, p)))
    return { id, subs: kept.map((l) => (l === outer ? completeLoop(l, id, inFront, under) : l.sub)) }
  })
}

/** The share of what a completion adds that must be under the shapes in front. */
const COVERED = 0.95

/** A loop with each run of chains hidden by a region in front replaced by its continuation. */
function completeLoop(
  l: Loop,
  id: number,
  inFront: (a: number, b: number) => boolean,
  under: (id: number, fronts: Set<number>) => { hidden: (p: Pt) => boolean; covered: (poly: Pt[]) => number } | null,
): Subpath {
  const cs = l.chains
  const n = cs.length
  const hiddenAt = cs.map((c) => across(c) !== VOID && inFront(across(c), id))
  const start = hiddenAt.indexOf(false)
  if (start < 0 || !hiddenAt.some(Boolean)) return l.sub
  const visible = sample(cs.filter((_, k) => !hiddenAt[k]).flatMap((c) => c.cubics))
  const out: Cubic[] = []
  // Where a completion meets the visible outline (indices into out).
  const joins = new Set<number>()
  let changed = false
  for (let j = 0; j < n; ) {
    const k = (start + j) % n
    if (!hiddenAt[k]) {
      pushAll(out, cs[k].cubics)
      j++
      continue
    }
    // A run of hidden chains, from k to before the next visible one.
    let e = j
    while (e < n && hiddenAt[(start + e) % n]) e++
    const run = Array.from({ length: e - j }, (_, q) => cs[(start + j + q) % n])
    const prev = cs[(start + j - 1 + n) % n]
    const next = cs[(start + e) % n]
    const t0 = endDir(prev.cubics)
    const t1 = startDir(next.cubics)
    const p0 = run[0].cubics[0][0]
    const last = run[run.length - 1].cubics
    const p1 = last[last.length - 1][3]
    const front = under(id, new Set(run.map(across)))
    let fill = t0 && t1 && front ? complete(p0, t0, p1, t1, visible, straightEnd(prev.cubics, true), straightEnd(next.cubics, false), front.hidden) : null
    // What the completion adds must all be under the shapes in front too: not
    // another shape it would paint over, nor this one's own pixels.
    if (fill && front!.covered([...sample(fill), ...sample(run.flatMap((c) => c.cubics)).reverse()]) < COVERED) fill = null

    if (fill) {
      joins.add(out.length)
      pushAll(out, fill)
      joins.add(out.length)
      changed = true
    } else for (const c of run) pushAll(out, c.cubics)
    j = e
  }
  if (!changed) return l.sub
  // A side carried straight on under a shape in front is one line, not two.
  const merged: Cubic[] = []
  out.forEach((c, k) => {
    const last = merged[merged.length - 1]
    if (k > 0 && joins.has(k) && collinear(last, c)) merged[merged.length - 1] = line(last[0], c[3])
    else merged.push(c)
  })
  if (merged.length > 2 && joins.has(out.length) && collinear(merged[merged.length - 1], merged[0])) merged[0] = line(merged.pop()![0], merged[0][3])
  return toSubpath(merged)
}

/** Two flat cubics, end to start, along one line (within a degree). */
function collinear(a: Cubic, b: Cubic) {
  if (!isFlat(a) || !isFlat(b)) return false
  const u = { x: a[3].x - a[0].x, y: a[3].y - a[0].y }
  const v = { x: b[3].x - b[0].x, y: b[3].y - b[0].y }
  const lu = hypot2(u.x, u.y)
  const lv = hypot2(v.x, v.y)
  return lu > 0 && lv > 0 && (u.x * v.x + u.y * v.y) / (lu * lv) > Math.cos(Math.PI / 180)
}

// ---- 5. Outlines ----------------------------------------------------------------------

type Oriented = Chain & { cubics: Cubic[]; reversed: boolean; /** Index in the fitted chains. */ i: number }

export const reverse = (cubics: Cubic[]): Cubic[] => cubics.map(([a, b, c, d]) => [d, c, b, a] as Cubic).reverse()

/** A region's closed loop: its fitted subpath, signed area, whether VOID is across any of it, and its exact pixel-crack outline. */
type Loop = { sub: Subpath; area: number; touchesVoid: boolean; pts: Pt[]; across: Set<number>; chains: Oriented[] }
/** The region on the far side of a chain, as this region walks it. */
const across = (c: Oriented) => (c.reversed ? c.left : c.right)

/**
 * Join a region's chains into closed loops, each walked with the region on its
 * left, with each loop's signed area and whether anything across it is VOID.
 */
function assemble(chains: Oriented[]): Loop[] {
  const subs: Loop[] = []
  const open: Oriented[] = []
  for (const c of chains) {
    if (c.closed) subs.push(loopOf(c.cubics, across(c) === VOID, c.pts, new Set([across(c)]), [c]))
    else open.push(c)
  }
  const start = (c: Oriented) => (c.reversed ? c.to : c.from)
  const end = (c: Oriented) => (c.reversed ? c.from : c.to)
  const firstDir = (c: Oriented) => (c.reversed ? neg(c.last) : c.first)
  const lastDir = (c: Oriented) => (c.reversed ? neg(c.first) : c.last)
  const byStart = new Map<number, Oriented[]>()
  for (const c of open) {
    const k = start(c)
    const list = byStart.get(k)
    if (list) list.push(c)
    else byStart.set(k, [c])
  }
  const used = new Set<Oriented>()
  for (const first of open) {
    if (used.has(first)) continue
    const loop: Cubic[] = []
    const pts: Pt[] = []
    let touchesVoid = false
    const acrossIds = new Set<number>()
    const seq: Oriented[] = []
    let c: Oriented | undefined = first
    while (c && !used.has(c)) {
      used.add(c)
      seq.push(c)
      pushAll(loop, c.cubics)
      if (c.reversed) for (let k = c.pts.length - 1; k >= 0; k--) pts.push(c.pts[k])
      else pushAll(pts, c.pts)
      if (across(c) === VOID) touchesVoid = true
      acrossIds.add(across(c))
      if (end(c) === start(first)) break
      const into = lastDir(c)
      // Where the region touches itself at a corner, turn left: regions are
      // 4-connected, so the loop goes round this side of the touching point.
      c = (byStart.get(end(c)) ?? [])
        .filter((n) => !used.has(n))
        .sort((a, b) => cross(into, firstDir(a)) - cross(into, firstDir(b)))[0]
    }
    if (loop.length) subs.push(loopOf(loop, touchesVoid, pts, acrossIds, seq))
  }
  return subs
}

/** A loop and its signed area (shoelace over its cubics' end points: enough to rank and orient). */
function loopOf(cubics: Cubic[], touchesVoid: boolean, pts: Pt[], acrossIds: Set<number>, chains: Oriented[]): Loop {
  let area = 0
  for (const [a, , , d] of cubics) area += a.x * d.y - d.x * a.y
  return { sub: toSubpath(cubics), area: area / 2, touchesVoid, pts, across: acrossIds, chains }
}

/** One pixel centre from each 4-connected area of VOID (transparent pixels) in the image. */
function voidSeeds(comp: Int32Array, w: number, h: number): Pt[] {
  const seen = new Uint8Array(w * h)
  const seeds: Pt[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (comp[start] !== VOID || seen[start]) continue
    seeds.push({ x: (start % w) + 0.5, y: Math.floor(start / w) + 0.5 })
    seen[start] = 1
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      const x = i % w
      for (let k = 0; k < 4; k++) {
        const j = k === 0 ? (x > 0 ? i - 1 : -1) : k === 1 ? (x < w - 1 ? i + 1 : -1) : k === 2 ? i - w : i + w
        if (j >= 0 && j < w * h && comp[j] === VOID && !seen[j]) {
          seen[j] = 1
          stack.push(j)
        }
      }
    }
  }
  return seeds
}

/**
 * Whether a point is inside a loop's pixel-crack outline (even-odd ray cast).
 * The outline runs along pixel edges and the point is a pixel centre, so it is
 * never on the line.
 */
function encloses(pts: Pt[], p: Pt): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

const neg = (p: Pt): Pt => ({ x: -p.x, y: -p.y })
/** y-down screen coordinates: negative is a left turn. */
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x

/** Cubics end to end → a closed subpath; straight ones carry no handles. Two decimals. */
function toSubpath(cubics: Cubic[]): Subpath {
  const r = (p: Pt) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 })
  const nodes: PathNode[] = []
  for (const c of cubics) {
    if (!nodes.length) nodes.push({ ...r(c[0]), in: null, out: null })
    const flat = isFlat(c)
    if (!flat) nodes[nodes.length - 1].out = r(c[1])
    nodes.push({ ...r(c[3]), in: flat ? null : r(c[2]), out: null })
  }
  // The last node is the first again: fold it in so the subpath closes on itself.
  if (nodes.length > 1) {
    const last = nodes.pop()!
    nodes[0].in = last.in
  }
  return { closed: true, nodes }
}

/**
 * The shapes, from the fitted chains (`fits[k]` is chain k's): each chain is shared by the regions either side of
 * it. Cut out, nested (`wholeBackground`) or stacked, as the options say; largest first, which is paint order.
 */
export function* shapeSteps(chains: Chain[], fits: Cubic[][], comp: Int32Array, compLabel: number[], compArea: number[], colors: string[], gradientOf: Map<number, Gradient>, w: number, h: number, o: InlayOptions): Generator<TraceStep, InlayPath[]> {
  // Each chain is fitted once, then shared by every shape it bounds.
  const fitted: { chain: Chain; cubics: Cubic[]; back: Cubic[] }[] = []
  const chainsOf = new Map<number, number[]>()
  for (let k = 0; k < chains.length; k++) {
    const c = chains[k]
    const cubics = fits[k]
    if (!cubics.length) continue
    const i = fitted.push({ chain: c, cubics, back: reverse(cubics) }) - 1
    for (const id of new Set([c.left, c.right]))
      if (id !== VOID) {
        const list = chainsOf.get(id)
        if (list) list.push(i)
        else chainsOf.set(id, [i])
      }
  }
  /** The outline of a set of regions: the chains with exactly one side in it, walked with the set on the left. */
  const outline = (inSet: (id: number) => boolean, ids: Iterable<number>) => {
    const seen = new Set<number>()
    const out: Oriented[] = []
    for (const id of ids)
      for (const i of chainsOf.get(id) ?? []) {
        if (seen.has(i)) continue
        seen.add(i)
        const { chain, cubics, back } = fitted[i]
        const l = chain.left !== VOID && inSet(chain.left)
        const r = chain.right !== VOID && inSet(chain.right)
        if (l !== r) out.push({ ...chain, cubics: l ? cubics : back, reversed: !l, i })
      }
    return assemble(out)
  }

  yield { stage: 'shapes', done: 0 }
  // Each shape's path is written as it is made, so its outline's points can go (#370): 89,000 shapes' points
  // were 400 MB of a 3200 px photo's trace as pixel art.
  const shapes: { d: string; fill: string; area: number; gradient?: Gradient }[] = []
  const paint = (id: number) => ({ fill: colors[compLabel[id]], ...(gradientOf.has(compLabel[id]) ? { gradient: gradientOf.get(compLabel[id]) } : {}) })
  /** Paint order by outline area, largest first, so containers come before what they contain. */
  const byArea = () => {
    const own = new Map<number, number>()
    for (const id of chainsOf.keys()) {
      const loops = outline((r) => r === id, [id])
      if (loops.length) own.set(id, maxBy(loops, (l) => Math.abs(l.area)))
    }
    const order = [...own.keys()].sort((a, b) => own.get(b)! - own.get(a)! || a - b)
    return { own, order, rank: new Map(order.map((id, i) => [id, i])) }
  }
  if (!o.stacked && o.wholeBackground) {
    // Nested: each shape is painted on one neighbor painted before it, the one it shares the most edge
    // with, and is written whole: its own region and everything painted on it, however deep, without
    // the holes those sit in. So the background is one shape under everything, and a leaf is whole
    // under its veins. Two written shapes are nested or meet along one shared edge, never partly
    // overlapping. An edge with the shape a shape is painted on is drawn once, over that one's solid
    // color: a thin shape cut out of its host showed whatever lay beneath along both its anti-aliased
    // edges (a 1 px vein half the color under the leaf). An edge between two shapes side by side is
    // written in both their paths and in every path between each and the shape under both, up to
    // 18 deep on striped art. Every hole left is onto a shape not painted on this one, or transparency.
    const { own, order, rank } = byArea()
    /** The shape painted before `before` that shares the most edge with these regions, or -1. */
    const hostOf = (set: Set<number>, before: number) => {
      const shared = new Map<number, number>()
      for (const id of set)
        for (const i of chainsOf.get(id)!) {
          const { left, right, pts } = fitted[i].chain
          if (set.has(left) === set.has(right)) continue
          const other = set.has(left) ? right : left
          if (other !== VOID && rank.has(other) && rank.get(other)! < before) shared.set(other, (shared.get(other) ?? 0) + crackLength(pts))
        }
      let host = -1
      for (const [other, length] of shared) if (host < 0 || length > shared.get(host)!) host = other
      return host
    }
    const onIt = new Map<number, number[]>(order.map((id) => [id, []]))
    const under = (id: number) => {
      const all = [id]
      // A loop, not push(...): a background can carry more shapes than a spread passes as arguments.
      for (let k = 0; k < all.length; k++) for (const on of onIt.get(all[k])!) all.push(on)
      return all
    }
    const roots: number[] = []
    for (const id of order) {
      const host = hostOf(new Set([id]), rank.get(id)!)
      if (host >= 0) onIt.get(host)!.push(id)
      else roots.push(id)
    }
    // A shape whose neighbors are all painted after it (a smaller outline round a larger region) is
    // painted, with everything on it, on what they lie on, rather than left in a hole of its own.
    for (const id of roots.reverse()) {
      const host = hostOf(new Set(under(id)), rank.get(id)!)
      if (host >= 0) onIt.get(host)!.push(id)
    }
    for (const id of order) {
      const set = new Set(under(id))
      shapes.push({ d: serializePath(outline((r) => set.has(r), set).map((l) => l.sub)), ...paint(id), area: own.get(id)! })
    }
  } else if (!o.stacked) {
    // Cut out: each shape is its own region, holes and all, and tiles with its neighbors.
    for (const id of chainsOf.keys()) {
      if ((shapes.length & SHAPE_STEP) === SHAPE_STEP) yield { stage: 'shapes', done: 0.5 }
      const loops = outline((r) => r === id, [id])
      if (loops.length) shapes.push({ d: serializePath(loops.map((l) => l.sub)), ...paint(id), area: compArea[id] })
    }
  } else if (o.mode === 'palette' && !o.photo && !o.pixels) {
    // Flat art stacked: in front-to-back order, each shape whole (see layers.ts).
    const loopsOf = new Map<number, Loop[]>()
    for (const id of chainsOf.keys()) {
      const loops = outline((r) => r === id, [id])
      if (loops.length) loopsOf.set(id, loops)
    }
    const layered = layerShapes(loopsOf, comp, w, h, voidSeeds(comp, w, h))
    layered.forEach(({ id, subs }, k) => shapes.push({ d: serializePath(subs), ...paint(id), area: layered.length - k }))
  } else {
    // Stacked: each shape also covers every neighbor painted after it, so each
    // shared edge is drawn once, by the later shape, over solid color. Two
    // shapes meeting over a third left a hairline of the third where their
    // anti-aliased edges met (on a photo, 11% of the error).
    const { own, order, rank } = byArea()
    // Transparency stays transparent: a hole is kept if any is inside it, however deep.
    const voids = voidSeeds(comp, w, h)
    for (const id of order) {
      if ((shapes.length & SHAPE_STEP) === SHAPE_STEP) yield { stage: 'shapes', done: 0.5 }
      const set = new Set([id])
      for (const i of chainsOf.get(id)!) {
        const { left, right } = fitted[i].chain
        const other = left === id ? right : left
        if (other !== VOID && rank.has(other) && rank.get(other)! > rank.get(id)!) set.add(other)
      }
      const loops = outline((r) => set.has(r), set)
      if (!loops.length) continue
      const outer = loops.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a))
      // A hole stays if transparency is inside it, or a shape painted earlier
      // (which this one would otherwise cover). Whatever else is inside is
      // painted later: anything enclosing a shape is larger, so earlier.
      const kept = loops.filter(
        (l) => l === outer || l.touchesVoid || [...l.across].some((r) => r !== VOID && rank.get(r)! < rank.get(id)!) || voids.some((p) => encloses(l.pts, p)),
      )
      shapes.push({ d: serializePath(kept.map((l) => l.sub)), ...paint(id), area: own.get(id)! })
    }
  }
  // Largest first: for stacked shapes that is containers before what they contain.
  shapes.sort((a, b) => b.area - a.area)
  return shapes.map((x) => ({ d: x.d, fill: x.fill, ...(x.gradient ? { gradient: x.gradient } : {}) }))
}
