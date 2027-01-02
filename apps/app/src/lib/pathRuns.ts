/**
 * Stretches of an outline (runs of nodes), for the tools that redraw part of a
 * path: a node put where a stretch starts or ends, and the stretch swapped for
 * another, in the neighbor too where the two shapes share all of it.
 */
import { replacePath, type Doc } from './doc'
import { addNode, nearestOnPath } from './nodeops'
import { addNodeShared } from './pathNodes'
import { parsePath, serializePath, type NodeRef, type PathNode, type Pt, type Subpath } from './pathdata'
import { boxOf, ends, key, parse, segCount, segKey, touch } from './shared'

/** Shared edges: what changes on one changes in the neighbor too, unless that's locked (`frozen`). */
export type Sharing = { share?: boolean; frozen?: ReadonlySet<string> }

/** The node at `at` on shape `id`'s outline, put there if there's none; an end of the segment it's all but on. Null where there's no outline within `within`. */
export function nodeNear(doc: Doc, id: string, at: Pt, within: number, { share, frozen }: Sharing = {}): { doc: Doc; ref: NodeRef } | null {
  const path = doc.paths.find((p) => p.id === id)
  const subs = path && parse(path.d)
  const hit = subs && nearestOnPath(subs, at)
  if (!hit || hit.dist > within) return null
  const { nodes } = subs[hit.sub]
  const end = [hit.seg, (hit.seg + 1) % nodes.length].find((i, k) => {
    // A hundredth of a long edge can be far off: only an end that's near counts.
    const away = Math.hypot(nodes[i].x - hit.at.x, nodes[i].y - hit.at.y)
    return away < 0.05 || (away <= within / 4 && (k ? hit.t > 0.99 : hit.t < 0.01))
  })
  if (end !== undefined) return { doc, ref: { sub: hit.sub, index: end } }
  const next = share ? addNodeShared(doc, id, hit, frozen) : replacePath(doc, id, serializePath(addNode(parsePath(path.d), hit.sub, hit.seg, hit.t).subs))
  return { doc: next, ref: { sub: hit.sub, index: hit.seg + 1 } }
}

/** The nodes from `i` on to `j`, round a closed outline's start if need be. */
export function runOf(s: Subpath, i: number, j: number): PathNode[] {
  const n = s.nodes.length
  const span = s.closed ? (j - i + n) % n || n : j - i
  return Array.from({ length: span + 1 }, (_, k) => s.nodes[(i + k) % n])
}

export const reverseNodes = (nodes: PathNode[]): PathNode[] => [...nodes].reverse().map((n) => ({ x: n.x, y: n.y, in: n.out, out: n.in }))

/** `s` with its nodes from `i` to `j` swapped for `run`, whose ends are where those two are; they keep their handles on the far side. */
function swap(s: Subpath, i: number, j: number, run: PathNode[]): Subpath {
  const first = { ...s.nodes[i], out: run[0].out }
  const last = { ...s.nodes[j], in: run[run.length - 1].in }
  const inner = run.slice(1, -1)
  if (!s.closed) return { closed: false, nodes: [...s.nodes.slice(0, i), first, ...inner, last, ...s.nodes.slice(j + 1)] }
  // All the way round from a node back to itself, which may have moved.
  if (i === j) return { closed: true, nodes: [{ ...run[0], in: last.in }, ...inner] }
  const rest = runOf(s, j, i).slice(1, -1)
  return { closed: true, nodes: [first, ...inner, last, ...rest] }
}

/** Where `s` has the run `old` as a neighbor does, back to front: the indices it starts and ends at there. */
function findRun(s: Subpath, old: PathNode[]): [number, number] | null {
  const back = reverseNodes(old)
  const keys = back.slice(1).map((n, k) => segKey(back[k], n))
  const n = segCount(s)
  for (let i = 0; i < n; i++) {
    if (key(s.nodes[i]) !== key(back[0]) || (!s.closed && i + keys.length > n) || keys.length > n) continue
    if (keys.every((g, k) => segKey(...ends(s, (i + k) % n)) === g)) return [i, (i + keys.length) % s.nodes.length]
  }
  return null
}

/** The run of shape `id` from node `i` to node `j` of its outline `sub` swapped for `run`, and the same in a neighbor that shares all of it. */
export function swapRun(doc: Doc, id: string, sub: number, i: number, j: number, run: PathNode[], { share, frozen }: Sharing = {}): Doc {
  const me = doc.paths.find((p) => p.id === id)
  if (!me) return doc
  const subs = parse(me.d)
  const old = runOf(subs[sub], i, j)
  const near = boxOf(subs)
  const paths = doc.paths.map((p) => {
    if (p.id === id) return { ...p, d: serializePath(subs.map((s, k) => (k === sub ? swap(s, i, j, run) : s))) }
    if (!share || me.stroke || p.stroke || frozen?.has(p.id)) return p
    const theirs = parse(p.d)
    if (!touch(near, boxOf(theirs))) return p
    let hit = false
    const next = theirs.map((s) => {
      const at = findRun(s, old)
      if (!at) return s
      hit = true
      return swap(s, ...at, reverseNodes(run))
    })
    return hit ? { ...p, d: serializePath(next) } : p
  })
  return { ...doc, paths }
}
