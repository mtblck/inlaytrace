import { MOD } from '../lib/keys'
import { bounds, effective, fromSlider, snap, step, toSlider, type Zoom } from '../lib/zoom'

/**
 * − slider + and a readout, then Fit and 100%. The slider is logarithmic, so
 * each stretch of travel is the same ratio of zoom. Fit follows the window;
 * 100% is one original pixel per screen pixel.
 */
export function ZoomControl({ zoom, fit, onZoom }: { zoom: Zoom; fit: number; onZoom: (z: Zoom) => void }) {
  const scale = effective(zoom, fit)
  const { min, max } = bounds(fit)
  const pct = `${Math.round(scale * 100)}%`
  const btn = 'num rounded px-1.5 py-1 hover:text-ink disabled:opacity-40'
  return (
    <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Zoom">
      <button className={`${btn} w-6`} onClick={() => onZoom(step(zoom, fit, -1))} disabled={scale <= min * 1.001} aria-label="Zoom out" title={`Zoom out (${MOD} −)`}>
        −
      </button>
      <input
        type="range"
        className="w-24 accent-[var(--c-accent)] sm:w-28 lg:max-xl:hidden"
        min={toSlider(min)}
        max={toSlider(max)}
        step="any"
        value={toSlider(scale)}
        onChange={(e) => onZoom(snap(fromSlider(Number(e.target.value)), fit))}
        aria-label="Zoom"
        aria-valuetext={pct}
      />
      <button className={`${btn} w-6`} onClick={() => onZoom(step(zoom, fit, 1))} disabled={scale >= max * 0.999} aria-label="Zoom in" title={`Zoom in (${MOD} =)`}>
        +
      </button>
      <span className="num w-12 text-right tabular-nums" aria-live="polite" data-zoom-readout="">
        {pct}
      </span>
      <button className={`${btn} ${zoom === null ? 'bg-paper-sunk text-ink' : ''}`} onClick={() => onZoom(null)} aria-pressed={zoom === null} title={`Fit to window (${MOD} 0)`}>
        Fit
      </button>
      <button className={`${btn} ${zoom === 1 ? 'bg-paper-sunk text-ink' : ''}`} onClick={() => onZoom(snap(1, fit))} aria-pressed={zoom === 1} title={`Actual size (${MOD} 1)`}>
        100%
      </button>
    </div>
  )
}
