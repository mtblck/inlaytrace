/**
 * The right-click menu on the selection: Combine, the clip mask, Break apart, Tidy, Outline stroke, Join ends, Transform again,
 * Duplicate, Flip, Group, paint order, Edit nodes and Delete, where the panel has them too. Hovering or
 * focusing a command draws its result on the canvas first (state/editing/useCommands).
 *
 * A menu in the ARIA sense: arrow keys, Home and End move between the items,
 * Enter or Space picks one, Esc or Tab closes it, and focus goes back to where it was.
 */
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Command } from '../lib/commands'
import type { DocPath } from '../lib/doc'
import { tidyFits, TIDY_LABEL } from '../lib/tidy'
import { ALT, combo, MAC, MOD, SHIFT } from '../lib/keys'
import type { NodeRef } from '../lib/pathdata'
import { joinOffer } from '../lib/pathEnds'
import type { MenuAt } from '../state/editing/useCommands'

type Item = { label: string; hint?: string; command?: Command; run?: () => void; danger?: boolean }

const article = (word: string) => (/^[aeiou]/.test(word) ? 'an' : 'a')

export type SelectionMenuProps = {
  at: MenuAt
  /** The selected shapes. */
  paths: DocPath[]
  breakable: boolean
  /** Two things or more are selected, so the top one can crop the rest; something selected has a mask. */
  maskable?: boolean
  masked?: boolean
  grouped: boolean
  onClose: () => void
  onPreview: (c: Command | null) => void
  onCommand: (c: Command) => Promise<string | null>
  onGroup: () => void
  onUngroup: () => void
  onEditNodes: (id: string) => void
  /** What Transform Again would do; none before the first transform, when its key duplicates. */
  again?: Command | null
  /** Set in Direct select with nodes selected: Delete removes those nodes, as the Delete key does. */
  onDeleteNodes?: () => void
  /** Set in Direct select: the nodes picked, which Join ends joins. */
  nodes?: NodeRef[]
}

/** The menu's items for this selection, in groups. */
export function menuItems(p: Pick<SelectionMenuProps, 'paths' | 'breakable' | 'maskable' | 'masked' | 'grouped' | 'onGroup' | 'onUngroup' | 'onEditNodes' | 'again' | 'onDeleteNodes' | 'nodes'>): Item[][] {
  const filled = p.paths.filter((x) => !x.stroke)
  const combine: Item[] =
    filled.length >= 2 && filled.length === p.paths.length
      ? [
          { label: 'Unite', hint: 'Join the shapes into one', command: { kind: 'combine', op: 'unite' } },
          { label: 'Subtract', hint: 'Cut the front shapes out of the back one', command: { kind: 'combine', op: 'subtract' } },
          { label: 'Intersect', hint: 'Keep only where every shape overlaps', command: { kind: 'combine', op: 'intersect' } },
          { label: 'Divide', hint: 'Split into pieces at every edge', command: { kind: 'combine', op: 'divide' } },
        ]
      : []
  // One shape: name what it would become. Several: each becomes its own closest shape.
  const best = filled.length === 1 ? tidyFits(filled[0].d)?.[0] : null
  const shape: Item[] = [
    ...(p.breakable ? [{ label: 'Break apart', hint: 'Make each separate area a shape of its own', command: { kind: 'apart' } } as Item] : []),
    ...(filled.length > 1 || best ? [{ label: best ? `Tidy into ${article(TIDY_LABEL[best.kind].toLowerCase())} ${TIDY_LABEL[best.kind].toLowerCase()}` : 'Tidy shapes', hint: 'Redraw as the clean shape it’s closest to', command: { kind: 'tidy', shape: 'best' } } as Item] : []),
  ]
  const lines = p.paths.length - filled.length
  if (lines) shape.push({ label: lines > 1 ? 'Outline strokes' : 'Outline stroke', hint: 'Turn the line into a filled shape as wide as its stroke', command: { kind: 'outline' } })
  const join = joinOffer(p.paths, p.nodes)
  const how = join === 'close' ? 'Join the line’s two ends' : p.nodes ? 'Join the two ends picked' : 'Make one line, joined where the ends are nearest'
  if (join) shape.push({ label: join === 'close' ? 'Close line' : 'Join ends', hint: `${how} (${combo(MOD, 'J')})`, command: { kind: 'join', ...(p.nodes ? { nodes: p.nodes } : {}) } })
  const copy: Item[] = [
    ...(p.again ? [{ label: 'Transform again', hint: `Repeat the last move, scale, turn, flip or copy (${combo(MOD, 'D')})`, command: p.again }] : []),
    { label: 'Duplicate', hint: `A copy, a step down and to the right (${p.again ? '' : `${combo(MOD, 'D')}, or `}${ALT}-drag)`, command: { kind: 'duplicate' } },
    { label: 'Flip horizontal', hint: `Left to right, across the middle of the selection (${combo(SHIFT, 'H')})`, command: { kind: 'flip', axis: 'h' } },
    { label: 'Flip vertical', hint: `Top to bottom, across the middle of the selection (${combo(SHIFT, 'V')})`, command: { kind: 'flip', axis: 'v' } },
  ]
  const order: Item[] = [
    ...(p.paths.length > 1 ? [{ label: 'Group', run: p.onGroup }] : []),
    ...(p.grouped ? [{ label: 'Ungroup', run: p.onUngroup }] : []),
    { label: 'Bring to front', command: { kind: 'arrange', how: 'front' } },
    { label: 'Send to back', command: { kind: 'arrange', how: 'back' } },
    ...(p.paths.length === 1 ? [{ label: 'Edit nodes', run: () => p.onEditNodes(p.paths[0].id) }] : []),
  ]
  const mask: Item[] = [
    ...(p.maskable ? [{ label: 'Use top as mask', hint: `Show the other shapes only inside the top one (${combo(MOD, '7')})`, command: { kind: 'mask' } } as Item] : []),
    ...(p.masked ? [{ label: 'Release mask', hint: `Show the shapes whole again, with the mask back as a shape (${combo(MAC ? ALT + MOD : `${MOD}+${ALT}`, '7')})`, command: { kind: 'unmask' } } as Item] : []),
  ]
  const remove: Item[] = [
    p.onDeleteNodes
      ? { label: 'Delete nodes', hint: 'Remove the selected nodes and refit the curve', run: p.onDeleteNodes, danger: true }
      : { label: p.paths.length > 1 ? `Delete ${p.paths.length} shapes` : 'Delete', command: { kind: 'delete' }, danger: true },
  ]
  return [combine, mask, shape, copy, order, remove].filter((g) => g.length)
}

export function SelectionMenu(p: SelectionMenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [place, setPlace] = useState(p.at)
  const groups = useMemo(() => menuItems(p), [p.paths, p.breakable, p.maskable, p.masked, p.grouped, p.again, !!p.onDeleteNodes, p.nodes]) // eslint-disable-line react-hooks/exhaustive-deps -- the handlers are fresh each render
  // Focus previews only once the keyboard is in use: opened by a right-click, the drawing changes only on hover.
  const keyed = useRef(!!p.at.keys)
  const flat = groups.flat()
  const { onClose, onPreview } = p

  // Kept inside the window, opened at the pointer; focus to the first item, and back when it closes.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPlace({ x: Math.max(4, Math.min(p.at.x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(p.at.y, window.innerHeight - r.height - 4)) })
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
    // A press anywhere else closes it (the press goes on to do what it does there).
    const outside = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', outside, true)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      if (back?.isConnected) back.focus({ preventScroll: true })
    }
  }, [p.at, onClose])

  const pick = async (item: Item) => {
    if (busy) return
    if (item.run) {
      item.run()
      return onClose()
    }
    if (!item.command) return
    setBusy(true)
    const why = await p.onCommand(item.command)
    setBusy(false)
    if (why) setError(why)
    else onClose()
  }

  const onKey = (e: KeyboardEvent) => {
    keyed.current = true
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => items[(i + items.length) % items.length]?.focus()
    if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(-1)
    else if (e.key === 'Escape' || e.key === 'Tab') onClose()
    // Every other key stays in the menu: Delete or an arrow here isn't meant for the drawing.
    if (e.key !== 'Enter' && e.key !== ' ') e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Selection"
      className="fixed z-50 min-w-48 rounded-md border border-rule bg-paper py-1 text-[13px] shadow-lg"
      style={{ left: place.x, top: place.y }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
      onPointerLeave={() => onPreview(null)}
      data-selection-menu=""
    >
      {groups.map((g, gi) => (
        <div key={gi} role="group" className={gi ? 'mt-1 border-t border-rule pt-1' : ''}>
          {g.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              // aria-disabled, not disabled: a disabled button drops focus to the page, and the arrow keys with it.
              aria-disabled={busy || undefined}
              title={item.hint}
              className={`block w-full px-3 py-1 text-left hover:bg-ink/5 focus:bg-ink/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--c-accent)] focus-visible:ring-inset ${item.danger ? 'text-accent' : ''}`}
              onPointerEnter={() => onPreview(item.command ?? null)}
              onFocus={() => keyed.current && onPreview(item.command ?? null)}
              onClick={() => void pick(item)}
              data-menu-item={item.label}
            >
              {item.label}
            </button>
          ))}
        </div>
      ))}
      {error && (
        <p role="alert" className="max-w-64 border-t border-rule px-3 pt-1.5 pb-1 text-[12.5px] text-accent">
          {error}
        </p>
      )}
      {flat.length === 0 && <p className="px-3 py-1 text-ink-muted">Nothing to do here.</p>}
    </div>
  )
}
