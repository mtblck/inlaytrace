/**
 * The studio's Look step, at the top of its panel (ADR 0016): every look as a
 * small trace of this image, the best guess marked, then three Fine-tune
 * sliders. Today's Prepare and Adjust rows follow under All settings
 * (TraceSection). It loads on demand, and its quick traces wait for the
 * image's own first trace (state/useLookPreviews).
 */
import { useState } from 'react'
import { isInk, ownPaletteOf, presetById, canGrayscale, type PresetId } from '../../engine/presets'
import { lookOf, LOOKS, MORE_LOOKS, type Look } from '../../lib/guide'
import { useLookPreviews } from '../../state/useLookPreviews'
import { Slider } from '../controls/fields'
import { smoothingLabel } from '../Controls'
import { useSvgUrl } from '../guide/parts'
import type { Workspace } from '../../state/useWorkspace'

export function LookStep(w: Workspace) {
  const { source, settings, changeSettings, pickLook, guessed, trace, setGuideOpen } = w
  // Once the image's first trace is in, the quick ones start, and keep going if a re-trace follows.
  const [started, setStarted] = useState(false)
  if (!started && trace) setStarted(true)
  const { previews } = useLookPreviews(source!, guessed ? () => guessed : undefined, started)
  const chosen = lookOf(settings.preset)
  const [more, setMore] = useState(MORE_LOOKS.some((l) => l.id === chosen.id))
  const shown = more || MORE_LOOKS.some((l) => l.id === chosen.id) ? [...LOOKS, ...MORE_LOOKS] : LOOKS
  const set = <K extends keyof typeof settings>(k: K, v: (typeof settings)[K]) => changeSettings({ ...settings, [k]: v })
  const p = settings.preset
  const greys = settings.grayscale && canGrayscale(p)
  return (
    <>
      <section className="border-b border-rule px-5 py-4" data-section="look" aria-labelledby="look-title">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="look-title" className="text-[13px] font-semibold text-ink">
            Look
          </h2>
          <button className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => setGuideOpen(true)} data-guide-me="">
            Not sure? Guide me
          </button>
        </div>
        <div role="radiogroup" aria-label="Look" aria-describedby="look-hint" className="grid grid-cols-3 gap-2" data-looks="">
          {shown.map((l) => (
            <LookTile
              key={l.id}
              look={l}
              // Each shows its quick copy, the look in use too: the canvas beside it has the full trace.
              svg={previews?.svgs[l.id]}
              waiting={!started}
              on={l.id === chosen.id}
              best={previews?.guess === l.id}
              onPick={() => l.id !== chosen.id && pickLook(l.id)}
            />
          ))}
        </div>
        <p id="look-hint" className="field-hint mt-2" data-look-hint="">
          <span className="font-medium text-ink">{chosen.title}.</span> {chosen.hint}
        </p>
        {!more && !MORE_LOOKS.some((l) => l.id === chosen.id) && (
          <button className="mt-1.5 text-[12.5px] font-medium text-accent hover:underline" onClick={() => setMore(true)} data-more-looks="">
            More looks: {MORE_LOOKS.map((l) => presetById(l.id).label).join(', ')}
          </button>
        )}
      </section>
      {/* The three settings most images need, the same ones as in Adjust below. */}
      <section className="space-y-4 border-b border-rule px-5 py-4" data-section="fine-tune" aria-labelledby="fine-tune-title">
        <h2 id="fine-tune-title" className="text-[13px] font-semibold text-ink">
          Fine-tune
        </h2>
        {!isInk(p) && !ownPaletteOf(settings) && (
          <Slider label={greys ? 'Grays' : 'Colors'} value={settings.colors} min={2} max={64} step={1} onChange={(v) => set('colors', v)} format={(v) => `${v}`} hint="Two colors became one? Raise it. Stray shades? Lower it." />
        )}
        <Slider label="Ignore specks" value={settings.speckle} min={0} max={32} step={1} onChange={(v) => set('speckle', v)} format={(v) => (v === 0 ? 'Off' : `${v} px`)} hint="Drops shapes smaller than this." />
        {p !== 'pixel' && <Slider label="Smoothing" value={settings.smoothing} min={0} max={3} step={0.25} onChange={(v) => set('smoothing', v)} format={smoothingLabel} hint="Higher rounds off wobbles, with fewer nodes." />}
      </section>
      <h2 className="px-5 pt-4 pb-1 text-[12px] font-semibold tracking-wide text-ink-muted uppercase" data-all-settings="">
        All settings
      </h2>
    </>
  )
}

/** One look: a small trace of the image in it, and its preset's name. */
function LookTile({ look, svg, waiting, on, best, onPick }: { look: Look; svg: string | null | undefined; waiting: boolean; on: boolean; best: boolean; onPick: () => void }) {
  const url = useSvgUrl(svg ?? '')
  const name = presetById(look.id as PresetId).label
  return (
    <button
      role="radio"
      aria-checked={on}
      aria-label={best ? `${name}, best guess` : name}
      onClick={onPick}
      className={`flex min-w-0 flex-col overflow-hidden rounded-lg border bg-paper text-left ${on ? 'border-ink shadow-[0_0_0_1px_var(--c-ink)]' : 'border-rule hover:border-ink-muted'}`}
      data-look={look.id}
      data-look-ready={svg ? '' : undefined}
    >
      <span className="checker relative grid aspect-square place-items-center border-b border-rule p-1.5">
        {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-ink-muted">{svg === null ? 'No preview' : waiting ? '' : 'Tracing…'}</span>}
        {best && <span className="absolute top-1 left-1 rounded-full bg-mark px-1.5 py-px text-[10.5px] font-semibold text-mark-ink">Best guess</span>}
      </span>
      <span className={`truncate px-2 py-1.5 text-[12.5px] ${on ? 'font-semibold text-ink' : 'font-medium text-ink-muted'}`}>{name}</span>
    </button>
  )
}
