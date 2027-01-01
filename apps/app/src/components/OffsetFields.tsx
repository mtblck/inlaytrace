/** Offset path, in the Select panel: the selection moved out or in by a distance all around, as a shape of its own or in place. */
import { useState } from 'react'
import type { Command } from '../lib/commands'
import { previewOn } from './CommandFields'

// Kept while the panel is open, so the next selection offsets as the last one did.
let last = { by: '5', round: true, keep: true, together: true }

export function OffsetFields(p: { shapes: number; onCommand: (c: Command) => Promise<string | null>; onPreview?: (c: Command | null) => void }) {
  const [o, setO] = useState(last)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<typeof last>) => {
    last = { ...o, ...patch }
    setO(last)
    setError(null)
  }
  const command: Command = { kind: 'offset', by: Number(o.by), join: o.round ? 'round' : 'miter', keep: o.keep, together: o.together && p.shapes > 1 }
  const run = async () => {
    if (busy) return
    setBusy(true)
    // Drawn before the work starts: round a very detailed picture it takes a second or two.
    await new Promise((done) => setTimeout(done, 30))
    setError(await p.onCommand(command))
    setBusy(false)
  }
  const check = (key: 'round' | 'keep' | 'together', label: string) => (
    <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
      <input type="checkbox" className="accent-[var(--c-accent)]" checked={o[key]} onChange={(e) => set({ [key]: e.target.checked })} />
      {label}
    </label>
  )
  return (
    <div className="space-y-1.5" data-offset="">
      <span className="field-label">Offset path</span>
      <div className="flex items-center gap-1.5">
        <label className="flex items-center gap-1 text-[12.5px] text-ink-muted">
          <input
            type="number"
            step={1}
            aria-label="Offset distance"
            className="w-16 rounded-md border border-rule bg-paper px-1.5 py-1 font-mono text-[12.5px]"
            value={o.by}
            onChange={(e) => set({ by: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && void run()}
          />
          px
        </label>
        <button className="btn flex-1" aria-disabled={busy || undefined} onClick={() => void run()} title="Draw the outline this far out, or in with a minus" {...previewOn(p.onPreview, command)}>
          {busy ? 'Offsetting…' : 'Offset'}
        </button>
      </div>
      {check('round', 'Round corners')}
      {check('keep', 'Keep the original')}
      {p.shapes > 1 && check('together', 'One outline around them all')}
      <p className="field-hint">A border to cut around, or a layer a little bigger than the one on it. A minus goes in. A line becomes a shape, always rounded.</p>
      {error && (
        <p role="alert" className="text-[12.5px] text-accent">
          {error}
        </p>
      )}
    </div>
  )
}
