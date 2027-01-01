/** The selection's place and size, Rotate and Flip, in the Select panel. */
import { useState } from 'react'
import type { Command } from '../lib/commands'
import { previewOn } from './CommandFields'
import type { Box } from '../lib/transform'
import { combo, SHIFT } from '../lib/keys'

const round = (n: number) => Math.round(n * 100) / 100
const FLIPS: ['h' | 'v', string, string, string][] = [
  ['h', '↔', 'Flip horizontal', `Flip left to right, across the middle of the selection (${combo(SHIFT, 'H')})`],
  ['v', '↕', 'Flip vertical', `Flip top to bottom, across the middle of the selection (${combo(SHIFT, 'V')})`],
]

/** Rotate by a typed angle, or a quarter turn either way (Shift snaps the canvas handle to 15°); flip either way. */
export function RotateFields({ onRotate, onCommand, onPreview }: { onRotate: (deg: number) => void; onCommand: (c: Command) => Promise<string | null>; onPreview?: (c: Command | null) => void }) {
  const [angle, setAngle] = useState(15)
  const btn = 'btn h-8 px-1.5 text-[12.5px] whitespace-nowrap'
  return (
    <div className="space-y-1">
      <span className="field-label">Rotate and flip</span>
      <div className="grid grid-cols-[auto_auto_1fr_auto] items-center gap-1.5">
        <button className={btn} onClick={() => onRotate(-90)} aria-label="Rotate 90° counterclockwise" title="Rotate 90° counterclockwise">
          ↺ 90°
        </button>
        <button className={btn} onClick={() => onRotate(90)} aria-label="Rotate 90° clockwise" title="Rotate 90° clockwise">
          ↻ 90°
        </button>
        <label className="flex min-w-0 items-center gap-1 text-[12.5px] text-ink-muted">
          <input
            type="number"
            step="any"
            aria-label="Rotation angle"
            className="w-full min-w-0 rounded-md border border-rule bg-paper px-1.5 py-1 font-mono text-[12.5px]"
            value={angle}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (Number.isFinite(v)) setAngle(v)
            }}
            onKeyDown={(e) => e.key === 'Enter' && onRotate(angle)}
          />
          °
        </label>
        <button className={btn} onClick={() => onRotate(angle)} title="Rotate clockwise by this angle (negative turns counterclockwise). Or drag the round handle above the box; ⇧ snaps to 15°.">
          Apply
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {FLIPS.map(([axis, arrow, label, hint]) => (
          <button key={axis} className={btn} onClick={() => void onCommand({ kind: 'flip', axis })} title={hint} data-flip={axis} {...previewOn(onPreview, { kind: 'flip', axis })}>
            <span aria-hidden="true">{arrow}</span> {label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * X, Y, W and H of the selection's bounds, in pixels of the trace. Each field
 * keeps what you type while it has focus, so a half-typed number never
 * reshapes the drawing; it applies as you type valid numbers and undoes as one
 * step per field.
 */
export function BoxFields({ box, onBox, onDone }: { box: Box; onBox: (k: keyof Box, v: number, lock: boolean) => void; onDone: () => void }) {
  const [lock, setLock] = useState(false)
  const set = (k: keyof Box, v: number) => {
    if (!Number.isFinite(v)) return
    if ((k === 'w' || k === 'h') && v <= 0) return
    onBox(k, v, lock)
  }
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
        {(['x', 'y', 'w', 'h'] as const).map((k) => (
          <NumberField key={k} label={k.toUpperCase()} value={round(box[k])} onValue={(v) => set(k, v)} onDone={onDone} />
        ))}
      </div>
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={lock} onChange={(e) => setLock(e.target.checked)} />
        Keep proportions
      </label>
    </div>
  )
}

function NumberField({ label, value, onValue, onDone }: { label: string; value: number; onValue: (v: number) => void; onDone: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="flex items-center gap-2">
      <span className="field-label w-3 shrink-0">{label}</span>
      <input
        type="number"
        step="any"
        aria-label={{ X: 'X position', Y: 'Y position', W: 'Width', H: 'Height' }[label]}
        className="w-full min-w-0 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value.trim() !== '') onValue(Number(e.target.value))
        }}
        onBlur={() => {
          setDraft(null)
          onDone()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
    </label>
  )
}
