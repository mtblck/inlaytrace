import type { PrepStage } from '../../engine/prep'
import { smoothingOn, type Settings } from '../../engine/presets'
import { FINE_BY_DEFAULT } from '../../lib/guide'
import { Section } from './fields'

/** The AI steps: whether the image is small enough to upscale, and what's running. */
export type PrepInfo = { smallImage: boolean; finer: boolean; textPreset: boolean; smoothable: boolean; blurry: boolean; smoothed: boolean; text: { family: string; weight: number; size: number }[] | null; status: { stage: PrepStage; done: number; total: number; behind?: boolean } | null; error: string | null; retry?: () => void; sharper?: (() => void) | null; symmetry?: { auto: boolean; onAuto: (on: boolean) => void } }

/** Prepare, folded: the steps that are on, or Off. */
export function prepareSummary(s: Settings): string {
  const on = [
    s.removeBackground && 'Background removed',
    s.aiUpscale && 'Upscale 4×',
    s.fineDetail && '2× detail',
    s.deblur && 'Remove blur',
    s.smoothShading && 'Smooth shading',
    s.keepOutlines && 'Keep outlines',
    s.recogniseText && 'Text',
  ].filter(Boolean) as string[]
  if (!on.length) return 'Off'
  return [on[0], ...on.slice(1).map((t) => t.toLowerCase())].join(', ')
}

export const STAGE: Record<PrepStage, string> = { runtime: 'Loading the AI runtime', background: 'Removing the background', upscale: 'Upscaling', textData: 'Loading text recognition', text: 'Reading text' }

const WEIGHT: Record<number, string> = { 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' }

/** "Nunito Bold 25 px, Montserrat Medium 13 px": each font once, at the size of its first line. */
export function fontsUsed(text: { family: string; weight: number; size: number }[]) {
  const seen = new Map<string, number>()
  for (const t of text) {
    const name = `${t.family} ${WEIGHT[t.weight] ?? t.weight}`
    if (!seen.has(name)) seen.set(name, t.size)
  }
  return [...seen].map(([name, size]) => `${name} ${Math.round(size)} px`).join(', ')
}

/**
 * Optional steps before tracing: the AI ones, and tracing a larger image at
 * 2× for fine detail. All run in this browser; the models are fetched from
 * this site the first time, which the hints say plainly.
 */
export function Prepare({ settings, set, onChange, prep }: { settings: Settings; set: <K extends keyof Settings>(key: K, value: Settings[K]) => void; onChange: (s: Settings) => void; prep: PrepInfo }) {
  const s = prep.status
  const busy = s && (s.total ? `${STAGE[s.stage]}… ${s.stage === 'upscale' && s.done < s.total && s.total < 1000 ? `${Math.round((s.done / s.total) * 100)}%` : `${(s.done / 1048576).toFixed(1)} of ${(s.total / 1048576).toFixed(1)} MB`}` : `${STAGE[s.stage]}…`)
  return (
    <Section title="Prepare" row="prepare" summary={prepareSummary(settings)}>
      <div className="space-y-3">
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.removeBackground} onChange={(e) => set('removeBackground', e.target.checked)} />
          <span>
            Remove the background
            <span className="field-hint block">An AI model (U²-Net, 4.4 MB) finds the subject. A flat background is cut along its own color; a photo’s along the model’s outline.</span>
          </span>
        </label>
        {settings.removeBackground && (
          <label className="flex items-start gap-2 pl-6 text-[13px]">
            <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.ignoreHoles} onChange={(e) => set('ignoreHoles', e.target.checked)} />
            <span>
              Ignore holes
              <span className="field-hint block">Keeps the subject solid: gaps inside its outline stay filled.</span>
            </span>
          </label>
        )}
        <label className={`flex items-start gap-2 text-[13px] ${prep.smallImage ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.aiUpscale} disabled={!prep.smallImage} onChange={(e) => set('aiUpscale', e.target.checked)} />
          <span>
            Upscale 4× with AI
            <span className="field-hint block">
              {prep.smallImage ? 'For small, blurry logos: Real-ESRGAN (4.9 MB) sharpens edges before tracing. Takes a few seconds.' : 'For images under 512 px; this one is big enough already.'}
            </span>
          </span>
        </label>
        <label className={`flex items-start gap-2 text-[13px] ${prep.finer ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.fineDetail} disabled={!prep.finer} onChange={(e) => onChange({ ...settings, fineDetail: e.target.checked, autoFine: false })} />
          <span>
            Trace at 2× for fine detail
            <span className="field-hint block">
              {prep.finer
                ? FINE_BY_DEFAULT.has(settings.preset)
                  ? 'Keeps thin lines and small marks that would trace as specks. Slower, and the file is bigger.'
                  : 'Keeps thin lines and small features, like faces on a poster. About 3× slower and a file 2–3× bigger, for little change at normal size.'
                : prep.smallImage ? 'Small images are already traced enlarged.' : 'This image is already traced at the largest size.'}
            </span>
          </span>
        </label>
        <label className={`flex items-start gap-2 text-[13px] ${prep.smoothable ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.deblur} disabled={!prep.smoothable} onChange={(e) => set('deblur', e.target.checked)} />
          <span>
            Remove blur
            {prep.smoothable && prep.blurry && !settings.deblur && <span className="field-hint"> (this image looks soft)</span>}
            <span className="field-hint block">
              {prep.smoothable ? 'For soft photos, screenshots and enlarged copies of logos: works out the flat shapes behind the blur, so it doesn’t trace as a halo around every shape. Takes a few seconds; does nothing to sharp images.' : 'For Logo, Illustration and Outline art.'}
            </span>
          </span>
        </label>
        <label className={`flex items-start gap-2 text-[13px] ${prep.smoothable ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={smoothingOn(settings, prep.smoothed)} disabled={!prep.smoothable} onChange={(e) => onChange({ ...settings, smoothShading: e.target.checked, autoSmooth: false })} />
          <span>
            Smooth noise and shading
            {prep.smoothable && !settings.smoothShading && smoothingOn(settings, prep.smoothed) && <span className="field-hint"> (on by itself: this image looks noisy)</span>}
            <span className="field-hint block">
              {prep.smoothable ? 'For JPEGs, AI-made images, paintings and film posters: evens out compression noise, grain and brushwork so flat areas trace as whole shapes with fewer points. Edges and lines stay sharp. Turns on by itself for a noisy image; turn it on yourself for stronger smoothing.' : 'For Logo, Illustration and Outline art.'}
            </span>
          </span>
        </label>
        <label className={`flex items-start gap-2 text-[13px] ${prep.smoothable ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.keepOutlines} disabled={!prep.smoothable} onChange={(e) => set('keepOutlines', e.target.checked)} />
          <span>
            Keep painted outlines
            <span className="field-hint block">
              {prep.smoothable ? 'Darkens faint drawn lines, like a mouth or the edge of dark clothes on a dark background, so they stay in the trace. Adds paths on textured backgrounds.' : 'For Logo, Illustration and Outline art.'}
            </span>
          </span>
        </label>
        <label className={`flex items-start gap-2 text-[13px] ${prep.textPreset ? '' : 'opacity-60'}`}>
          <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.recogniseText} disabled={!prep.textPreset} onChange={(e) => set('recogniseText', e.target.checked)} />
          <span>
            Recognize text <span className="field-hint">(experimental)</span>
            <span className="field-hint block">
              {prep.textPreset
                ? 'Reads the text (Tesseract, 4 MB) and redraws it in the closest of 108 Google Fonts (7 MB), as outlined shapes. Best on clear text over a flat color, 18 px and up.'
                : 'Text comes out as type in the color presets (Logo, Illustration, Outline art, Poster); this one traces it.'}
            </span>
          </span>
        </label>
        {settings.recogniseText && prep.textPreset && prep.text && !busy && (
          <p className="text-[12.5px]" data-text-found="">
            {prep.text.length ? `Set as type: ${fontsUsed(prep.text)}.` : 'No text matched a font well enough, so it’s traced.'}
          </p>
        )}
        {prep.symmetry && (
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={prep.symmetry.auto} onChange={(e) => prep.symmetry!.onAuto(e.target.checked)} />
            <span>
              Make symmetrical images exact
              <span className="field-hint block">When 98% or more of the image mirrors or repeats around a center, the trace is made exactly symmetrical, and the canvas says so. Between 95% and 98%, or with a Detail area painted, it asks. Not for stroked lines, text set as type or shapes you've edited.</span>
            </span>
          </label>
        )}
        <p className="field-hint">All of these run in your browser; your image isn't uploaded. The models download from this site the first time.</p>
        {busy && (
          <p className="text-[12.5px]" role="status" data-prep-status="">
            {busy}
          </p>
        )}
        {prep.sharper && (
          <p className="text-[12.5px]" data-sharper="">
            The upscaled image is ready. You’ve edited this trace, so it stays until you choose.{' '}
            <button type="button" className="underline hover:text-ink" onClick={prep.sharper}>
              Trace the upscaled image
            </button>
          </p>
        )}
        {prep.error && (
          <p role="alert" className="text-[12.5px] text-accent">
            {prep.error}{' '}
            {prep.retry && (
              <button type="button" className="underline hover:text-ink" onClick={prep.retry}>
                Try again
              </button>
            )}
          </p>
        )}
      </div>
    </Section>
  )
}
