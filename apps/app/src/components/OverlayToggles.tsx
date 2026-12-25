import type { Overlays } from './Canvas'

function OverlayToggle(props: { label: string; on: boolean; color: string; onToggle: (on: boolean) => void; onColor: (c: string) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-[13px]">
      <label className="flex cursor-pointer items-center gap-1.5">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={props.on} onChange={(e) => props.onToggle(e.target.checked)} />
        {props.label}
      </label>
      {/* The colour swatch waits for a wider screen, so a phone's compare row stays one line. */}
      <label className="relative hidden h-4 w-4 overflow-hidden rounded-sm border border-rule sm:block" style={{ background: props.color }} title={`${props.label} color`}>
        <input
          type="color"
          value={props.color}
          onChange={(e) => props.onColor(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          aria-label={`${props.label} overlay color`}
        />
      </label>
    </span>
  )
}

/** Show paths and nodes over the canvas, each in its own color. */
export function OverlayToggles({ overlays, onChange }: { overlays: Overlays; onChange: (o: Overlays) => void }) {
  return (
    <div className="flex shrink-0 items-center gap-3" role="group" aria-label="Overlays">
      <OverlayToggle
        label="Paths"
        on={overlays.paths}
        color={overlays.pathColor}
        onToggle={(paths) => onChange({ ...overlays, paths })}
        onColor={(pathColor) => onChange({ ...overlays, pathColor })}
      />
      <OverlayToggle
        label="Nodes"
        on={overlays.nodes}
        color={overlays.nodeColor}
        onToggle={(nodes) => onChange({ ...overlays, nodes })}
        onColor={(nodeColor) => onChange({ ...overlays, nodeColor })}
      />
    </div>
  )
}
