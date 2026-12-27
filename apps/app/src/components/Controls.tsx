import { useId, useState, type ReactNode } from 'react'
import type { PrepStage } from '../engine/prep'
import { MAX_OWN_COLORS, PRESETS, canGrayscale, canOwnColors, closesGaps, ownPaletteOf, gradientsOn, hasExactShapes, hasGradients, isInk, presetById, shadesItself, smoothingOn, toleranceFor, type PresetId, type Settings } from '../engine/presets'
import { addColors, parseColorList } from '../lib/colors'
import { FINE_BY_DEFAULT, GUESSED } from '../lib/guide'
import { PipetteIcon } from './IconButton'
import { Row, useRowOpen } from './Rows'
import type { Candidate, SizeSearch } from '../engine/targetSize'
import { formatBytes } from '../lib/svg'

/** A target-size search: running (no result yet), done, or failed. */
export type SizeRun = { target: number; from: Settings; tried: number; best: Candidate | null; result: SizeSearch | null; error?: string }

/** A small line drawing per preset, for the desktop grid. */
const PRESET_ICONS: Record<PresetId, string> = {
  logo: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z',
  illustration: 'M4 18c3-8 6-11 8-11s3 3 4 6 2 4 4 4M4 18h16',
  outline: 'M5 19V9l7-5 7 5v10zM5 13h14',
  lineart: 'M4 16c3-6 5-9 7-9s2 6 4 6 3-3 5-5',
  centerline: 'M5 19L19 5M5 12h4M15 12h4',
  photo: 'M4 5h16v14H4zM4 11h16M4 15h16',
  pixel: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
}

/** Line art's threshold modes: the image's own split, a fixed level, or adaptive per neighbourhood (null). */
const THRESHOLDS = [
  ['Auto', 'auto'],
  ['Manual', 'manual'],
  ['Uneven light', null],
] as const

type Props = {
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
  prep?: { smallImage: boolean; finer: boolean; textPreset: boolean; smoothable: boolean; blurry: boolean; smoothed: boolean; text: { family: string; weight: number; size: number }[] | null; status: { stage: PrepStage; done: number; total: number } | null; error: string | null; retry?: () => void }
  /** The optimised SVG's size now, and the target-size search. */
  currentBytes?: number | null
  sizeRun?: SizeRun | null
  onFindSize?: (kb: number) => void
  onApplySize?: () => void
  onCancelSize?: () => void
  /** The eyedropper is armed to add one of your own colours, and the button that arms it. */
  pickingOwn?: boolean
  onPickOwn?: () => void
  /** Open the guided trace, which picks the type by its look. */
  onGuide?: () => void
}

export function Controls({ settings, onChange, onPreset, suggest, guessed, shaded = false, measuredStroke, prep, pickingOwn, onPickOwn, onGuide, ...size }: Props) {
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value })
  const p = settings.preset
  const greys = settings.grayscale && canGrayscale(p) && !ownPaletteOf(settings)
  const defaults = presetById(p).defaults
  const changed = (Object.keys(defaults) as (keyof typeof defaults)[]).some((k) => defaults[k] !== settings[k])
  const hintId = useId()
  const thresholdHintId = useId()

  return (
    <>
      <Section
        title="What is it?"
        phone="type"
        row="type"
        summary={presetById(p).label}
        action={
          onGuide && (
            <button className="text-[12.5px] font-medium text-accent hover:underline" onClick={onGuide} title="Pick by the look instead: see each one traced, tidy it up and download" data-guide-me="">
              Not sure? Guide me
            </button>
          )
        }
      >
        {/* A two-column grid: on a desktop so Adjust stays in view (#123), on a phone as the dock's Type view.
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

      {prep && <Prepare settings={settings} set={set} onChange={onChange} prep={prep} />}

      <Section
        title="Adjust"
        phone="tune"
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

          {!isInk(p) && !ownPaletteOf(settings) && (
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

          <Slider label="Ignore specks" value={settings.speckle} min={0} max={32} step={1} onChange={(v) => set('speckle', v)} format={(v) => (v === 0 ? 'Off' : `${v} px`)} hint="Drops shapes smaller than this. Raise it for noisy scans." />

          {p !== 'pixel' && (
            <>
              <Slider label="Smoothing" value={settings.smoothing} min={0} max={3} step={0.25} onChange={(v) => set('smoothing', v)} format={smoothingLabel} hint="How far the outline may stray from the pixels. Higher means fewer nodes and a smaller file." />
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

/**
 * Trace to your own colours (#191): every shape comes out in one of them, and
 * the shapes are found with them, which merging or replacing afterwards can't do.
 * Paste hex codes or pick them from the image.
 */
function OwnColors({ settings, onChange, picking, onPick }: { settings: Settings; onChange: (next: Settings) => void; picking: boolean; onPick?: () => void }) {
  const [text, setText] = useState('')
  const [bad, setBad] = useState<string[]>([])
  const list = settings.ownColors
  const setList = (ownColors: string[]) => onChange({ ...settings, ownColors })
  const add = () => {
    const r = parseColorList(text)
    setBad(r.bad)
    if (r.colors.length) setList(addColors(list, r.colors))
    setText(r.bad.join(' '))
  }
  const full = list.length >= MAX_OWN_COLORS
  return (
    <div className="space-y-2" data-own-colours={settings.useOwnColors ? list.length : 'off'}>
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={settings.useOwnColors} onChange={(e) => onChange({ ...settings, useOwnColors: e.target.checked })} />
        <span>
          Use my colors
          <span className="field-hint block">Trace with only the colors you have: vinyl, threads, inks or brand colors.</span>
        </span>
      </label>
      {settings.useOwnColors && (
        <div className="space-y-2 pl-6">
          {list.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="My colors">
              {list.map((c) => (
                <li key={c} className="flex items-center gap-1 rounded-full border border-rule py-0.5 pr-1 pl-0.5">
                  <span className="size-5 rounded-full border border-rule-soft" style={{ background: c }} aria-hidden="true" />
                  <span className="font-mono text-[11.5px]">{c}</span>
                  <button
                    type="button"
                    className="grid size-5 place-items-center rounded-full text-ink-faint hover:bg-paper-sunk hover:text-accent"
                    onClick={() => setList(list.filter((x) => x !== c))}
                    aria-label={`Remove ${c}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              add()
            }}
          >
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={full}
              placeholder="#1d3557, #e63946"
              aria-label="Add colors as hex codes"
              className="min-w-0 flex-1 rounded-md border border-rule bg-paper px-2 py-1.5 font-mono text-[13px]"
            />
            <button type="submit" className="btn h-[34px]" disabled={full || !text.trim()}>
              Add
            </button>
            {onPick && (
              <button
                type="button"
                onClick={onPick}
                disabled={full}
                aria-pressed={picking}
                aria-label="Eyedropper: add a color from the image"
                title={picking ? 'Click the image to pick a color (Esc to cancel)' : 'Add a color from the image'}
                className={`grid size-[34px] shrink-0 place-items-center rounded-md border border-rule ${picking ? 'bg-accent text-accent-ink' : 'text-ink-muted hover:bg-paper-sunk hover:text-ink'}`}
              >
                <PipetteIcon />
              </button>
            )}
          </form>
          {bad.length > 0 && (
            <p role="alert" className="text-[12.5px] text-accent">
              Not a hex color: {bad.join(', ')}
            </p>
          )}
          <p className="field-hint">
            {list.length === 0
              ? 'Paste hex codes, separated by commas, spaces or new lines, or pick them from the image. Until then the image picks its own.'
              : full
                ? `That's the most there can be (${MAX_OWN_COLORS}).`
                : `${list.length} ${list.length === 1 ? 'color' : 'colors'}. Each shape takes the nearest. Kept when you change the preset or open another image.`}
          </p>
        </div>
      )}
    </div>
  )
}

/** The settings a search chose, in words: only what differs from where it started. */
function changes(from: Settings, to: Settings) {
  const out: string[] = []
  if (to.colors !== from.colors) out.push(`${to.colors} colors`)
  if (to.speckle !== from.speckle) out.push(`specks ${to.speckle} px`)
  if (to.smoothing !== from.smoothing) out.push(`smoothing ${to.smoothing}`)
  return out.length ? out.join(', ') : 'the current settings'
}

/**
 * Target size: type a size, and the app searches the settings for the most
 * accurate trace under it, then says what it chose before anything changes.
 */
function TargetSize(p: Omit<Props, 'settings' | 'onChange' | 'onPreset' | 'measuredStroke'> & { onFindSize: (kb: number) => void }) {
  const [kb, setKb] = useState('10')
  const run = p.sizeRun
  const n = Number(kb)
  const valid = Number.isFinite(n) && n > 0
  const r = run?.result
  return (
    <Section title="Target size" phone="tune" sub="adjust">
      <div className="space-y-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) p.onFindSize(n)
          }}
        >
          <label className="flex-1">
            <span className="field-label">Fit the SVG under</span>
            <span className="mt-1 flex items-center gap-1.5">
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={kb}
                onChange={(e) => setKb(e.target.value)}
                className="w-full rounded-md border border-rule bg-paper px-2 py-1.5 font-mono text-[13px]"
                aria-label="Target size in KB"
              />
              <span className="text-[13px] text-ink-muted">KB</span>
            </span>
          </label>
          <button type="submit" className="btn h-[34px]" disabled={!valid || (!!run && !r && !run.error)}>
            Find settings
          </button>
        </form>
        {!run && <p className="field-hint">Tries smoother curves, fewer specks and fewer colors, and keeps the most accurate trace that fits.{p.currentBytes ? ` Now ${formatBytes(p.currentBytes)}.` : ''}</p>}
        {run && !r && !run.error && (
          <div className="flex items-center justify-between gap-3 text-[12.5px]" role="status">
            <span>
              Searching… {run.tried} {run.tried === 1 ? 'trace' : 'traces'}
              {run.best ? `, best so far ${formatBytes(run.best.bytes)}` : ''}
            </span>
            <button className="text-ink-muted underline hover:text-ink" onClick={p.onCancelSize}>
              Stop
            </button>
          </div>
        )}
        {run?.error && (
          <p role="alert" className="text-[12.5px] text-accent">
            {run.error}
          </p>
        )}
        {r && (
          <div className="space-y-2 text-[12.5px]" role="status" data-size-result="">
            {r.start.bytes <= run.target ? (
              <p>It already fits: {formatBytes(r.start.bytes)}.</p>
            ) : r.fits ? (
              <p>
                {formatBytes(r.best.bytes)} (from {formatBytes(r.start.bytes)}) with {changes(run.from, r.best.settings)}. Average error {r.start.error.toFixed(1)} → {r.best.error.toFixed(1)} (0–255, lower is closer).
              </p>
            ) : (
              <p>
                Couldn't get under {formatBytes(run.target)}. The smallest found is {formatBytes(r.best.bytes)} with {changes(run.from, r.best.settings)}. Removing a color or editing shapes may get further.
              </p>
            )}
            <div className="flex gap-2">
              {r.start.bytes > run.target && r.best.bytes < r.start.bytes && (
                <button className="btn btn-primary flex-1" onClick={p.onApplySize}>
                  Use these settings
                </button>
              )}
              <button className="btn" onClick={p.onCancelSize}>
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>
    </Section>
  )
}

/**
 * `phone` names the dock views (Trace on a phone) that show this section: see index.css's [data-phone-show].
 * With `row`, it is one of the rail's rows (components/Rows.tsx): folded to its title and `summary` unless open.
 * With `sub`, it belongs to that row, shown only while the row is open.
 */
export function Section({ title, action, phone, row, summary, tool, sub, children }: { title: string; action?: ReactNode; phone?: string; row?: string; summary?: ReactNode; tool?: boolean; sub?: string; children: ReactNode }) {
  const slug = title.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')
  const subOpen = useRowOpen(sub)
  if (row)
    return (
      <Row id={row} title={title} summary={summary} action={action} tool={tool} phone={phone} section={slug}>
        {children}
      </Row>
    )
  return (
    <section className="border-b border-rule px-5 py-5" hidden={!subOpen} data-phone={phone} data-section={slug}>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  hint: string
  format: (v: number) => string
  onChange: (v: number) => void
}) {
  const id = useId()
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="field-label">
          {props.label}
        </label>
        <output htmlFor={id} className="num">
          {props.format(props.value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-describedby={`${id}-hint`}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <p id={`${id}-hint`} className="field-hint">
        {props.hint}
      </p>
    </div>
  )
}

/** Adjust, folded: the colors (or the ink) and the specks it drops. */
export function adjustSummary(s: Settings): string {
  const own = ownPaletteOf(s)
  const colors = isInk(s.preset) ? null : own ? `${own.length} own colors` : `${s.colors} ${s.grayscale && canGrayscale(s.preset) ? 'grays' : 'colors'}`
  return [colors, s.speckle ? `specks ${s.speckle} px` : 'no speck filter', s.preset !== 'pixel' && smoothingLabel(s.smoothing)].filter(Boolean).join(' · ')
}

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

/** Smoothing shows the fitting tolerance it sets: Inlay always fits within one (±0.25 px at the bottom of the scale). */
export const smoothingLabel = (v: number) => `±${toleranceFor(v).toFixed(2)} px`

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
function Prepare({ settings, set, onChange, prep }: { settings: Settings; set: <K extends keyof Settings>(key: K, value: Settings[K]) => void; onChange: (s: Settings) => void; prep: NonNullable<Props['prep']> }) {
  const s = prep.status
  const busy = s && (s.total ? `${STAGE[s.stage]}… ${s.stage === 'upscale' && s.done < s.total && s.total < 1000 ? `${Math.round((s.done / s.total) * 100)}%` : `${(s.done / 1048576).toFixed(1)} of ${(s.total / 1048576).toFixed(1)} MB`}` : `${STAGE[s.stage]}…`)
  return (
    <Section title="Prepare" phone="image" row="prepare" summary={prepareSummary(settings)}>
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
        <p className="field-hint">All of these run in your browser; your image isn't uploaded. The models download from this site the first time.</p>
        {busy && (
          <p className="text-[12.5px]" role="status" data-prep-status="">
            {busy}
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
