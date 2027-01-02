/** How the selection's lines are drawn: their width, ends, corners and dashes. What they don't share shows as none picked. */
import { useRef, useState } from 'react'
import type { ShownPath } from '../lib/doc'
import type { LineStyle } from '../lib/lineStyle'
import type { StylePatch } from '../lib/shapeStyle'
import { Choice } from './controls/fields'

type Dashes = 'solid' | 'dashed' | 'dotted' | 'custom'
const dashesOf = (line?: LineStyle): Dashes => (!line?.dash ? 'solid' : line.dash.length > 2 ? 'custom' : line.dash[0] ? 'dashed' : 'dotted')
const show = (v: number) => String(Math.round(v * 100) / 100)

export function LineStyleFields(p: { paths: ShownPath[]; onStyle: (patch: StylePatch, key: string) => void }) {
  const lines = p.paths.filter((s) => s.stroke)
  const same = <T,>(f: (s: ShownPath) => T) => (lines.every((s) => f(s) === f(lines[0])) ? f(lines[0]) : undefined)
  const width = same((s) => s.stroke)
  const dashes = same((s) => dashesOf(s.line))
  // Dashes are kept in widths of the line and typed in px, so they show only for lines of one width.
  const dash = width && same((s) => s.line?.dash?.join(' ')) ? lines[0].line!.dash! : null
  const setDash = (i: number, px: number) => p.onStyle({ line: { dash: dash!.map((v, k) => (k === i ? px / width! : v)) } }, `dash-${i}`)
  const pick = (v: Dashes) => {
    if (v === 'solid') p.onStyle({ line: { dash: null } }, 'dashes')
    else if (v === 'dashed') p.onStyle({ line: { dash: [3, 3] } }, 'dashes')
    else if (v === 'dotted') p.onStyle({ line: { dash: [0, 2] } }, 'dashes')
  }
  return (
    <div className="space-y-3" data-line-style="">
      {width && lines.length === p.paths.length && <Px label="Stroke width" value={width} min={0.1} onValue={(v) => p.onStyle({ stroke: v }, 'stroke')} />}
      <Choice
        label="Ends"
        value={same((s) => s.line?.cap ?? 'round')}
        options={[
          ['round', 'Round'],
          ['butt', 'Flat'],
          ['square', 'Square'],
        ]}
        onChange={(cap) => p.onStyle({ line: { cap } }, 'cap')}
      />
      <Choice
        label="Corners"
        value={same((s) => s.line?.join ?? 'round')}
        options={[
          ['round', 'Round'],
          ['miter', 'Sharp'],
          ['bevel', 'Beveled'],
        ]}
        onChange={(join) => p.onStyle({ line: { join } }, 'join')}
      />
      <label className="flex items-center gap-2 text-[13px]">
        <span className="field-label">Dashes</span>
        <select className="rounded-md border border-rule bg-paper px-2 py-1 text-[13px]" value={dashes ?? ''} onChange={(e) => pick(e.target.value as Dashes)} data-dashes="">
          {!dashes && (
            <option value="" disabled>
              Mixed
            </option>
          )}
          <option value="solid">None</option>
          <option value="dashed">Dashed</option>
          <option value="dotted">Dotted</option>
          {dashes === 'custom' && <option value="custom">As in the file</option>}
        </select>
      </label>
      {!width && dashes !== 'solid' && dashes !== 'custom' && <p className="text-[12px] text-ink-muted">Select lines of one width to set their lengths.</p>}
      {dash && dashes !== 'custom' && (
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {dashes === 'dashed' && <Px label="Dash" value={dash[0] * width!} min={0.1} onValue={(v) => setDash(0, v)} />}
          <Px label="Gap" value={dash[1] * width!} min={0.1} onValue={(v) => setDash(1, v)} />
        </div>
      )}
    </div>
  )
}

/** A length as typed: a half-typed "0." stays on screen, and only one above 0 is applied. */
function Px(p: { label: string; value: number; min: number; onValue: (v: number) => void }) {
  const [text, setText] = useState(show(p.value))
  const applied = useRef(p.value)
  // Changed elsewhere (undo): show it. What was typed comes back a hair off, from being kept in widths.
  if (Math.abs(applied.current - p.value) > 0.005 * Math.max(1, p.value)) {
    applied.current = p.value
    if (Number(text) !== p.value) setText(show(p.value))
  }
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <span className="field-label">{p.label}</span>
      <input
        type="number"
        min={p.min}
        step={0.5}
        className="w-20 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const v = Number(e.target.value)
          if (e.target.value.trim() && Number.isFinite(v) && v > 0) {
            applied.current = v
            p.onValue(v)
          }
        }}
        onBlur={() => setText(show(p.value))}
        aria-label={p.label}
      />
      <span className="text-ink-muted">px</span>
    </label>
  )
}
