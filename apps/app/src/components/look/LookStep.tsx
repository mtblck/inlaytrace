/**
 * The studio's Look step, at the top of its panel (ADR 0016): every look as a
 * small trace of this image, the best guess marked, then three Fine-tune
 * sliders (which Adjust then leaves out). Today's Prepare and Adjust rows
 * follow under All settings (TraceSection). It loads on demand, and mounts
 * only once the image has its first trace (the studio needs one), so the quick
 * traces never hold that one up (state/useLookPreviews). They are made from the
 * image as Clean up left it, once that is ready.
 */
import { useRef, useState, type Ref } from 'react'
import { isFaceted, isInk, ownPaletteOf, canGrayscale } from '../../engine/presets'
import { GUESSED, lookOf, LOOKS, MORE_LOOKS, presetNameOf, type Look } from '../../lib/guide'
import { guessWith } from '../../lib/sample'
import { useLookPreviews } from '../../state/useLookPreviews'
import { Slider } from '../controls/fields'
import { smoothingLabel } from '../Controls'
import { TrianglesSlider } from '../controls/TrianglesSlider'
import { useSvgUrl } from '../../state/useSvgUrl'
import type { Workspace } from '../../state/useWorkspace'

export function LookStep(w: Workspace) {
  const { source, base, settings, changeSettings, pickLook, guessed, suggest, sampleOpen, useCase } = w
  // The best guess: a sample's own look or a use-case page's, else the one the image opened in.
  const pick = guessWith(sampleOpen?.look ?? guessed, useCase?.look)
  const { previews } = useLookPreviews(base ?? source!, pick, !!base)
  const firstMore = useRef<HTMLButtonElement>(null)
  const chosen = lookOf(settings.preset)
  const [more, setMore] = useState(MORE_LOOKS.some((l) => l.id === chosen.id))
  const shown = more || MORE_LOOKS.some((l) => l.id === chosen.id) ? [...LOOKS, ...MORE_LOOKS] : LOOKS
  const set = <K extends keyof typeof settings>(k: K, v: (typeof settings)[K]) => changeSettings({ ...settings, [k]: v })
  const p = settings.preset
  const greys = settings.grayscale && canGrayscale(p)
  return (
    <>
      <section className="border-b border-rule px-5 py-4" data-section="look" aria-labelledby="look-title">
        <h3 id="look-title" className="mb-3 text-[13px] font-semibold text-ink">
          Look
        </h3>
        <div role="radiogroup" aria-label="Look" aria-describedby="look-hint" className="grid grid-cols-3 gap-2" data-looks="">
          {shown.map((l) => (
            <LookTile
              key={l.id}
              ref={l.id === MORE_LOOKS[0].id ? firstMore : undefined}
              look={l}
              // Each shows its quick copy, the look in use too: the canvas beside it has the full trace.
              svg={previews?.svgs[l.id]}
              on={l.id === chosen.id}
              best={previews?.guess === l.id}
              onPick={() => l.id !== chosen.id && pickLook(l.id)}
            />
          ))}
        </div>
        <p id="look-hint" className="field-hint mt-2" data-look-hint="">
          <span className="font-medium text-ink">{chosen.title}.</span> {chosen.hint}
        </p>
        {guessed && guessed === settings.preset && GUESSED[guessed] && (
          <p className="field-hint mt-1" data-guessed={guessed}>
            Picked for you: {GUESSED[guessed]}.
          </p>
        )}
        {suggest && (
          <div className="mt-3 flex items-center gap-3 rounded-md bg-paper-sunk px-3 py-2.5" {...(suggest === 'photo' ? { 'data-photo-hint': '' } : { 'data-drawing-hint': '' })}>
            <p className="flex-1 text-[13px]">{suggest === 'photo' ? 'This looks like a photo. Poster usually suits photos better.' : 'This drawing has many colors. Illustration usually suits it better.'}</p>
            <button className="btn shrink-0" onClick={() => pickLook(suggest)}>
              {suggest === 'photo' ? 'Use Poster' : 'Use Illustration'}
            </button>
          </div>
        )}
        {!more && !MORE_LOOKS.some((l) => l.id === chosen.id) && (
          <button
            className="mt-1.5 text-[12.5px] font-medium text-accent hover:underline"
            onClick={() => {
              setMore(true)
              // The button goes, so focus moves to the first of the looks it adds.
              requestAnimationFrame(() => firstMore.current?.focus())
            }}
            data-more-looks=""
          >
            More looks: {MORE_LOOKS.map(presetNameOf).join(', ')}
          </button>
        )}
      </section>
      {w.imageSet.active && (
        <section className="border-b border-rule px-5 py-4" data-section="set-look">
          <button className="btn w-full justify-center" onClick={w.imageSet.lookForAll} data-look-for-all="">
            Use this look for all {w.imageSet.items.length}
          </button>
          <p className="field-hint mt-2">Each image in the set has its own look, and changes here are for this one. This copies {presetNameOf(chosen)} and these settings to the others; upscaling and removing the background run as each one opens.</p>
        </section>
      )}
      {/* The three settings most images need, here in place of Adjust's own. */}
      <section className="space-y-4 border-b border-rule px-5 py-4" data-section="fine-tune" aria-labelledby="fine-tune-title">
        <h3 id="fine-tune-title" className="text-[13px] font-semibold text-ink">
          Fine-tune
        </h3>
        {!isInk(p) && !ownPaletteOf(settings) && (
          <Slider label={greys ? 'Grays' : 'Colors'} value={settings.colors} min={2} max={64} step={1} onChange={(v) => set('colors', v)} format={(v) => `${v}`} hint={greys ? 'How many shades of gray, white and black included.' : 'Fewer means a smaller file. If two colors merge into one, raise this.'} />
        )}
        {isFaceted(p) && <TrianglesSlider value={settings.triangles} onChange={(v) => set('triangles', v)} />}
        {!isFaceted(p) && <Slider label="Ignore specks" value={settings.speckle} min={0} max={32} step={1} onChange={(v) => set('speckle', v)} format={(v) => (v === 0 ? 'Off' : `${v} px`)} hint="Drops shapes smaller than this. Raise it for noisy scans." />}
        {p !== 'pixel' && !isFaceted(p) && <Slider label="Smoothing" value={settings.smoothing} min={0} max={3} step={0.25} onChange={(v) => set('smoothing', v)} format={smoothingLabel} hint="How far the outline may stray from the pixels. Higher means fewer nodes and a smaller file." />}
      </section>
      <h3 className="px-5 pt-4 pb-1 text-[12px] font-semibold tracking-wide text-ink-muted uppercase" data-all-settings="">
        All settings
      </h3>
    </>
  )
}

/** One look: a small trace of the image in it, and its preset's name. */
function LookTile({ look, svg, on, best, onPick, ref }: { look: Look; svg: string | null | undefined; on: boolean; best: boolean; onPick: () => void; ref?: Ref<HTMLButtonElement> }) {
  const url = useSvgUrl(svg ?? '')
  const name = presetNameOf(look)
  // The label replaces the tile's text, so it says what the picture can't: the guess, and a preview still coming.
  const label = [name, best && 'best guess', svg === undefined && 'preview tracing', svg === null && 'no preview'].filter(Boolean).join(', ')
  return (
    <button
      ref={ref}
      role="radio"
      aria-checked={on}
      aria-label={label}
      onClick={onPick}
      className={`flex min-w-0 flex-col overflow-hidden rounded-lg border bg-paper text-left ${on ? 'border-ink shadow-[0_0_0_1px_var(--c-ink)]' : 'border-rule hover:border-ink-muted'}`}
      data-look={look.id}
      data-look-ready={svg ? '' : undefined}
    >
      <span className="checker relative grid aspect-square place-items-center border-b border-rule p-1.5">
        {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-ink-muted">{svg === null ? 'No preview' : 'Tracing…'}</span>}
        {best && <span className="absolute top-1 left-1 rounded-full bg-mark px-1.5 py-px text-[10.5px] font-semibold text-mark-ink">Best guess</span>}
      </span>
      <span className={`truncate px-2 py-1.5 text-[12.5px] ${on ? 'font-semibold text-ink' : 'font-medium text-ink-muted'}`}>{name}</span>
    </button>
  )
}
