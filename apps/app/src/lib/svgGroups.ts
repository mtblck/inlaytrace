import type { Trace, TracedPath } from './svg'

/**
 * The groups worth keeping: none that are empty, no nameless group holding a
 * single thing, and no nameless group wrapped round every shape (a file's one
 * outer <g>), which would make any click select the whole drawing. One with a clip mask stays, for the mask.
 */
export function tidyGroups(paths: TracedPath[], all: NonNullable<Trace['groups']>): { paths: TracedPath[]; groups: NonNullable<Trace['groups']> } {
  let groups = { ...all }
  let out = paths
  const masked = new Set(paths.map((p) => p.mask))
  for (let round = 0; round < 50; round++) {
    // What each group holds directly (shapes, and groups with shapes in them), and in all.
    const direct = new Map<string, number>()
    const total = new Map<string, number>()
    for (const p of out) {
      if (p.group && groups[p.group]) direct.set(p.group, (direct.get(p.group) ?? 0) + 1)
      for (let k = p.group, i = 0; k && groups[k] && i < 100; k = groups[k].parent, i++) total.set(k, (total.get(k) ?? 0) + 1)
    }
    for (const [g, v] of Object.entries(groups)) if (v.parent && groups[v.parent] && total.get(g)) direct.set(v.parent, (direct.get(v.parent) ?? 0) + 1)
    const drop = new Set<string>()
    for (const [g, v] of Object.entries(groups)) {
      const n = total.get(g) ?? 0
      if (!n || (!v.name && !v.layer && !masked.has(g) && ((direct.get(g) ?? 0) < 2 || n === out.length))) drop.add(g)
    }
    if (!drop.size) break
    // Whatever was in a dropped group moves up to the nearest group that stays.
    const stays = (g: string | undefined) => {
      let k = g
      for (let i = 0; k && (drop.has(k) || !groups[k]) && i < 100; i++) k = groups[k]?.parent
      return k && groups[k] && !drop.has(k) ? k : undefined
    }
    out = out.map((p) => {
      if (!p.group || (groups[p.group] && !drop.has(p.group))) return p
      const { group: _, ...rest } = p
      const up = stays(p.group)
      return up ? { ...rest, group: up } : rest
    })
    const next: typeof groups = {}
    for (const [g, v] of Object.entries(groups)) {
      if (drop.has(g)) continue
      const { parent: _, ...rest } = v
      const up = stays(v.parent)
      next[g] = up ? { ...rest, parent: up } : rest
    }
    groups = next
  }
  return { paths: out, groups }
}
