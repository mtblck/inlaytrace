/** The drawing's groups and layers: how they nest, their names, and the paint order of what's in them. */
import type { Doc, DocPath, GroupInfo } from './doc'

export const GROUP = /^g\d+$/

/** A name as kept: one line of at most 80 characters, or nothing. It is only ever shown as text and written escaped. */
export function cleanName(name: unknown): string | undefined {
  if (typeof name !== 'string') return undefined
  // eslint-disable-next-line no-control-regex
  const s = name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim()
  return s || undefined
}

let nextGroup = 1
export const newGroupId = () => `g${nextGroup++}`
/** After restoring a document, new group ids must not reuse its ones. */
export function reserveGroups(doc: Doc | null) {
  for (const g of [...(doc?.paths ?? []).map((p) => p.group), ...Object.keys(doc?.groups ?? {})]) {
    const n = Number(g?.slice(1))
    if (g && Number.isFinite(n) && n >= nextGroup) nextGroup = n + 1
  }
}

/**
 * How the groups nest. `chain`: a group's ancestors and itself, outermost
 * first. `layer`: the innermost layer it is in (or is). `unit`: the outermost
 * group under those layers, the one a click on a member selects.
 */
export function ancestry(doc: { groups?: Record<string, GroupInfo> }) {
  const chains = new Map<string, string[]>()
  const chain = (g: string | undefined): string[] => {
    if (!g || !GROUP.test(g)) return []
    let c = chains.get(g)
    if (!c) {
      c = [g]
      const seen = new Set(c)
      for (let up = doc.groups?.[g]?.parent; up && GROUP.test(up) && !seen.has(up); up = doc.groups?.[up]?.parent) {
        c.unshift(up)
        seen.add(up)
      }
      chains.set(g, c)
    }
    return c
  }
  const layers = (g: string | undefined) => {
    const c = chain(g)
    let n = 0
    while (n < c.length && doc.groups?.[c[n]]?.layer) n++
    return n
  }
  return {
    chain,
    layer: (g: string | undefined): string | undefined => chain(g)[layers(g) - 1],
    unit: (g: string | undefined): string | undefined => chain(g)[layers(g)],
    isLayer: (g: string) => layers(g) === chain(g).length,
  }
}

/** Every path in a group, or in a group inside it. */
export function groupMembers(doc: Doc, group: string): string[] {
  const tree = ancestry(doc)
  return doc.paths.filter((p) => tree.chain(p.group).includes(group)).map((p) => p.id)
}

/** The ids, plus every other member of the unit (the outermost group under its layers) any of them is in. */
export function withGroups(doc: Doc, ids: string[]): string[] {
  const tree = ancestry(doc)
  const picked = new Set(ids)
  const units = new Set(doc.paths.filter((p) => p.group && picked.has(p.id)).map((p) => tree.unit(p.group)))
  units.delete(undefined)
  if (!units.size) return ids
  const out = [...ids]
  for (const p of doc.paths) if (p.group && units.has(tree.unit(p.group)) && !picked.has(p.id)) out.push(p.id)
  return out
}

/**
 * Group the paths (and the groups they're in) as one group: the groups stay
 * as groups inside it. Members move together to where the topmost of them was
 * painted, in their own order, so grouping only changes the picture where a
 * member was between two others. The new group sits in that topmost member's layer.
 */
export function groupPaths(doc: Doc, ids: string[]): Doc {
  const all = new Set(withGroups(doc, ids))
  if (all.size < 2) return doc
  const tree = ancestry(doc)
  const members = doc.paths.filter((p) => all.has(p.id))
  // Already one group and nothing else: nothing to do.
  const units = new Set(members.map((p) => tree.unit(p.group) ?? p.id))
  if (units.size < 2) return doc
  const group = newGroupId()
  const top = doc.paths.reduce((last, p, i) => (all.has(p.id) ? i : last), -1)
  const layer = tree.layer(doc.paths[top].group)
  const groups: Record<string, GroupInfo> = { ...doc.groups, [group]: layer ? { parent: layer } : {} }
  for (const p of members) {
    const unit = tree.unit(p.group)
    if (unit) groups[unit] = { ...groups[unit], parent: group }
  }
  const moved = members.map((p) => (tree.unit(p.group) ? p : { ...p, group }))
  const before = doc.paths.slice(0, top + 1).filter((p) => !all.has(p.id))
  const after = doc.paths.slice(top + 1)
  return { ...doc, paths: [...before, ...moved, ...after], groups }
}

/** Take a group apart: its shapes and the groups inside it move up into whatever it was in. */
export function dissolveGroup(doc: Doc, group: string): Doc {
  const parent = doc.groups?.[group]?.parent
  const groups: Record<string, GroupInfo> = {}
  for (const [g, info] of Object.entries(doc.groups ?? {})) {
    if (g === group) continue
    if (info.parent !== group) groups[g] = info
    else {
      const { parent: _, ...rest } = info
      groups[g] = parent ? { ...rest, parent } : rest
    }
  }
  return {
    ...doc,
    paths: doc.paths.map((p) => {
      if (p.group !== group) return p
      const { group: _, ...rest } = p
      return parent ? { ...rest, group: parent } : rest
    }),
    groups,
  }
}

/** Ungroup every group the paths are in: one level, so the groups inside come out whole. */
export function ungroupPaths(doc: Doc, ids: string[]): Doc {
  const tree = ancestry(doc)
  const units = new Set(doc.paths.filter((p) => p.group && ids.includes(p.id)).map((p) => tree.unit(p.group)))
  units.delete(undefined)
  let out = doc
  for (const g of units) out = dissolveGroup(out, g!)
  return out
}

/** Name a shape or a group; an empty name takes it away. */
export function renamePath(doc: Doc, id: string, name: string): Doc {
  const clean = cleanName(name)
  return {
    ...doc,
    paths: doc.paths.map((p) => {
      if (p.id !== id) return p
      const { name: _, ...rest } = p
      return clean ? { ...rest, name: clean } : rest
    }),
  }
}
export function renameGroup(doc: Doc, group: string, name: string): Doc {
  if (!GROUP.test(group)) return doc
  const clean = cleanName(name)
  const { name: _, ...rest } = doc.groups?.[group] ?? {}
  return { ...doc, groups: { ...doc.groups, [group]: clean ? { ...rest, name: clean } : rest } }
}

/** Saved groups with anything malformed dropped, and only those some path is still in. */
export function checkGroups(x: unknown, paths: { group?: string }[]): Record<string, GroupInfo> | undefined {
  if (!x || typeof x !== 'object') return undefined
  const raw = x as Record<string, unknown>
  const all: Record<string, GroupInfo> = {}
  for (const [g, v] of Object.entries(raw)) {
    if (!GROUP.test(g) || !v || typeof v !== 'object') continue
    const info = v as Record<string, unknown>
    const name = cleanName(info.name)
    all[g] = { ...(name ? { name } : {}), ...(typeof info.parent === 'string' && GROUP.test(info.parent) && info.parent !== g ? { parent: info.parent } : {}), ...(info.layer === true ? { layer: true as const } : {}) }
  }
  const tree = ancestry({ groups: all })
  const live = new Set(paths.flatMap((p) => tree.chain(p.group)))
  const out = Object.fromEntries(Object.entries(all).filter(([g]) => live.has(g)))
  return Object.keys(out).length ? out : undefined
}

export type Arrange = 'forward' | 'backward' | 'front' | 'back'

/**
 * Change the paint order of the paths (whole groups, since a group's members
 * stay together). Forward and backward move each past one neighbour (a path,
 * or a whole group); front and back move them to the top or bottom, keeping
 * their order among themselves.
 */
export function arrange(doc: Doc, ids: string[], how: Arrange): Doc {
  const picked = new Set(withGroups(doc, ids))
  if (!picked.size) return doc
  // Units: a group's run of paths (the groups inside it too), or a single path.
  const tree = ancestry(doc)
  const units: DocPath[][] = []
  for (const p of doc.paths) {
    const last = units[units.length - 1]
    const unit = tree.unit(p.group)
    if (unit && last && tree.unit(last[0].group) === unit) last.push(p)
    else units.push([p])
  }
  const sel = (u: DocPath[]) => picked.has(u[0].id)
  let out: DocPath[][]
  if (how === 'front' || how === 'back') {
    const mine = units.filter(sel)
    const rest = units.filter((u) => !sel(u))
    out = how === 'front' ? [...rest, ...mine] : [...mine, ...rest]
  } else {
    out = [...units]
    // Walk against the direction of travel so a run of selected units moves as one.
    const order = how === 'forward' ? [...out.keys()].reverse() : [...out.keys()]
    for (const i of order) {
      const j = how === 'forward' ? i + 1 : i - 1
      if (j < 0 || j >= out.length || !sel(out[i]) || sel(out[j])) continue
      ;[out[i], out[j]] = [out[j], out[i]]
    }
  }
  return { ...doc, paths: out.flat() }
}
