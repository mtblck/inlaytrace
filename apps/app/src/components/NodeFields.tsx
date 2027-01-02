/** What Direct select does to the nodes picked: smooth, sharpen or round them, and on a line, cut it there or join its ends. */
import { useEffect, useState } from 'react'
import type { Command } from '../lib/commands'
import { combo, MOD } from '../lib/keys'
import type { NodeRef } from '../lib/pathdata'
import { previewOn } from './CommandFields'

/** Smooth, Sharpen and Round for the selected nodes. */
export function NodeActions({ count, onOp }: { count: number; onOp: (op: 'smooth' | 'sharpen' | 'round', radius?: number) => void }) {
  const [draft, setDraft] = useState('4')
  const radius = Number(draft) > 0 ? Number(draft) : 0
  const what = count === 1 ? 'the node' : `the ${count} nodes`
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5">
        <button className="btn" onClick={() => onOp('smooth')} title={`Give ${what} two handles in line, so the curve passes through smoothly`}>
          Smooth
        </button>
        <button className="btn" onClick={() => onOp('sharpen')} title={`Drop the handles of ${what}, making a sharp point`}>
          Sharpen
        </button>
      </div>
      <div className="flex items-center gap-1.5">
        <button className="btn flex-1" onClick={() => onOp('round', radius)} disabled={!radius} title={`Replace ${what} with a rounded corner (smooth nodes and open ends are left alone)`}>
          Round corner
        </button>
        <label className="flex items-center gap-1 text-[12.5px] text-ink-muted">
          <input
            type="number"
            min={0.5}
            step={0.5}
            aria-label="Corner radius"
            className="w-16 rounded-md border border-rule bg-paper px-1.5 py-1 font-mono text-[12.5px]"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          px
        </label>
      </div>
    </div>
  )
}

/** Cut a line at the nodes picked, and join the two ends picked, or close it. Shown for a line only. */
export function LineFields(p: { nodes: NodeRef[]; onCommand: (c: Command) => Promise<string | null>; onPreview?: (c: Command | null) => void }) {
  const [error, setError] = useState<string | null>(null)
  // What the last press couldn't do is about the nodes picked then.
  const picked = p.nodes.map((r) => `${r.sub}.${r.index}`).join(' ')
  useEffect(() => setError(null), [picked])
  const run = async (c: Command) => setError(await p.onCommand(c))
  const join: Command = { kind: 'join', nodes: p.nodes }
  return (
    <div className="space-y-1.5" data-line-fields="">
      <div className="grid grid-cols-2 gap-1.5">
        <button className="btn" onClick={() => void run({ kind: 'cut', nodes: p.nodes })} title="Cut the line at the nodes picked, so each piece is a line of its own" data-cut-line="">
          Cut line
        </button>
        <button className="btn" onClick={() => void run(join)} title={`Join the two ends picked, or close the line that one is on (${combo(MOD, 'J')})`} data-join-ends="" {...previewOn(p.onPreview, join)}>
          Join ends
        </button>
      </div>
      <p className="field-hint">Cut opens the line at the nodes picked. Join links two ends you pick, or closes the line.</p>
      {error && (
        <p role="alert" className="text-[12.5px] text-accent">
          {error}
        </p>
      )}
    </div>
  )
}
