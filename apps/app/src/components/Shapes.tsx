/**
 * Layers and shapes (#209), in Edit mode's panel. Their style is in StyleFields.tsx.
 *
 * The Layers list is the drawing as a tree, front to back as a drawing program
 * lists it: layers, the groups in them (and in each other), and every shape.
 * A row selects its shape, or everything in its group; a double-click (or F2)
 * renames it. Listed by color instead (as the Colors list groups them, in
 * paint order or by size) it finds shapes too small to click.
 * An eye hides a shape, or a group's shapes, and a padlock locks them while you work.
 * Hidden and locked are editing state only (`Edits.hidden`, `Edits.locked`),
 * so both export as usual.
 *
 * A trace can have thousands of shapes, so a section lists its rows only once
 * opened, a page at a time, and sizes are measured only for open sections
 * (and kept per path data).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ancestry, type GroupInfo, type ShownPath } from '../lib/doc'
import { MOD, SHIFT, TOUCH } from '../lib/keys'
import { useRowFocusRescue } from '../lib/focus'
import type { SelectMode } from './Canvas'
import { Section } from './controls/fields'
import { boundsOf, FlagButton, GroupIcon, NameButton, ShapeRow, type ShapeFlag } from './LayerRows'

export type { ShapeFlag }

const LIST_BY = 'inlay:layers-by'
/** Shapes listed at a time in one section; more on request. */
const PAGE = 100

const areaOf = (d: string) => {
  const b = boundsOf(d)
  return b ? b.w * b.h : 0
}

type Group = { key: string; label: string; swatch: string | null; ids: string[] }
/** A group or layer in the tree: what is in it, front first, and every shape under it. */
type Branch = { g: string; info: GroupInfo; layer: boolean; kids: (Branch | ShownPath)[]; ids: string[] }
const isBranch = (n: Branch | ShownPath): n is Branch => 'kids' in n
export type SelectIds = (ids: string[], how: SelectMode) => void

export function ShapesList(p: {
  /** Every shape, hidden ones too, in paint order (back to front). */
  paths: ShownPath[]
  hidden: ReadonlySet<string>
  locked: ReadonlySet<string>
  selected: ReadonlySet<string>
  onSelect: (id: string, how: SelectMode) => void
  onFlag: (flag: ShapeFlag, ids: string[], on: boolean) => void
  /** Group the selected shapes, or take them out of their groups. */
  onGroup: () => void
  onUngroup: () => void
  /** The drawing's groups and layers: their names and how they nest. */
  groups?: Record<string, GroupInfo>
  /** Select exactly these shapes (a group's, or one shape inside a group). */
  onSelectIds: SelectIds
  onRename: (what: 'shape' | 'group', id: string, name: string) => void
}) {
  // Layers or colors: remembered, as the open row is.
  const [by, setByState] = useState<'layers' | 'colour'>(() => {
    try {
      return localStorage.getItem(LIST_BY) === 'colour' ? 'colour' : 'layers'
    } catch {
      return 'layers'
    }
  })
  const setBy = (v: 'layers' | 'colour') => {
    setByState(v)
    try {
      localStorage.setItem(LIST_BY, v)
    } catch {
      // Private mode: the choice lasts the visit.
    }
  }
  const [sort, setSort] = useState<'order' | 'size'>('order')
  const [open, setOpen] = useState<Record<string, number>>({})
  // A section's order by size, worked out once per list of shapes, not every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- an empty cache each time the shapes or the grouping change
  const sizeOrder = useMemo(() => new Map<string, string[]>(), [p.paths, by])
  const byId = useMemo(() => new Map(p.paths.map((s, i) => [s.id, { s, n: i + 1 }])), [p.paths])

  const groups = useMemo(() => {
    if (by !== 'colour') return []
    const out = new Map<string, Group>()
    for (const s of p.paths.filter((q) => !q.mask)) {
      let g = out.get(s.fill)
      if (!g) out.set(s.fill, (g = { key: s.fill, label: s.fill, swatch: s.fill, ids: [] }))
      g.ids.push(s.id)
    }
    // Biggest first, as the Colours list.
    return [...out.values()].sort((a, b) => b.ids.length - a.ids.length)
  }, [p.paths, by])

  // The tree, front first: what is painted last is listed first, as a drawing program does.
  const tree = useMemo(() => {
    const root: Branch = { g: '', info: {}, layer: false, kids: [], ids: [] }
    if (by !== 'layers') return root
    const nest = ancestry({ groups: p.groups })
    let open: Branch[] = [root]
    for (let i = p.paths.length - 1; i >= 0; i--) {
      const s = p.paths[i]
      const chain = nest.chain(s.group)
      let keep = 1
      while (keep < open.length && open[keep].g === chain[keep - 1]) keep++
      open = open.slice(0, keep)
      for (const g of chain.slice(keep - 1)) {
        const b: Branch = { g, info: p.groups?.[g] ?? {}, layer: nest.isLayer(g), kids: [], ids: [] }
        open[open.length - 1].kids.push(b)
        open.push(b)
      }
      open[open.length - 1].kids.push(s)
      for (let k = 1; k < open.length; k++) open[k].ids.push(s.id)
    }
    return root
  }, [p.paths, p.groups, by])
  // The list reaches down to the selection, so a shape picked on the drawing (or a group just made) is in it.
  const reach = useMemo(() => {
    if (!p.selected.size) return 0
    const at = tree.kids.findIndex((k) => (isBranch(k) ? k.ids.some((id) => p.selected.has(id)) : p.selected.has(k.id)))
    return at < 0 ? 0 : at + 10
  }, [tree, p.selected])
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    listRef.current?.querySelector('[data-picked]')?.scrollIntoView({ block: 'nearest' })
  }, [p.selected, by])
  // A row deleted while it had focus: the row now in its place (or the last) takes it, not the page.
  const rowFocus = useRowFocusRescue(listRef, '[data-row-key] > button', tree)
  // Stable for the memoised rows, whatever App passes this render.
  const rename = useRef(p.onRename)
  rename.current = p.onRename
  const onRename = useCallback((what: 'shape' | 'group', id: string, name: string) => rename.current(what, id, name), [])
  const selectIds = useRef(p.onSelectIds)
  selectIds.current = p.onSelectIds
  // Every group's shapes by its row's key, for a range that takes in a group's row.
  const branchIds = useMemo(() => {
    const out = new Map<string, string[]>()
    const walk = (b: Branch) => b.kids.forEach((k) => isBranch(k) && (out.set(`g:${k.g}`, k.ids), walk(k)))
    walk(tree)
    return out
  }, [tree])
  const branches = useRef(branchIds)
  branches.current = branchIds
  /**
   * A click on a row, as a file list takes one: plain selects it, ⌘ or Ctrl adds
   * or drops it, and ⇧ selects every row on show from the last one clicked to
   * this one (rows inside a folded group count with their group's row).
   */
  const anchor = useRef<string | null>(null)
  const pick = useCallback((key: string, ids: string[], e: MouseEvent) => {
    const rows = e.shiftKey && anchor.current ? [...(listRef.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? [])].map((el) => el.dataset.rowKey!) : []
    const from = rows.indexOf(anchor.current ?? '')
    const to = rows.indexOf(key)
    if (from >= 0 && to >= 0) {
      const between = rows.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap((k) => (k.startsWith('g:') ? (branches.current.get(k) ?? []) : [k]))
      return selectIds.current([...new Set(between)], 'set')
    }
    anchor.current = key
    selectIds.current(ids, e.shiftKey || e.metaKey || e.ctrlKey ? 'toggle' : 'set')
  }, [])
  const onPickOne = useCallback((id: string, e: MouseEvent) => pick(id, [id], e), [pick])

  /** A level of the tree: its rows, a page at a time. A layer starts open, a group shut. */
  const level = (kids: (Branch | ShownPath)[], key: string, depth: number): ReactNode => {
    const shown = Math.max(open[`n:${key}`] ?? PAGE, depth ? 0 : reach)
    return (
      <>
        {kids.slice(0, shown).map((k, i) => {
          if (!isBranch(k)) {
            const n = byId.get(k.id)!.n
            return <ShapeRow key={k.id} id={k.id} n={n} d={k.d} fill={k.fill} mask={k.mask} name={k.name} depth={depth} hidden={p.hidden.has(k.id)} locked={p.locked.has(k.id)} selected={p.selected.has(k.id)} onPick={onPickOne} onFlag={p.onFlag} onRename={onRename} />
          }
          const isOpen = (open[k.g] ?? (k.layer ? 1 : 0)) > 0
          const label = k.info.name ?? (k.layer ? 'Layer' : `Group ${k.g.slice(1)}`)
          const allHidden = k.ids.every((id) => p.hidden.has(id))
          const allLocked = k.ids.every((id) => p.locked.has(id))
          const picked = k.ids.every((id) => p.selected.has(id))
          return (
            <li key={`${k.g}:${i}`} data-layer-row={k.layer ? 'layer' : 'group'} data-layer-name={label}>
              <div className={`flex items-center gap-1 pr-2 ${picked ? 'bg-accent-dim' : ''}`} style={{ paddingLeft: 4 + depth * 14 }} data-picked={picked ? '' : undefined} data-row-key={`g:${k.g}`}>
                <button className="grid size-6 shrink-0 place-items-center rounded text-ink-muted hover:bg-paper-sunk hover:text-ink" aria-expanded={isOpen} aria-label={`${isOpen ? 'Fold' : 'Open'} ${label}`} onClick={() => setOpen((o) => ({ ...o, [k.g]: isOpen ? 0 : 1 }))}>
                  <span aria-hidden="true" className={`transition-transform ${isOpen ? 'rotate-90' : ''}`}>
                    ›
                  </span>
                </button>
                <NameButton
                  name={label}
                  given={k.info.name}
                  className={`gap-2 py-1.5 text-[13px] ${k.layer ? 'font-semibold' : ''}`}
                  pressed={picked}
                  onPick={(e) => pick(`g:${k.g}`, k.ids, e)}
                  onRename={(name) => onRename('group', k.g, name)}
                  lead={<GroupIcon layer={k.layer} />}
                  trail={<span className="num ml-auto shrink-0 text-ink-muted">{k.ids.length}</span>}
                />
                <FlagButton flag="hidden" on={allHidden} what={`all ${k.ids.length} in ${label}`} onClick={() => p.onFlag('hidden', k.ids, !allHidden)} />
                <FlagButton flag="locked" on={allLocked} what={`all ${k.ids.length} in ${label}`} onClick={() => p.onFlag('locked', k.ids, !allLocked)} />
              </div>
              {isOpen && <ul className={depth ? '' : 'border-t border-rule-soft bg-paper-sunk/50'}>{level(k.kids, k.g, depth + 1)}</ul>}
            </li>
          )
        })}
        {kids.length > shown && (
          <li className="py-1 pr-2" style={{ paddingLeft: 12 + depth * 14 }}>
            <button className="text-[12.5px] text-ink-muted underline-offset-2 hover:text-ink hover:underline" onClick={() => setOpen((o) => ({ ...o, [`n:${key}`]: shown + PAGE * 2 }))}>
              Show {Math.min(PAGE * 2, kids.length - shown)} more of {kids.length - shown}
            </button>
          </li>
        )}
      </>
    )
  }

  const selectedGrouped = useMemo(() => p.paths.some((s) => s.group && p.selected.has(s.id)), [p.paths, p.selected])
  const anyHidden = p.hidden.size > 0
  const anyLocked = p.locked.size > 0
  return (
    <Section title="Layers" row="shapes" summary={`${p.paths.length.toLocaleString()} shapes${p.selected.size ? `, ${p.selected.size} selected` : ''}`}>
      <div
        className="space-y-3"
        data-shapes=""
        ref={listRef}
        {...rowFocus}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px]">
          <Toggle label="List by" value={by} options={[['layers', 'Layers'], ['colour', 'Color']]} onChange={setBy} />
          {by === 'colour' && <Toggle label="Order" value={sort} options={[['order', 'Paint order'], ['size', 'Size']]} onChange={setSort} />}
        </div>
        <div className="flex gap-2" data-shapes-grouping="">
          <button className="btn grow" disabled={p.selected.size < 2} onClick={() => { p.onGroup(); setBy('layers') }} data-shapes-group="">
            Group{p.selected.size > 1 ? ` ${p.selected.size} shapes` : ''}
          </button>
          <button className="btn grow" disabled={!selectedGrouped} onClick={p.onUngroup} data-shapes-ungroup="">
            Ungroup
          </button>
        </div>
        {by === 'layers' && (
          <ul className="divide-y divide-rule-soft rounded-md border border-rule" data-layers="">
            {level(tree.kids, '', 0)}
          </ul>
        )}
        <ul className={`divide-y divide-rule-soft rounded-md border border-rule ${by === 'colour' ? '' : 'hidden'}`}>
          {groups.map((g) => {
            const shown = open[g.key] ?? 0
            let ids = g.ids
            if (shown && sort === 'size') {
              let sorted = sizeOrder.get(g.key)
              if (!sorted) sizeOrder.set(g.key, (sorted = [...g.ids].sort((a, b) => areaOf(byId.get(b)!.s.d) - areaOf(byId.get(a)!.s.d))))
              ids = sorted
            }
            const allHidden = g.ids.every((id) => p.hidden.has(id))
            const allLocked = g.ids.every((id) => p.locked.has(id))
            return (
              <li key={`${by}-${g.key}`} data-shape-group={g.label}>
                <div className="flex items-center gap-2 px-2 py-1.5">
                  <button
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px]"
                    aria-expanded={shown > 0}
                    onClick={() => setOpen((o) => ({ ...o, [g.key]: shown ? 0 : PAGE }))}
                  >
                    <span aria-hidden="true" className={`text-ink-muted transition-transform ${shown ? 'rotate-90' : ''}`}>
                      ›
                    </span>
                    {g.swatch && <span aria-hidden="true" className="size-3.5 shrink-0 rounded-sm border border-rule" style={{ background: g.swatch }} />}
                    <span className={`truncate ${g.swatch ? 'num' : ''}`}>{g.label}</span>
                    <span className="num shrink-0 text-ink-muted">{g.ids.length}</span>
                  </button>
                  <FlagButton flag="hidden" on={allHidden} what={`all ${g.ids.length} in ${g.label}`} onClick={() => p.onFlag('hidden', g.ids, !allHidden)} />
                  <FlagButton flag="locked" on={allLocked} what={`all ${g.ids.length} in ${g.label}`} onClick={() => p.onFlag('locked', g.ids, !allLocked)} />
                </div>
                {shown > 0 && (
                  <ul className="border-t border-rule-soft bg-paper-sunk/50 pb-1">
                    {ids.slice(0, shown).map((id) => {
                      const { s, n } = byId.get(id)!
                      return <ShapeRow key={id} id={id} n={n} d={s.d} fill={s.fill} name={s.name} depth={1} hidden={p.hidden.has(id)} locked={p.locked.has(id)} selected={p.selected.has(id)} onPick={onPickOne} onFlag={p.onFlag} onRename={onRename} />
                    })}
                    {ids.length > shown && (
                      <li className="px-2 pt-1">
                        <button className="text-[12.5px] text-ink-muted underline-offset-2 hover:text-ink hover:underline" onClick={() => setOpen((o) => ({ ...o, [g.key]: shown + PAGE * 2 }))}>
                          Show {Math.min(PAGE * 2, ids.length - shown)} more of {ids.length - shown}
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
        {(anyHidden || anyLocked) && (
          <div className="flex gap-2">
            {anyHidden && (
              <button className="btn grow" onClick={() => p.onFlag('hidden', [...p.hidden], false)}>
                Show all
              </button>
            )}
            {anyLocked && (
              <button className="btn grow" onClick={() => p.onFlag('locked', [...p.locked], false)}>
                Unlock all
              </button>
            )}
          </div>
        )}
        <p className="field-hint">{TOUCH ? 'Tap a row to select it; its outline shows on the drawing.' : `Click a row to select it, ${MOD}-click to add one, ${SHIFT}-click to select every row from the last one you clicked to this one; its outline shows on the drawing. Select two or more to group them, and double-click a name (or press F2) to change it.`} The front of the drawing is at the top. Hidden and locked shapes still export.</p>
      </div>
    </Section>
  )
}

function Toggle<T extends string>(p: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-ink-muted">{p.label}</span>
      <div role="radiogroup" aria-label={p.label} className="flex gap-px overflow-hidden rounded-md border border-rule bg-rule">
        {p.options.map(([v, l]) => (
          <button key={v} role="radio" aria-checked={p.value === v} className={`px-2 py-1 ${p.value === v ? 'bg-ink text-paper' : 'bg-paper hover:bg-paper-sunk'}`} onClick={() => p.onChange(v)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The Fill tool's panel: what a click does, the colour, and why the last click did nothing. */
export function BucketFields(p: { colour: string; onColour: (hex: string) => void; inks: string[]; busy: boolean; error: string | null }) {
  const swatches = [...new Set(p.inks.map((h) => h.toLowerCase()))].slice(0, 16)
  return (
    <div className="space-y-3" data-bucket-fields="">
      <p className="field-hint">
        Click a shape to fill it with this color, or click between shapes (inside an outline traced as Line art, say) to fill the area they enclose, behind the lines. A
        break in a hand-drawn line lets the fill run into the next area.
      </p>
      <div className="flex items-center gap-2">
        <input type="color" className="size-8 shrink-0 cursor-pointer rounded border border-rule" value={p.colour} onChange={(e) => p.onColour(e.target.value)} aria-label="Fill tool color" />
        <span className="num grow text-[13px]">{p.colour}</span>
        <span className="text-[12.5px] text-ink-muted" role="status">{p.busy ? 'Filling…' : ''}</span>
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Fill with a color from the drawing">
          {swatches.map((hex) => (
            <button
              key={hex}
              className={`size-6 rounded border ${hex === p.colour.toLowerCase() ? 'border-ink ring-1 ring-ink' : 'border-rule'}`}
              style={{ background: hex }}
              title={hex}
              aria-label={`Fill with ${hex}`}
              aria-pressed={hex === p.colour.toLowerCase()}
              onClick={() => p.onColour(hex)}
            />
          ))}
        </div>
      )}
      {p.error && (
        <p role="alert" className="text-[12.5px] text-accent" data-bucket-error="">
          {p.error}
        </p>
      )}
    </div>
  )
}
