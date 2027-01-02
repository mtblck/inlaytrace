/** The rows of the Layers list (Shapes.tsx): a shape's, and the name, eye and padlock a group's has too. */
import { memo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { pathBounds, type Box } from '../lib/transform'

export type ShapeFlag = 'hidden' | 'locked'

// Bounds by path data, so a re-render (every edit makes new path objects) doesn't measure again.
const boundsCache = new Map<string, Box | null>()
export function boundsOf(d: string) {
  let b = boundsCache.get(d)
  if (b === undefined) {
    if (boundsCache.size > 50000) boundsCache.clear()
    b = pathBounds(d)
    boundsCache.set(d, b)
  }
  return b
}

// One row a shape; memoised, since an edit elsewhere re-renders the list.
export const ShapeRow = memo(function ShapeRow(p: {
  id: string
  n: number
  d: string
  fill: string
  name?: string
  mask?: true
  depth: number
  hidden: boolean
  locked: boolean
  selected: boolean
  onPick: (id: string, e: MouseEvent) => void
  onFlag: (flag: ShapeFlag, ids: string[], on: boolean) => void
  onRename: (what: 'shape' | 'group', id: string, name: string) => void
}) {
  const b = boundsOf(p.d)
  const off = p.hidden || p.locked
  const label = p.name ?? (p.mask ? 'Clip mask' : `Shape ${p.n}`)
  const what = p.name ?? (p.mask ? 'the clip mask' : `shape ${p.n}`)
  return (
    <li className={`flex items-center gap-2 pr-2 ${p.selected ? 'bg-accent-dim' : ''}`} style={{ paddingLeft: 10 + p.depth * 14 }} data-shape-row={p.id} data-row-key={p.id} data-picked={p.selected ? '' : undefined}>
      <NameButton
        name={label}
        given={p.name}
        className={`gap-2 py-1 text-[12.5px] ${off ? 'text-ink-muted' : ''}`}
        pressed={p.selected}
        disabled={off}
        title={off ? `${p.hidden ? 'Hidden' : 'Locked'}: ${p.hidden ? 'show' : 'unlock'} it to select it` : undefined}
        onPick={(e) => p.onPick(p.id, e)}
        onRename={(name) => p.onRename('shape', p.id, name)}
        lead={<span aria-hidden="true" className="size-3 shrink-0 rounded-sm border border-rule" style={p.mask ? undefined : { background: p.fill }} />}
        trail={
          b && (
            <span className="num ml-auto shrink-0 text-ink-muted">
              {Math.max(1, Math.round(b.w))}×{Math.max(1, Math.round(b.h))}
            </span>
          )
        }
      />
      {/* A mask isn't drawn as it is. */}
      {!p.mask && <FlagButton flag="hidden" on={p.hidden} what={what} onClick={() => p.onFlag('hidden', [p.id], !p.hidden)} />}
      <FlagButton flag="locked" on={p.locked} what={what} onClick={() => p.onFlag('locked', [p.id], !p.locked)} />
    </li>
  )
})

/**
 * A row's name: a button that selects, and on a double-click or F2 a field to
 * rename it in. Enter or leaving the field keeps the name, Escape drops it;
 * an empty name goes back to the row's own ("Shape 3").
 */
export function NameButton(p: {
  name: string
  given?: string
  className: string
  pressed: boolean
  disabled?: boolean
  title?: string
  lead: ReactNode
  trail: ReactNode
  onPick: (e: MouseEvent) => void
  onRename: (name: string) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const done = (keep: boolean) => {
    if (text === null) return
    if (keep && text.trim() !== (p.given ?? '')) p.onRename(text)
    setText(null)
    requestAnimationFrame(() => button.current?.focus())
  }
  if (text !== null)
    return (
      <span className={`flex min-w-0 flex-1 items-center ${p.className}`}>
        {p.lead}
        <input
          autoFocus
          className="min-w-0 flex-1 rounded border border-ink bg-paper px-1 py-0 text-[12.5px] font-normal"
          value={text}
          maxLength={80}
          aria-label={`Name for ${p.name}`}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => done(true)}
          onKeyDown={(e) => {
            // Its own keys: the app's shortcuts (Delete, V, Ctrl G) are not for a name being typed.
            e.stopPropagation()
            if (e.key === 'Enter') done(true)
            if (e.key === 'Escape') done(false)
          }}
          data-rename=""
        />
      </span>
    )
  return (
    <button
      ref={button}
      className={`flex min-w-0 flex-1 items-center text-left ${p.className}`}
      aria-pressed={p.pressed}
      disabled={p.disabled}
      title={p.title}
      onClick={p.onPick}
      onDoubleClick={() => setText(p.given ?? '')}
      onKeyDown={(e) => {
        if (e.key === 'F2') {
          e.preventDefault()
          setText(p.given ?? '')
        }
      }}
    >
      {p.lead}
      <span className="truncate" data-row-name="">
        {p.name}
      </span>
      {p.trail}
    </button>
  )
}

/** A layer (a stack of sheets) or a group (a folder). */
export function GroupIcon({ layer }: { layer: boolean }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" className="shrink-0 text-ink-muted">
      {layer ? <path d="M8 2l6 3.2-6 3.2-6-3.2zM2 8.4l6 3.2 6-3.2M2 11.4l6 3.2 6-3.2" /> : <path d="M1.5 4.5h4.2l1.5 1.5h7.3v7h-13z" />}
    </svg>
  )
}

const EYE = 'M1.5 9s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5zM9 11a2 2 0 100-4 2 2 0 000 4z'
const EYE_OFF = 'M2.5 2.5l13 13M7.2 4.3A7.7 7.7 0 019 4c4.8 0 7.5 5 7.5 5a12 12 0 01-2 2.6M11 13.6A7 7 0 019 14c-4.8 0-7.5-5-7.5-5a12 12 0 012.9-3.3'
const LOCK = 'M4.5 8h9v7.5h-9zM6.5 8V5.5a2.5 2.5 0 015 0V8'
const UNLOCK = 'M4.5 8h9v7.5h-9zM6.5 8V5.5a2.5 2.5 0 014.9-.7'

/** The label says what a click does ("Show shape 3"), so it isn't also a pressed toggle, which would read as the opposite. */
export function FlagButton(p: { flag: ShapeFlag; on: boolean; what: string; onClick: () => void }) {
  const label = p.flag === 'hidden' ? (p.on ? `Show ${p.what}` : `Hide ${p.what}`) : p.on ? `Unlock ${p.what}` : `Lock ${p.what}`
  const d = p.flag === 'hidden' ? (p.on ? EYE_OFF : EYE) : p.on ? LOCK : UNLOCK
  return (
    <button className={`grid size-6 shrink-0 place-items-center rounded hover:bg-paper-sunk ${p.on ? 'text-ink' : 'text-ink-faint hover:text-ink'}`} aria-label={label} title={label} onClick={p.onClick} data-flag={p.flag} data-on={p.on ? '' : undefined}>
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={d} />
      </svg>
    </button>
  )
}
