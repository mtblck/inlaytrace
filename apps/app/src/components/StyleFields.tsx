/**
 * Fill and stroke (#209): the selection's own fill, outline and opacity. A fill
 * of its own takes a shape out of its ink, into one of that colour.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Command } from '../lib/commands'
import type { ShownPath } from '../lib/doc'
import { rescueFocus } from '../lib/focus'
import { combo, MOD } from '../lib/keys'
import { joinOffer } from '../lib/pathEnds'
import { previewOn } from './CommandFields'
import { Section, Slider } from './controls/fields'
import type { StylePatch } from './Shapes'

/** The selection's fill, outline and opacity. Shared values show; mixed ones say so. */
export function StyleFields(p: { paths: ShownPath[]; defaultStroke: number; onStyle: (patch: StylePatch, key: string) => void; onCommand: (c: Command) => Promise<string | null>; onPreview?: (c: Command | null) => void }) {
  const seq = useRef(0)
  const key = (k: string) => `style-${k}-${seq.current}`
  const done = () => seq.current++
  const same = <T,>(f: (s: ShownPath) => T) => {
    const v = f(p.paths[0])
    return p.paths.every((s) => f(s) === v) ? v : undefined
  }
  const fill = same((s) => s.fill)
  const stroke = same((s) => s.stroke ?? 0)
  const opacity = same((s) => s.opacity ?? 1)
  const n = p.paths.length
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const outlineOnly = useRef<HTMLInputElement | null>(null)
  const run = async (c: Command) => {
    if (busy) return
    p.onPreview?.(null)
    setBusy(true)
    setError(await p.onCommand(c))
    setBusy(false)
    // Several lines made one are a new selection, whose fields replace these: the keyboard goes on in them.
    requestAnimationFrame(() => rescueFocus(document.querySelector<HTMLElement>('[data-outline-only]')))
  }
  // Done, there is no line left and the button goes: keep the keyboard's place in the panel.
  const hasLine = p.paths.some((s) => s.stroke)
  const open = useMemo(() => joinOffer(p.paths), [p.paths])
  const hadOpen = useRef(open)
  useEffect(() => {
    if (hadOpen.current && !open) rescueFocus(outlineOnly.current)
    hadOpen.current = open
  }, [open])
  const hadLine = useRef(hasLine)
  useEffect(() => {
    if (hadLine.current && !hasLine) rescueFocus(outlineOnly.current)
    hadLine.current = hasLine
  }, [hasLine])
  return (
    <Section title="Fill and stroke" sub="tool">
      <div className="space-y-3" data-style-fields="" onPointerUp={done} onKeyUp={done} onBlur={done}>
        <div className="flex items-center gap-2">
          <input type="color" className="size-8 shrink-0 cursor-pointer rounded border border-rule" value={fill ?? '#000000'} onChange={(e) => p.onStyle({ fill: e.target.value }, key('fill'))} aria-label="Fill color" />
          <span className="num grow text-[13px]" data-style-fill="">
            {fill ?? 'Mixed'}
          </span>
        </div>
        <p className="field-hint">A color of its own takes {n === 1 ? 'the shape' : 'the shapes'} out of {n === 1 ? 'its' : 'their'} color in the list below, so recoloring that won’t change {n === 1 ? 'it' : 'them'}.</p>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={stroke !== undefined && stroke > 0}
            data-outline-only=""
            ref={(el) => {
              outlineOnly.current = el
              if (el) el.indeterminate = stroke === undefined
            }}
            onChange={(e) => {
              p.onStyle({ stroke: e.target.checked ? p.defaultStroke : null }, key('stroke-on'))
              done()
            }}
          />
          Outline only (a stroke, not filled)
        </label>
        {!!stroke && <StrokeWidth width={stroke} onWidth={(v) => p.onStyle({ stroke: v }, key('stroke'))} />}
        {hasLine && (
          <button className="btn w-full" aria-disabled={busy || undefined} onClick={() => void run({ kind: 'outline' })} title="Turn the line into a filled shape as wide as its stroke, which a cutting machine cuts around instead of along" data-outline-stroke="" {...previewOn(p.onPreview, { kind: 'outline' })}>
            Outline stroke
          </button>
        )}
        {open && (
          <button className="btn w-full" aria-disabled={busy || undefined} onClick={() => void run({ kind: 'join' })} title={`${open === 'join' ? 'Make one line of them, joined where their ends are nearest' : 'Join the line’s two ends'} (${combo(MOD, 'J')})`} data-join-lines="" {...previewOn(p.onPreview, { kind: 'join' })}>
            {open === 'join' ? 'Join ends' : 'Close line'}
          </button>
        )}
        {error && (
          <p role="alert" className="text-[12.5px] text-accent">
            {error}
          </p>
        )}
        <Slider
          label="Opacity"
          value={Math.round((opacity ?? 1) * 100)}
          min={0}
          max={100}
          step={1}
          hint={opacity === undefined ? 'Mixed: a change sets them all.' : 'See-through shapes show what’s behind them, in the SVG and PNG too (PDF, EPS and DXF draw them solid).'}
          format={(v) => (opacity === undefined ? 'Mixed' : `${v}%`)}
          onChange={(v) => p.onStyle({ opacity: v / 100 }, key('opacity'))}
        />
      </div>
    </Section>
  )
}

/** The width as typed: a half-typed "0." stays on screen, and only a width above 0 is applied. */
function StrokeWidth(p: { width: number; onWidth: (v: number) => void }) {
  const shown = String(Math.round(p.width * 100) / 100)
  const [text, setText] = useState(shown)
  const applied = useRef(p.width)
  // The width changed elsewhere (undo): show it.
  if (applied.current !== p.width) {
    applied.current = p.width
    if (Number(text) !== p.width) setText(shown)
  }
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <span className="field-label">Stroke width</span>
      <input
        type="number"
        min={0.1}
        step={0.5}
        className="w-20 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const v = Number(e.target.value)
          if (e.target.value.trim() && Number.isFinite(v) && v > 0) {
            applied.current = v
            p.onWidth(v)
          }
        }}
        onBlur={() => setText(String(Math.round(p.width * 100) / 100))}
        aria-label="Stroke width"
      />
      <span className="text-ink-muted">px</span>
    </label>
  )
}
