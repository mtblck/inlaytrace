import { useId } from 'react'
import { PRESETS, isFaceted, canGrayscale, canOwnColors, closesGaps, ownPaletteOf, gradientsOn, hasExactShapes, hasGradients, isInk, presetById, shadesItself, toleranceFor, type PresetId, type Settings } from '../engine/presets'
import { GUESSED } from '../lib/guide'
import { Section, Slider } from './controls/fields'
import { OwnColors } from './controls/OwnColors'
import { Prepare, type PrepInfo } from './controls/Prepare'
import { TargetSize, type SizeProps } from './controls/TargetSize'

/** A small line drawing per preset, for the desktop grid. */
const PRESET_ICONS: Record<PresetId, string> = {
  logo: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z',
  illustration: 'M4 18c3-8 6-11 8-11s3 3 4 6 2 4 4 4M4 18h16',
  outline: 'M5 19V9l7-5 7 5v10zM5 13h14',
  lineart: 'M4 16c3-6 5-9 7-9s2 6 4 6 3-3 5-5',
  centerline: 'M5 19L19 5M5 12h4M15 12h4',
  photo: 'M4 5h16v14H4zM4 11h16M4 15h16',
  pixel: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
  lowpoly: 'M4 19L12 4l8 15zM12 4l-2 15M4 19l6-6 10 6',
}

/** Line art's threshold modes: the image's own split, a fixed level, or adaptive per neighbourhood (null). */
const THRESHOLDS = [
  ['Auto', 'auto'],
  ['Manual', 'manual'],
  ['Uneven light', null],
] as const

type Props = SizeProps & {
  settings: Settings
  onChange: (next: Settings) => void
  onPreset: (id: PresetId) => void
  /** No preset has been chosen for the image yet, and it looks like a photo (`photo`) or a drawing in many colors (`illustration`). */
  suggest?: 'photo' | 'illustration' | null
  /** The look in use, where the app guessed it from the image rather than you picking it. */
  guessed?: PresetId | null
  /** Logo and Poster: the last trace found soft shading, so it drew gradients without being asked. */
  shaded?: boolean
  /** Centerline: the stroke width the last trace measured from the ink, for the Auto label. */
  measuredStroke?: number | null
  /** The AI steps: whether the image is small enough to upscale, and what's running. */
  prep?: PrepInfo
  /** The eyedropper is armed to add one of your own colours, and the button that arms it. */
  pickingOwn?: boolean
  onPickOwn?: () => void
  /** The type grid ("What is it?") and Adjust's Colors, Ignore specks and Smoothing: the studio's Look step has the looks and these three (Fine-tune) instead. */
  types?: boolean
}

export function Controls({ settings, onChange, onPreset, suggest, guessed, shaded = false, measuredStroke, prep, pickingOwn, onPickOwn, types = true, ...size }: Props) {
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value })
  const p = settings.preset
  const greys = settings.grayscale && canGrayscale(p) && !ownPaletteOf(settings)
  const defaults = presetById(p).defaults
  const changed = (Object.keys(defaults) as (keyof typeof defaults)[]).some((k) => defaults[k] !== settings[k])
  const hintId = useId()
  const thresholdHintId = useId()

  return (
    <>
      {types && (
        <Section
          title="What is it?"
          row="type"
          summary={presetById(p).label}
        >
          {/* A two-column grid, so Adjust stays in view (#123), before a trace opens (then the Look step's tiles take its place).
              The chosen preset's description sits under it. */}
          <div role="radiogroup" aria-label="Image type" className="grid grid-cols-2 gap-2">
            {PRESETS.map((preset) => {
              const active = preset.id === p
              return (
                <button
                  key={preset.id}
                  role="radio"
                  aria-checked={active}
                  aria-describedby={active ? `${hintId}` : undefined}
                  onClick={() => onPreset(preset.id)}
                  className={`flex h-12 min-w-0 items-center gap-2 rounded-md px-3 text-left text-[14px] whitespace-nowrap transition-colors ${
                    active ? 'border-2 border-ink bg-paper-sunk font-semibold text-ink' : 'border border-rule bg-paper font-medium text-ink hover:border-ink-faint'
                  }`}
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className={`shrink-0 ${active ? 'text-ink' : 'text-ink-faint'}`}>
                    <path d={PRESET_ICONS[preset.id]} />
                  </svg>
                  {preset.label}
                </button>
              )
            })}
          </div>
          <p id={hintId} className="field-hint mt-2">
            {presetById(p).hint}.
          </p>
          {guessed && GUESSED[guessed] && (
            <p className="field-hint mt-1" data-guessed={guessed}>
              Picked for you: {GUESSED[guessed]}.
            </p>
          )}
          {suggest && (
            <div className="mt-3 flex items-center gap-3 rounded-md bg-paper-sunk px-3 py-2.5" {...(suggest === 'photo' ? { 'data-photo-hint': '' } : { 'data-drawing-hint': '' })}>
              <p className="flex-1 text-[13px]">{suggest === 'photo' ? 'This looks like a photo. Poster usually suits photos better.' : 'This drawing has many colors. Illustration usually suits it better.'}</p>
              <button className="btn shrink-0" onClick={() => onPreset(suggest)}>
                {suggest === 'photo' ? 'Use Poster' : 'Use Illustration'}
              </button>
            </div>
          )}
        </Section>
      )}

      {prep && <Prepare settings={settings} set={set} onChange={onChange} prep={prep} />}

      <Section
        title="Adjust"
        row="adjust"
        summary={adjustSummary(settings)}
        action={
          changed && (
            <button className="text-[12.5px] text-ink-muted underline-offset-2 hover:text-ink hover:underline" onClick={() => onPreset(p)}>
              Reset
            </button>
          )
        }
      >
        <div className="space-y-4">
          {canOwnColors(p) && <OwnColors settings={settings} onChange={onChange} picking={!!pickingOwn} onPick={onPickOwn} />}

          {types && !isInk(p) && !ownPaletteOf(settings) && (
            <Slider
              label={greys ? 'Grays' : 'Colors'}
              value={settings.colors}
              min={2}
              max={64}
              step={1}
              onChange={(v) => set('colors', v)}
              format={(v) => `${v}`}
              hint={greys ? 'How many shades of gray, white and black included.' : 'Fewer means a smaller file. If two colors merge into one, raise this.'}
            />
          )}

          {canGrayscale(p) && !ownPaletteOf(settings) && (
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.grayscale} onChange={(e) => set('grayscale', e.target.checked)} />
              <span>
                Grays only
                <span className="field-hint block">For laser engraving, one-color print or a black-and-white photo: each color becomes the gray of its lightness.</span>
              </span>
            </label>
          )}

          {isInk(p) && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <span className="field-label">Ink is</span>
                <div role="radiogroup" aria-label="Ink is" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule">
                  {([false, true] as const).map((light) => (
                    <button
                      key={String(light)}
                      role="radio"
                      aria-checked={settings.lightInk === light}
                      onClick={() => set('lightInk', light)}
                      className={`py-1.5 text-[13px] ${settings.lightInk === light ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                    >
                      {light ? 'Light on dark' : 'Dark on light'}
                    </button>
                  ))}
                </div>
                <p className="field-hint">Which part of the image to keep. The rest becomes transparent.</p>
              </div>
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.linesOnly} onChange={(e) => set('linesOnly', e.target.checked)} />
                <span>
                  Lines only
                  <span className="field-hint block">Keeps the drawn lines of a drawing in color and leaves out its dark areas, like shadows or a dark mug. Turn it off to keep solid blacks.</span>
                </span>
              </label>
              <div className="space-y-1.5">
                <span className="field-label">Ink threshold</span>
                <div role="radiogroup" aria-label="Ink threshold" className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-rule bg-rule">
                  {THRESHOLDS.map(([label, value]) => {
                    const on = value === 'manual' ? typeof settings.threshold === 'number' : settings.threshold === value
                    return (
                      <button
                        key={label}
                        role="radio"
                        aria-checked={on}
                        aria-describedby={on ? thresholdHintId : undefined}
                        onClick={() => !on && set('threshold', value === 'manual' ? 128 : value)}
                        className={`py-1.5 text-[13px] ${on ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
                <p id={thresholdHintId} className="field-hint">
                  {settings.linesOnly
                    ? 'With Lines only, how much darker than both its sides a line must be. Auto and Uneven light are the same here; Manual: lower asks for darker lines.'
                    : settings.threshold === 'auto'
                    ? 'Splits ink from paper by their own shades, so colored ink works too.'
                    : settings.threshold === null
                      ? 'Compares each spot with its surroundings, for photos of paper under uneven light.'
                      : `Ink is anything ${settings.lightInk ? 'lighter' : 'darker'} than the threshold.`}
                </p>
              </div>
              {typeof settings.threshold === 'number' && (
                <Slider label="Threshold" value={settings.threshold} min={1} max={254} step={1} onChange={(v) => set('threshold', v)} format={(v) => `${v}`} hint="Move it to catch fainter strokes or drop stray ones." />
              )}
            </div>
          )}

          {p === 'centerline' && (
            <Slider
              label="Stroke width"
              value={settings.strokeWidth}
              min={0}
              max={24}
              step={0.5}
              onChange={(v) => set('strokeWidth', v)}
              format={(v) => (v === 0 ? `Auto${measuredStroke ? ` (${measuredStroke} px)` : ''}` : `${v} px`)}
              hint="Auto matches the ink. Set it to your pen or bit: the strokes keep their path, only the width changes."
            />
          )}

          {closesGaps(p) && (
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.closeGaps} onChange={(e) => set('closeGaps', e.target.checked)} />
              <span>
                Close small gaps
                <span className="field-hint block">Joins a line across a break of a few pixels, so an outline stays whole and a fill stays inside it. Turn it off to keep every gap as drawn.</span>
              </span>
            </label>
          )}

          {types && isFaceted(p) && <TrianglesSlider value={settings.triangles} onChange={(v) => set('triangles', v)} />}

          {types && !isFaceted(p) && <Slider label="Ignore specks" value={settings.speckle} min={0} max={32} step={1} onChange={(v) => set('speckle', v)} format={(v) => (v === 0 ? 'Off' : `${v} px`)} hint="Drops shapes smaller than this. Raise it for noisy scans." />}

          {p !== 'pixel' && !isFaceted(p) && (
            <>
              {types && <Slider label="Smoothing" value={settings.smoothing} min={0} max={3} step={0.25} onChange={(v) => set('smoothing', v)} format={smoothingLabel} hint="How far the outline may stray from the pixels. Higher means fewer nodes and a smaller file." />}
              <Slider label="Corners" value={settings.corners} min={0} max={180} step={5} onChange={(v) => set('corners', v)} format={(v) => `${v}°`} hint="Bends sharper than this stay corners; gentler ones become curves." />
            </>
          )}

          {hasExactShapes(p) && (
            <div className="space-y-1.5">
              <span className="field-label">Exact shapes</span>
              <div role="radiogroup" aria-label="Exact shapes" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule">
                {([true, false] as const).map((v) => (
                  <button
                    key={String(v)}
                    role="radio"
                    aria-checked={settings.exact === v}
                    onClick={() => set('exact', v)}
                    className={`py-1.5 text-[13px] ${settings.exact === v ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                  >
                    {v ? 'On' : 'Off'}
                  </button>
                ))}
              </div>
              <p className="field-hint">
                {settings.exact
                  ? 'Circles, ellipses, rectangles and regular polygons are drawn as true shapes.'
                  : 'Every outline is fitted as traced, even where it is nearly a circle or a square.'}
              </p>
            </div>
          )}

          {/* Cut out (the default but in Poster) traces each edge once, shared by the shapes either side; in flat art a shape is also drawn whole under the shapes on it. Tiled (flat art) cuts every shape out, for cutting each piece on its own. Stacked draws shapes whole, one on another. */}
          {(p === 'photo' || p === 'logo' || p === 'illustration' || p === 'outline') && (
            <div className="space-y-1.5">
              <span className="field-label">Shapes</span>
              <div role="radiogroup" aria-label="Shapes" className={`grid ${p === 'photo' ? 'grid-cols-2' : 'grid-cols-3'} gap-px overflow-hidden rounded-md border border-rule bg-rule`}>
                {(p === 'photo' ? (['cutout', 'stacked'] as const) : (['cutout', 'tiled', 'stacked'] as const)).map((v) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={settings.shapes === v}
                    onClick={() => set('shapes', v)}
                    className={`py-1.5 text-[13px] ${settings.shapes === v ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                  >
                    {v === 'stacked' ? 'Stacked' : v === 'tiled' ? 'Tiled' : 'Cut out'}
                  </button>
                ))}
              </div>
              <p className="field-hint">
                {settings.shapes === 'stacked'
                  ? p === 'photo'
                    ? 'Shapes sit on top of each other, which hides the seams between a photo’s bands.'
                    : 'Shapes sit on top of each other, each drawn whole, even where another hides it.'
                  : p === 'photo' || settings.shapes === 'tiled'
                    ? 'Neighbors share one edge, traced once, and no shape overlaps another, like inlaid wood. Use when each piece is cut on its own: inlay, marquetry, knockout screen print.'
                    : 'Neighbors share one edge, traced once. A shape runs on whole under the shapes on it (the background under everything), so no seam shows through. Use for layered vinyl and print.'}
              </p>
            </div>
          )}

          {(hasGradients(p) || shadesItself(p)) && (
            <div className="space-y-1.5">
              <span className="field-label">Gradients</span>
              <div role="radiogroup" aria-label="Gradients" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule">
                {([true, false] as const).map((v) => (
                  <button
                    key={String(v)}
                    role="radio"
                    aria-checked={gradientsOn(settings, shaded) === v}
                    disabled={!!ownPaletteOf(settings)}
                    // In Logo and Poster, a choice made by hand holds: the tracer no longer decides by the image.
                    onClick={() => (shadesItself(p) ? onChange({ ...settings, gradients: v, autoGradients: false }) : set('gradients', v))}
                    className={`py-1.5 text-[13px] disabled:opacity-50 ${gradientsOn(settings, shaded) === v ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                  >
                    {v ? 'On' : 'Off'}
                  </button>
                ))}
              </div>
              <p className="field-hint">
                {ownPaletteOf(settings)
                  ? 'Off with your own colors: a gradient would bring back colors you don’t have.'
                  : gradientsOn(settings, shaded)
                    ? shadesItself(p) && !settings.gradients
                      ? 'On by itself: this image has soft shading, drawn as one shape with a gradient. Turn off for a cutter, which can only cut flat color.'
                      : 'Soft shading is one shape with a gradient. Turn off for a cutter, which can only cut flat color.'
                    : 'Soft shading is split into bands of flat color.'}
              </p>
            </div>
          )}
        </div>
      </Section>

      {size.onFindSize && <TargetSize {...size} onFindSize={size.onFindSize} />}
    </>
  )
}

/** Adjust, folded: the colors (or the ink) and the specks it drops. */
export function adjustSummary(s: Settings): string {
  const own = ownPaletteOf(s)
  const colors = isInk(s.preset) ? null : own ? `${own.length} own colors` : `${s.colors} ${s.grayscale && canGrayscale(s.preset) ? 'grays' : 'colors'}`
  if (isFaceted(s.preset)) return [colors, `about ${s.triangles.toLocaleString('en-US')} triangles`].join(' · ')
  return [colors, s.speckle ? `specks ${s.speckle} px` : 'no speck filter', s.preset !== 'pixel' && smoothingLabel(s.smoothing)].filter(Boolean).join(' · ')
}

/** Low-poly's one slider of its own, in Adjust and in the Look step's Fine-tune. */
export const TrianglesSlider = ({ value, onChange }: { value: number; onChange: (v: number) => void }) => (
  <Slider label="Triangles" value={value} min={200} max={10000} step={100} onChange={onChange} format={(v) => `about ${v.toLocaleString('en-US')}`} hint="More triangles follow the picture more closely; fewer look bolder and make a smaller file." />
)

/** Smoothing shows the fitting tolerance it sets: Inlay always fits within one (±0.25 px at the bottom of the scale). */
export const smoothingLabel = (v: number) => `±${toleranceFor(v).toFixed(2)} px`
