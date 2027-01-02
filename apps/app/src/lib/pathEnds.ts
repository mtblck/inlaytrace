/**
 * Cutting a line at its nodes, and joining or closing its loose ends. Only
 * lines (shapes drawn as a stroke) have ends that show: a filled shape is
 * filled as if closed either way, so the Scissors (two cuts) or the Knife part those.
 */
import { newId, type Doc, type DocPath } from './doc'
import { parsePath, serializePath, type NodeRef, type PathNode, type Pt, type Subpath } from './pathdata'
import { reverseSub } from './svgShapes'

type Result = { doc: Doc; selected: string[] } | { error: string }

/** Joining this many lines at once is already slower than it is useful. */
const MAX_ENDS = 600
const LINES_ONLY = 'Only a line has ends. Tick Outline only to make a shape a line, or part a filled one with the Scissors or the Knife.'

const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
/** Ends nearer than this are the same point, whatever the drawing's size. */
const touching = (doc: Doc) => Math.max(doc.width, doc.height) / 2000

/** Whether the node is a loose end of an open line. */
export const isEnd = (subs: Subpath[], { sub, index }: NodeRef) => {
  const s = subs[sub]
  return !!s && !s.closed && s.nodes.length > 1 && (index === 0 || index === s.nodes.length - 1)
}

/** One subpath cut at the nodes `at`: open pieces that start and end there, or null where no cut changes it. */
function cutSub(s: Subpath, at: number[]): Subpath[] | null {
  const n = s.nodes.length
  const cuts = [...new Set(at)].filter((i) => i >= 0 && i < n && (s.closed || (i > 0 && i < n - 1))).sort((a, b) => a - b)
  if (!cuts.length) return null
  // A closed line is walked once round from its first cut, back to it.
  const walk = s.closed ? [...s.nodes.slice(cuts[0]), ...s.nodes.slice(0, cuts[0] + 1)] : s.nodes
  const stops = s.closed ? [0, ...cuts.slice(1).map((i) => i - cuts[0]), n] : [0, ...cuts, n - 1]
  return stops.slice(1).map((to, i) => ({
    closed: false,
    nodes: walk.slice(stops[i], to + 1).map((node, k, all): PathNode => ({ ...node, in: k ? node.in : null, out: k < all.length - 1 ? node.out : null })),
  }))
}

/** Cut the line `id` at some of its nodes: each piece a line of its own, but one closed line cut once stays one, open there. */
export function cutAtNodes(doc: Doc, id: string, nodes: NodeRef[]): Result {
  const path = doc.paths.find((p) => p.id === id)
  if (!path?.stroke) return { error: LINES_ONLY }
  const kept: Subpath[] = []
  const pieces: Subpath[] = []
  let cut = false
  parsePath(path.d).forEach((s, sub) => {
    const parts = cutSub(s, nodes.filter((r) => r.sub === sub).map((r) => r.index))
    if (!parts) return void kept.push(s)
    cut = true
    kept.push(parts[0])
    pieces.push(...parts.slice(1))
  })
  if (!cut) return { error: nodes.length ? 'That’s an end already. Pick a node between the ends.' : 'Pick the node to cut at first.' }
  const { name: _, ...style } = path
  const made = pieces.map((s): DocPath => ({ ...style, id: newId(), d: serializePath([s]) }))
  return { doc: { ...doc, paths: doc.paths.flatMap((p) => (p.id === id ? [{ ...path, d: serializePath(kept) }, ...made] : [p])) }, selected: [id] }
}

/** `a`'s end joined to `b`'s start: as one node where they touch, else by a straight line. */
function link(a: Subpath, b: Subpath, tol: number): Subpath {
  const end = a.nodes.at(-1)!
  const start = b.nodes[0]
  if (gap(end, start) > tol) return { closed: false, nodes: [...a.nodes.slice(0, -1), { ...end, out: null }, { ...start, in: null }, ...b.nodes.slice(1)] }
  return { closed: false, nodes: [...a.nodes.slice(0, -1), { ...end, out: start.out }, ...b.nodes.slice(1)] }
}

/** An open subpath closed: its ends made one node where they touch, else joined by a straight line. */
function close(s: Subpath, tol: number): Subpath | null {
  const [first, last] = [s.nodes[0], s.nodes.at(-1)!]
  if (gap(first, last) <= tol && s.nodes.length > 2) return { closed: true, nodes: [{ ...first, in: last.in }, ...s.nodes.slice(1, -1)] }
  if (isStraight(s)) return null
  return { closed: true, nodes: [{ ...first, in: null }, ...s.nodes.slice(1, -1), { ...last, out: null }] }
}

/** All the lines as one: the two nearest loose ends joined, again and again, until only two are left. */
function chain(lines: Subpath[], tol: number): Subpath {
  const ends = lines.flatMap((s, line) => [{ line, at: s.nodes[0] }, { line, at: s.nodes.at(-1)! }])
  const pairs: { a: number; b: number; d: number }[] = []
  for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) if (ends[a].line !== ends[b].line) pairs.push({ a, b, d: gap(ends[a].at, ends[b].at) })
  pairs.sort((p, q) => p.d - q.d)
  // Each line's chain so far, with the ends still loose at its start and its end.
  const chains = new Map(lines.map((s, i) => [i, { s, start: 2 * i, end: 2 * i + 1 }]))
  const inChain = lines.map((_, i) => i)
  for (const { a, b } of pairs) {
    if (chains.size === 1) break
    const ka = inChain[ends[a].line]
    const kb = inChain[ends[b].line]
    if (ka === kb) continue
    let one = chains.get(ka)!
    let two = chains.get(kb)!
    if ((a !== one.start && a !== one.end) || (b !== two.start && b !== two.end)) continue
    if (a === one.start) one = { s: reverseSub(one.s), start: one.end, end: one.start }
    if (b === two.end) two = { s: reverseSub(two.s), start: two.end, end: two.start }
    chains.set(ka, { s: link(one.s, two.s, tol), start: one.start, end: two.end })
    chains.delete(kb)
    inChain.forEach((k, i) => {
      if (k === kb) inChain[i] = ka
    })
  }
  return [...chains.values()][0].s
}

const isLoose = (s: Subpath) => !s.closed && s.nodes.length > 1
/** Two nodes with a straight line between them: closed, it would only go there and back. */
const isStraight = (s: Subpath) => s.nodes.length === 2 && !s.nodes[0].out && !s.nodes[1].in

/**
 * What Join ends would do: close one line, join several, or nothing (null).
 * `nodes` is what Direct select has picked on the first shape; without it, the
 * shapes' loose lines are joined whole.
 */
export function joinOffer(paths: Pick<DocPath, 'd' | 'stroke'>[], nodes?: NodeRef[]): 'close' | 'join' | null {
  const subs = (nodes ? paths.slice(0, 1) : paths).flatMap((p) => (p.stroke ? parsePath(p.d) : []))
  const loose = subs.filter(isLoose)
  const closes = (s?: Subpath) => (s && isLoose(s) && !isStraight(s) ? 'close' : null)
  if (!nodes) return loose.length > 1 ? 'join' : closes(loose[0])
  if (!nodes.length) return loose.length === 1 ? closes(loose[0]) : null
  if (nodes.length === 1) return closes(subs[nodes[0].sub])
  const [a, b] = nodes
  if (nodes.length > 2 || !isEnd(subs, a) || !isEnd(subs, b)) return null
  return a.sub === b.sub ? closes(subs[a.sub]) : 'join'
}

const STRAIGHT = 'A straight line can’t close on itself. Add a node to it first.'

/** In one shape: the two ends picked joined, or the line that one picked node is on (or the shape's only loose one) closed. */
function joinPicked(doc: Doc, id: string, nodes: NodeRef[]): Result {
  const tol = touching(doc)
  const path = doc.paths.find((p) => p.id === id)
  if (!path?.stroke) return { error: LINES_ONLY }
  const subs = parsePath(path.d)
  const loose = subs.flatMap((s, i) => (isLoose(s) ? [i] : []))
  if (!loose.length) return { error: 'This line is closed: it has no ends to join.' }
  const only = nodes.length === 1 ? nodes[0].sub : !nodes.length && loose.length === 1 ? loose[0] : null
  const [a, b] = only === null ? nodes : [{ sub: only, index: 0 }, { sub: only, index: (subs[only]?.nodes.length ?? 1) - 1 }]
  if ((only === null && nodes.length !== 2) || !isEnd(subs, a) || !isEnd(subs, b)) return { error: 'Pick the two loose ends to join.' }
  const one = a.index ? subs[a.sub] : reverseSub(subs[a.sub])
  const two = b.index ? reverseSub(subs[b.sub]) : subs[b.sub]
  const joined = a.sub === b.sub ? close(subs[a.sub], tol) : link(one, two, tol)
  if (!joined) return { error: STRAIGHT }
  const d = serializePath(subs.flatMap((s, i) => (i === a.sub ? [joined] : i === b.sub ? [] : [s])))
  return { doc: { ...doc, paths: doc.paths.map((p) => (p === path ? { ...p, d } : p)) }, selected: [path.id] }
}

/**
 * Join the selected lines' loose ends. One line closes; several become one,
 * joined where their ends are nearest, in the color and width of the front one
 * with a loose end, and closed if its last two ends meet. With `nodes`, just
 * the ends picked in Direct select (joinPicked).
 */
export function joinEnds(doc: Doc, ids: string[], nodes?: NodeRef[]): Result {
  if (nodes) return joinPicked(doc, ids[0], nodes)
  const picked = new Set(ids)
  const lines = doc.paths.filter((p) => picked.has(p.id) && p.stroke)
  if (!lines.length) return { error: LINES_ONLY }
  const tol = touching(doc)
  const loose: Subpath[] = []
  const rest = new Map<string, Subpath[]>()
  let front = ''
  for (const p of lines) {
    const subs = parsePath(p.d)
    if (!subs.some(isLoose)) continue
    front = p.id
    loose.push(...subs.filter(isLoose))
    rest.set(p.id, subs.filter((s) => !isLoose(s)))
  }
  if (!loose.length) return { error: lines.length > 1 ? 'These lines are closed: they have no ends to join.' : 'This line is closed: it has no ends to join.' }
  if (loose.length > MAX_ENDS / 2) return { error: `That’s ${loose.length} separate lines. Select up to ${MAX_ENDS / 2} to join.` }
  const one = loose.length === 1 ? loose[0] : chain(loose, tol)
  const joined = loose.length === 1 || gap(one.nodes[0], one.nodes.at(-1)!) <= tol ? close(one, tol) : one
  if (!joined) return { error: STRAIGHT }
  const paths = doc.paths.flatMap((p) => {
    const left = rest.get(p.id)
    if (!left) return [p]
    const subs = p.id === front ? [...left, joined] : left
    return subs.length ? [{ ...p, d: serializePath(subs) }] : []
  })
  return { doc: { ...doc, paths }, selected: [front] }
}
