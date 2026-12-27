/**
 * The guided trace: a dialog over the app that walks a beginner through four
 * steps (an image, a look, a little tidying, a finish) with real traces at
 * every step. It is a view over the app's own settings and edits, so whatever
 * is chosen here is what the full app shows when the guide closes.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { TraceClient } from '../engine/client'
import { smoothingOn, toTraceOptions, type PresetId, type Settings } from '../engine/presets'
import { chosenEdge, FINE_BY_DEFAULT, chosenInk, chosenSpeck, COLOUR_RANGE, edgeChoices, INK_CHOICES, kindOf, lookFor, lookOf, LOOKS, MORE_LOOKS, presetNameOf, previewSettings, speckChoices, type Choice } from '../lib/guide'
import { pixelsOf, type Source } from '../lib/image'
import { useTraceLine } from '../lib/traceLines'
import { rescueFocus, stageRegion } from '../lib/focus'
import type { TraceStage } from 'inlaytrace'
import { MARGINS, STICKER_DEFAULTS, type StickerSettings } from '../lib/sticker'
import { formatBytes } from '../lib/svg'
import { guessWith, type Sample } from '../lib/sample'
import { type Use } from '../lib/uses'
import { SamplePicker } from './SamplePicker'
import { ColourPicker, ShapePicker } from './Sticker'

export type GuideStep = 'image' | 'look' | 'tidy' | 'finish'
const STEPS: { id: GuideStep; label: string }[] = [
  { id: 'image', label: 'Image' },
  { id: 'look', label: 'Look' },
  { id: 'tidy', label: 'Tidy up' },
  { id: 'finish', label: 'Finish' },
]

type Props = {
  source: Source | null
  /** The image's name as shown: the file's own, or the one you gave it. */
  name: string
  /** Opening or tracing the first time: nothing to show yet. */
  loading: boolean
  error: string | null
  onChoose: () => void
  onSample: (sample: Sample) => void | Promise<void>
  /** The look the sample on screen suits, which the guide guesses for it; null for any other image. */
  sampleLook: PresetId | null
  settings: Settings
  /** Whether a look was chosen for this image; until one is, the guide picks its best guess. */
  presetPicked: boolean
  /** Start an image opened here on a look, with the guide's defaults (lib/guide bestSettings) but text, which the guide turns on at Tidy up. */
  onGuideStart: (id: PresetId) => void
  /** Small enough for AI upscaling (under 512 px). */
  smallImage: boolean
  /** Whether tracing at 2× applies: not to an image under 512 px (enlarged anyway) or at the trace's size cap. */
  finer: 'yes' | 'small' | 'large'
  onPreset: (id: PresetId) => void
  onSettings: (next: Settings) => void
  /** The drawing as traced, without a sticker (for comparing), and as it will download. */
  plainSvg: string
  svg: string
  /** What the trace is waiting on ('Tracing', 'Reading text'…), or null. */
  working: string | null
  /** While tracing, the tracer's step told lightly (lib/traceLines): shown in place of `working`, which a screen reader still hears. */
  workingLine?: string | null
  /** Recognise text: what it found, once it has run ('Set as type: …'), else null. */
  textFound: string | null
  /** An AI step (cutting out, reading text) failed. */
  prepError: string | null
  stats: { paths: number; bytes: number } | null
  /** How many colors the trace on screen found, and the settings it was made with. */
  found: { settings: Settings; colors: number } | null
  inks: string[]
  sticker: StickerSettings | null
  onSticker: (s: StickerSettings | null, key?: string) => void
  marginLabel: string
  stickerBusy: boolean
  stickerError: string | null
  onDownload: (kind: 'svg' | 'png' | 'pdf' | 'dxf' | 'layers') => void
  /** Why the last download couldn't be made, if it couldn't. */
  downloadError?: string | null
  /** The job a use-case page sent you for (lib/uses.ts): its look, finish and downloads. */
  useCase: Use | null
  /** Whether the last trace smoothed the image's noise away first. */
  smoothed: boolean
  /** The app asking before a change that discards shape edits, shown here since the guide covers the app. */
  confirm: { message: string; confirm: string } | null
  onConfirm: (yes: boolean) => void
  skipNextTime: boolean
  onSkipNextTime: (skip: boolean) => void
  onClose: () => void
}

/** An object URL for an SVG string, made and revoked by one effect (StrictMode runs it twice). */
function useSvgUrl(svg: string) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!svg) return setUrl('')
    const u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [svg])
  return url
}

export function Guide(props: Props) {
  /** Which image and look Tidy up last started the Colors stepper for (see TidyStep). */
  const startedOn = useRef<string | null>(null)
  const ref = useRef<HTMLDialogElement>(null)
  const { source } = props
  const [step, setStep] = useState<GuideStep>(source ? 'look' : 'image')
  useEffect(() => {
    const d = ref.current
    // What had focus before the guide: it gets it back when the guide closes (an unmounted dialog doesn't return it).
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    if (d && !d.open) d.showModal()
    return () => {
      requestAnimationFrame(() => rescueFocus(opener?.isConnected ? opener : stageRegion()))
    }
  }, [])
  // A step's button (Next, a sample card) is gone once the step changes: its heading takes focus, not the page.
  useEffect(() => {
    const body = ref.current?.querySelector<HTMLElement>('[data-guide-body]')
    const target = body?.querySelector<HTMLElement>('h3') ?? body
    if (!target) return
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1
    rescueFocus(target)
  }, [step])
  // A new image moves on to choosing a look, and only an image opened here
  // gets the best guess: one opened before has settings you may have tuned.
  const seen = useRef(source)
  const [opened, setOpened] = useState<Source | null>(null)
  useEffect(() => {
    if (source && source !== seen.current) {
      setStep('look')
      setOpened(source)
    }
    seen.current = source
  }, [source])
  const at = STEPS.findIndex((s) => s.id === step)
  // Set text in a font comes on as an image opened here reaches Tidy up, once: on the Look
  // step its model download and reading would hold up the cards.
  const textOn = useRef<Source | null>(null)
  // A job's finish (a sticker with a cut line) is set as an image reaches Finish, once, so it can be changed there.
  const finishSet = useRef<Source | null>(null)
  const go = (s: GuideStep) => {
    if (s === 'tidy' && source && opened === source && textOn.current !== source) {
      textOn.current = source
      if (!props.settings.recogniseText) props.onSettings({ ...props.settings, recogniseText: true })
    }
    if (s === 'finish' && source && props.useCase?.sticker && finishSet.current !== source) {
      finishSet.current = source
      if (!props.sticker) props.onSticker(props.useCase.sticker)
    }
    setStep(s)
    ref.current?.querySelector('[data-guide-body]')?.scrollTo({ top: 0 })
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="guide-title"
      onCancel={(e) => {
        e.preventDefault()
        props.onClose()
      }}
      className="m-0 flex h-full max-h-none w-full max-w-none flex-col overflow-hidden bg-paper p-0 text-ink backdrop:bg-ink/40 sm:m-auto sm:h-[min(800px,calc(100dvh-48px))] sm:w-[min(1180px,calc(100vw-48px))] sm:rounded-2xl sm:border sm:border-rule sm:shadow-2xl"
      data-guide={step}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-rule px-4 py-3 sm:px-6">
        <h2 id="guide-title" className="flex items-center gap-2 text-[17px] font-semibold sm:text-[19px]">
          <svg className="logo-mark size-5" viewBox="0 0 128 128" aria-hidden="true">
            <path className="logo-mark-square" d="M0 0H128V56A72 72 0 0 0 56 128H0Z" />
            <path d="M128 56V128H56A72 72 0 0 1 128 56Z" fill="#f2c230" />
          </svg>
          Guided trace
        </h2>
        <ol className="ml-4 hidden items-center gap-1 text-[13.5px] md:flex" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1" aria-current={i === at ? 'step' : undefined}>
              {i > 0 && <span className="mx-1 h-px w-4 bg-rule" aria-hidden="true" />}
              <span className={`flex items-center gap-1.5 rounded-full px-2 py-1 ${i === at ? 'bg-paper-sunk font-semibold text-ink' : 'text-ink-muted'}`}>
                <span className={`grid size-5 place-items-center rounded-full text-[11px] ${i < at ? 'bg-accent text-paper' : i === at ? 'bg-[#f2c230] text-[#1b1b1b]' : 'border border-rule'}`}>{i < at ? '✓' : i + 1}</span>
                {s.label}
              </span>
            </li>
          ))}
        </ol>
        <span className="num md:hidden">
          Step {at + 1} of {STEPS.length}
        </span>
        <div className="flex-1" />
        <button className="hidden text-[13.5px] font-medium text-accent hover:underline sm:block" onClick={props.onClose}>
          Skip to the full app →
        </button>
        <button className="grid size-8 place-items-center rounded-md text-[20px] leading-none text-ink-muted hover:bg-paper-sunk hover:text-ink" onClick={props.onClose} aria-label="Close the guide">
          ×
        </button>
      </header>

      {props.useCase && (
        <p className="shrink-0 border-b border-rule bg-paper-sunk px-4 py-2 text-[13.5px] sm:px-6" data-guide-use={props.useCase.id}>
          <strong className="font-semibold">{props.useCase.title}.</strong> <span className="text-ink-muted">{props.useCase.note}</span>
        </p>
      )}
      {props.confirm && (
        <div role="alertdialog" aria-labelledby="guide-confirm" className="shrink-0 border-b border-rule bg-accent-dim px-4 py-3 sm:px-6">
          <p id="guide-confirm" className="text-[13.5px]">
            {props.confirm.message}
          </p>
          <div className="mt-2 flex gap-2">
            <button className="btn btn-primary" onClick={() => props.onConfirm(true)}>
              {props.confirm.confirm}
            </button>
            <button className="btn" autoFocus onClick={() => props.onConfirm(false)}>
              Keep editing
            </button>
          </div>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto" data-guide-body="">
        {step === 'image' && <ImageStep {...props} onNext={() => go('look')} />}
        {step === 'look' && source && <LookStep {...props} source={source} guessable={opened === source} />}
        {step === 'tidy' && <TidyStep {...props} startedOn={startedOn} />}
        {step === 'finish' && <FinishStep {...props} />}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule px-4 py-3 sm:px-6">
        {at > 0 ? (
          <button className="btn h-10 px-3" onClick={() => go(STEPS[at - 1].id)}>
            ← Back
          </button>
        ) : (
          <label className="flex items-center gap-2 text-[13px] text-ink-muted">
            <input type="checkbox" className="accent-[var(--c-accent)]" checked={props.skipNextTime} onChange={(e) => props.onSkipNextTime(e.target.checked)} />
            Don’t guide me next time
          </label>
        )}
        <div className="flex-1" />
        {step === 'look' && <span className="hidden text-[13px] text-ink-muted sm:inline">{lookOf(props.settings.preset).title}</span>}
        {step === 'tidy' && props.stats && (
          <span className="num hidden sm:inline" aria-live="polite">
            {props.stats.paths} paths · {formatBytes(props.stats.bytes)}
          </span>
        )}
        {step === 'finish' && <span className="hidden text-[13px] text-ink-muted lg:inline">Want more control? Everything you chose carries over.</span>}
        {step === 'image' && (
          <button className="btn btn-primary h-10 px-4" disabled={!source} onClick={() => go('look')}>
            Next: pick a look
          </button>
        )}
        {step === 'look' && (
          <button className="btn btn-primary h-10 px-4" onClick={() => go('tidy')}>
            Next: tidy it up
          </button>
        )}
        {step === 'tidy' && (
          <button className="btn btn-primary h-10 px-4" onClick={() => go('finish')}>
            Next: finish
          </button>
        )}
        {step === 'finish' && (
          <button className="btn h-10 px-4" onClick={props.onClose}>
            Open in the full app
          </button>
        )}
      </footer>
    </dialog>
  )
}

// ---- 1 · Image --------------------------------------------------------------

function ImageStep(props: Props & { onNext: () => void }) {
  const { source } = props
  const [samples, setSamples] = useState(false)
  // Back from the samples puts focus back on the button that opened them.
  const tryButton = useRef<HTMLButtonElement>(null)
  const back = useRef(false)
  useEffect(() => {
    if (!samples && back.current) tryButton.current?.focus()
    back.current = false
  }, [samples])
  if (samples && !props.loading)
    return (
      <div className="grid min-h-full place-items-center p-4 sm:p-8">
        <div className="w-full max-w-xl rounded-2xl border border-rule px-5 py-8 text-center sm:px-8">
          <SamplePicker
            tone="paper"
            onPick={props.onSample}
            onBack={() => {
              back.current = true
              setSamples(false)
            }}
          />
          {props.error && (
            <p role="alert" className="mt-4 text-[13.5px] text-mark">
              {props.error}
            </p>
          )}
        </div>
      </div>
    )
  return (
    <div className="grid min-h-full place-items-center p-4 sm:p-8">
      <div className="w-full max-w-xl rounded-2xl border-2 border-dashed border-rule px-6 py-10 text-center sm:px-10">
        {props.loading ? (
          <p className="text-[15px]" aria-live="polite">
            Opening…
          </p>
        ) : (
          <>
            <h3 className="font-display text-[30px] leading-tight sm:text-[38px]">{source ? 'This image, or another?' : 'Start with an image'}</h3>
            <p className="mx-auto mt-3 max-w-md text-[14.5px] leading-relaxed text-balance text-ink-muted">
              Drop one here, paste one, or choose a file: a logo, a drawing, a photo. It never leaves this device.
            </p>
            {source && (
              <button className="mx-auto mt-5 flex items-center gap-3 rounded-lg border border-rule bg-paper-sunk p-2 pr-4 text-left hover:border-ink" onClick={props.onNext}>
                <img src={source.url} alt="" className="checker size-14 rounded object-contain" />
                <span>
                  <span className="block text-[13.5px] font-medium">Carry on with {props.name}</span>
                  <span className="block text-[12.5px] text-ink-muted">
                    {source.originalWidth} × {source.originalHeight}
                  </span>
                </span>
              </button>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button className={`btn h-11 px-5 text-[15px] ${source ? '' : 'btn-primary'}`} onClick={props.onChoose}>
                {source ? 'Choose another' : 'Choose an image'}
              </button>
              <button className="btn h-11 px-5 text-[15px]" ref={tryButton} onClick={() => setSamples(true)}>
                Try a sample
              </button>
            </div>
            {props.error && (
              <p role="alert" className="mt-4 text-[13.5px] text-mark">
                {props.error}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ---- 2 · Look ---------------------------------------------------------------

/** The long side of the quick copy each Look card is first traced from. */
const PREVIEW_EDGE = 512

type Previews = { source: Source; guess: PresetId; svgs: Partial<Record<PresetId, string | null>> }

/**
 * Each look traced from a 512 px copy (Pixel art from 256 px), the best guess
 * first, so every card has something in a second or two. The card you pick then
 * shows the app's own trace of the image (LookStep), at full size with every
 * setting on: only the look in use is traced in full. Tracing them all that way
 * took minutes on a poster, and held up the one you wanted.
 */
function usePreviews(source: Source, pick?: (guess: PresetId) => PresetId) {
  const pickNow = useRef(pick)
  pickNow.current = pick
  const [previews, setPreviews] = useState<Previews | null>(null)
  // The card being traced and the tracer's step in it, for the card's line (lib/traceLines).
  const [now, setNow] = useState<{ id: PresetId; stage: TraceStage | null } | null>(null)
  useEffect(() => {
    const client = new TraceClient()
    let stopped = false
    let tracing: PresetId | null = null
    client.onStage = (stage) => {
      const id = tracing
      if (!stopped && id) setNow({ id, stage })
    }
    const guessed = lookFor(source)
    const guess = pickNow.current ? pickNow.current(guessed) : guessed
    // At 256 px a drawing's outlines were a pixel or two wide, so Poster dropped them and the other looks came out rough.
    const card = pixelsOf(source, PREVIEW_EDGE, false)
    const image = kindOf(source)
    setPreviews({ source, guess, svgs: {} })
    const order = [guess, ...[...LOOKS, ...MORE_LOOKS].map((l) => l.id).filter((id) => id !== guess)]
    void (async () => {
      for (const id of order) {
        // Pixel art stays small: its card shows the squares, and a photo as pixel art at 512 px is a lot of them.
        const px = id === 'pixel' ? pixelsOf(source, 256, false) : card
        tracing = id
        // Bare settings: Remove blur alone took a blurry truck's first card from 0.3 to 3.6 s.
        const res = await client.trace(px.rgba, px.width, px.height, toTraceOptions(previewSettings(id, image)))
        if (stopped) return
        const svg = res?.type === 'traced' ? res.svg : null
        setPreviews((p) => (p && p.source === source ? { ...p, svgs: { ...p.svgs, [id]: svg } } : p))
      }
      tracing = null
      setNow(null)
    })()
    return () => {
      stopped = true
      setNow(null)
      client.dispose()
    }
  }, [source])
  return { previews: previews?.source === source ? previews : null, now: previews?.source === source ? now : null }
}

/** The full trace of each look picked for `source` so far, so going back to one shows it at once, not its quick preview again. */
function useFullTraces({ source, settings, found, working, plainSvg }: Pick<Props, 'settings' | 'found' | 'working' | 'plainSvg'> & { source: Source }) {
  const [full, setFull] = useState<{ source: Source; svgs: Partial<Record<PresetId, string>> }>({ source, svgs: {} })
  // The trace on screen is this look's once nothing is running and it was made with the settings as they are.
  const done = !working && !!plainSvg && found?.settings === settings
  const id = settings.preset
  useEffect(() => {
    if (done) setFull((f) => ({ source, svgs: { ...(f.source === source ? f.svgs : {}), [id]: plainSvg } }))
  }, [done, source, id, plainSvg])
  return full.source === source ? full.svgs : {}
}

function LookStep(props: Props & { source: Source; guessable: boolean }) {
  // A sample's own look is the guess (a job still has its say over it).
  const { sampleLook, useCase } = props
  const pick = guessWith(sampleLook, useCase?.look)
  const { previews, now } = usePreviews(props.source, pick)
  const full = useFullTraces(props)
  const chosen = lookOf(props.settings.preset).id
  const [more, setMore] = useState(MORE_LOOKS.some((l) => l.id === chosen))
  // An image opened here starts on the best guess, until a look is chosen for it.
  const { presetPicked, onGuideStart, guessable } = props
  const guess = previews?.guess
  const line = useTraceLine(!!now, now?.stage ?? null, now?.id)
  useEffect(() => {
    if (guessable && guess && !presetPicked) onGuideStart(guess)
  }, [guessable, guess, presetPicked, onGuideStart])
  const card = (l: (typeof LOOKS)[number]) => {
    const on = chosen === l.id
    return (
      <LookCard
        key={l.id}
        look={l}
        svg={full[l.id] ?? previews?.svgs[l.id]}
        full={!!full[l.id]}
        sharpening={on && !full[l.id] && (!!props.working || props.found?.settings !== props.settings) && !props.error && !props.prepError}
        // The picked card tells of its own full trace; the others, of the quick one they are waiting for.
        line={on && (previews?.svgs[l.id] || now?.id !== l.id) ? (props.workingLine ?? null) : now?.id === l.id ? line : null}
        on={on}
        best={guess === l.id ? (props.useCase?.badge ?? 'Best guess') : null}
        onPick={() => !on && props.onPreset(l.id)}
      />
    )
  }
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex items-center gap-4">
        <img src={props.source.url} alt="Your image" className="checker hidden size-20 shrink-0 rounded-lg border border-rule object-contain sm:block" />
        <div>
          <h3 className="font-display text-[26px] leading-tight sm:text-[34px]">Which looks most like what you want?</h3>
          <p className="mt-1 text-[14px] text-ink-muted">Pick by the result, not by the name. The cards are quick previews; the one you pick sharpens to the full trace, with blur removed and fine detail kept. Tidy up, next, fine-tunes colors, edges and specks, and you can change your mind later.</p>
        </div>
      </div>
      <div role="radiogroup" aria-label="Look" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {LOOKS.map(card)}
        {(more || MORE_LOOKS.some((l) => l.id === chosen)) && MORE_LOOKS.map(card)}
      </div>
      {!more && !MORE_LOOKS.some((l) => l.id === chosen) && (
        <p className="text-[13.5px] text-ink-muted">
          More looks:{' '}
          {MORE_LOOKS.map((l, i) => (
            <span key={l.id}>
              {i > 0 && ' · '}
              <button
                className="font-medium text-accent hover:underline"
                onClick={() => {
                  setMore(true)
                  props.onPreset(l.id)
                }}
              >
                {l.title}
              </button>{' '}
              ({l.id === 'centerline' ? 'pen plotters, engraving' : 'hard-edged pixels'})
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

function LookCard({ look, svg, full, sharpening, line, on, best, onPick }: { look: (typeof LOOKS)[number]; svg: string | null | undefined; full: boolean; sharpening: boolean; line: string | null; on: boolean; best: string | null; onPick: () => void }) {
  // The card being traced says the tracer's step; a screen reader hears the plain word.
  const told = (plain: string) =>
    line ? (
      <>
        <span className="sr-only">{plain}</span>
        <span aria-hidden="true" data-trace-line="">
          {line}…
        </span>
      </>
    ) : (
      plain
    )
  const url = useSvgUrl(svg ?? '')
  return (
    <button
      role="radio"
      aria-checked={on}
      onClick={onPick}
      className={`group relative flex flex-col overflow-hidden rounded-xl border bg-paper text-left ${on ? 'border-ink shadow-[0_0_0_2px_var(--c-ink)]' : 'border-rule hover:border-ink-muted'}`}
      data-look={look.id}
      data-look-quality={svg ? (full ? 'full' : 'quick') : undefined}
    >
      <span className="checker relative grid aspect-[4/3] place-items-center border-b border-rule p-3">
        {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="num px-2 text-center text-[12.5px]">{svg === null ? 'No preview' : told('Tracing…')}</span>}
        {url && sharpening && <span className="absolute right-2 bottom-2 max-w-[calc(100%-1rem)] rounded bg-ink/70 px-2 py-0.5 text-right text-[11.5px] text-paper">{told('Sharpening…')}</span>}
        {best && <span className="absolute top-2 left-2 max-w-[calc(100%-2.75rem)] truncate rounded-full bg-[#f2c230] px-2 py-0.5 text-[11.5px] font-semibold text-[#1b1b1b]">{best}</span>}
        <span className={`absolute top-2 right-2 size-4 rounded-full border-2 ${on ? 'border-ink bg-paper shadow-[inset_0_0_0_3px_var(--c-paper),inset_0_0_0_8px_var(--c-ink)]' : 'border-rule bg-paper'}`} aria-hidden="true" />
      </span>
      <span className="p-3">
        <span className="block text-[14.5px] font-semibold">{look.title}</span>
        <span className="block text-[12px] text-ink-muted" data-look-preset="">
          {presetNameOf(look)} preset
        </span>
        <span className="mt-1.5 block text-[12.5px] leading-snug text-ink-muted">{look.hint}</span>
      </span>
    </button>
  )
}

// ---- 3 · Tidy up ------------------------------------------------------------

/** The original on the left and the trace on the right, parted by a handle. */
function Compare({ imageUrl, svg }: { imageUrl: string; svg: string }) {
  const url = useSvgUrl(svg)
  const [at, setAt] = useState(50)
  const box = useRef<HTMLDivElement>(null)
  const follow = (e: ReactPointerEvent) => {
    const r = box.current?.getBoundingClientRect()
    if (r && r.width) setAt(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
  }
  const onKey = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2
    const next = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? at - step : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? at + step : e.key === 'Home' ? 0 : e.key === 'End' ? 100 : null
    if (next === null) return
    e.preventDefault()
    setAt(Math.min(100, Math.max(0, next)))
  }
  return (
    <div className="relative mx-auto w-full max-w-[640px]">
      <div ref={box} className="checker relative overflow-hidden rounded-lg border border-rule">
        <img src={imageUrl} alt="Your image" className="block h-auto w-full" />
        {url && <img src={url} alt="The trace" className="checker absolute inset-0 h-full w-full object-contain" style={{ clipPath: `inset(0 0 0 ${at}%)` }} />}
        <span className="pointer-events-none absolute top-2 left-2 rounded bg-ink/70 px-2 py-0.5 text-[12px] text-paper">Your image</span>
        <span className="pointer-events-none absolute top-2 right-2 rounded bg-ink/70 px-2 py-0.5 text-[12px] text-paper">SVG</span>
        {/* The split handle, as in the main view (Canvas.tsx): a line down the image with a round grip at its middle. */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Compare: drag to show more of your image or of the SVG"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(at)}
          data-guide-split
          onKeyDown={onKey}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            follow(e)
          }}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
          className="absolute top-0 bottom-0 -ml-3 w-6 cursor-ew-resize"
          style={{ left: `${at}%`, touchAction: 'none' }}
        >
          <div className="mx-auto h-full w-0.5 bg-white shadow-[0_0_0_1px_rgb(22_32_28/0.55)]" />
          <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#16201c] bg-mark text-mark-ink shadow-sm">
            <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M5 3 1 7l4 4M9 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  )
}

function Segmented<T>({ label, options, value, onPick, hint }: { label: string; options: Choice<T>[]; value: Choice<T> | null; onPick: (v: T) => void; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <span className="text-[13.5px] font-semibold">{label}</span>
      <div role="radiogroup" aria-label={label} className={`grid ${options.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} gap-px overflow-hidden rounded-md border border-rule bg-rule`}>
        {options.map((o) => {
          const on = value?.label === o.label
          return (
            <button key={o.label} role="radio" aria-checked={on} onClick={() => !on && onPick(o.value)} className={`py-2 text-[13px] ${on ? 'bg-[#f2c230] font-semibold text-[#1b1b1b]' : 'bg-paper-sunk text-ink hover:bg-paper'}`}>
              {o.label}
            </button>
          )
        })}
      </div>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  )
}

function Toggle({ label, hint, checked, onChange, disabled = false }: { label: string; hint: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" role="switch" className="switch mt-0.5 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-describedby={`${id}-hint`} />
      <label htmlFor={id} className="text-[13.5px]">
        <span className="block font-semibold">{label}</span>
        <span id={`${id}-hint`} className="field-hint block">
          {hint}
        </span>
      </label>
    </div>
  )
}

function Stepper({ label, value, min, max, onChange, hint }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; hint: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[13.5px] font-semibold">{label}</span>
        <span className="num" aria-live="polite">
          {value}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button className="btn size-9 justify-center p-0 text-[18px]" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Fewer ${label.toLowerCase()}`}>
          −
        </button>
        <input type="range" className="range flex-1" min={min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
        <button className="btn size-9 justify-center p-0 text-[18px]" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label={`More ${label.toLowerCase()}`}>
          +
        </button>
      </div>
      <p className="field-hint">{hint}</p>
    </div>
  )
}

function TidyStep(props: Props & { startedOn: { current: string | null } }) {
  const s = props.settings
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => props.onSettings({ ...s, [k]: v })
  const look = lookOf(s.preset)
  // The Colors stepper starts on what the trace found, not the preset's cap: Logo and Illustration
  // take up to 8 or 24 colors but often find fewer, and a step below the cap would change nothing.
  // Once per image and look (remembered by the guide, so leaving the step and coming back
  // doesn't count again), so it never undoes a choice.
  const startedOn = props.startedOn
  const found = props.found
  const startKey = `${props.source?.url}|${s.preset}`
  useEffect(() => {
    if (startedOn.current === startKey || !found || found.settings !== s) return
    if (look.id !== 'logo' && look.id !== 'illustration' && look.id !== 'outline') return
    startedOn.current = startKey
    if (!s.useOwnColors && found.colors >= COLOUR_RANGE.min && found.colors < s.colors) props.onSettings({ ...s, colors: found.colors })
  })
  const edges = <Segmented label="Edges" options={edgeChoices(s.preset)} value={chosenEdge(s)} onPick={(v) => set('smoothing', v)} hint="Sharp follows every corner; smooth rounds off wobbles." />
  const specks = <Segmented label="Tiny bits" options={speckChoices(s.preset)} value={chosenSpeck(s)} onPick={(v) => set('speckle', v)} hint="Drops specks of noise and stray pixels." />
  // Text as type, in the colour looks (as the full app offers it).
  const text = (
    <div className="space-y-1.5">
      <Toggle
        label="Set text in a font"
        hint="Reads any lettering and redraws it in the closest matching font, crisp instead of traced. Best on clear text over a flat color. Downloads about 11 MB once."
        checked={s.recogniseText}
        onChange={(on) => set('recogniseText', on)}
      />
      {s.recogniseText && props.textFound && (
        <p className="pl-12 text-[12.5px]" data-guide-text-found="">
          {props.textFound}
        </p>
      )}
    </div>
  )
  // The same in every look: a flat background goes by its color, a photo's by what the model takes for the subject (engine/cutout.ts).
  const background = (
    <>
      <Toggle label="Remove the background" hint="Finds the subject and drops what’s behind it, so it’s see-through. Downloads a 4.4 MB model once." checked={s.removeBackground} onChange={(on) => set('removeBackground', on)} />
      {s.removeBackground && (
        <Toggle label="Ignore holes" hint="Keeps the subject solid: gaps inside its outline stay filled instead of see-through." checked={s.ignoreHoles} onChange={(on) => set('ignoreHoles', on)} />
      )}
    </>
  )
  // Clean-up before tracing, as the full app's Prepare offers them: on by default for an image opened here.
  const blurOk = look.id === 'logo' || look.id === 'illustration' || look.id === 'outline'
  // 2× is always shown, so it's clear why a large image doesn't get it.
  const finer = (
    <Toggle
      label="Trace at 2× for fine detail"
      hint={
        props.finer === 'large'
          ? 'Not for this image: it’s already traced at the largest size.'
          : props.finer === 'small'
            ? 'Not for this image: one under 512 px is enlarged before tracing as it is.'
            : FINE_BY_DEFAULT.has(look.id)
              ? 'Keeps thin lines and small features that would trace as specks. Slower, and a larger file.'
              : 'Keeps thin lines and small features that would trace as specks. Off to start in this look: about 3× slower and a file 2–3× larger, for little change at normal size.'
      }
      checked={props.finer === 'yes' && s.fineDetail}
      disabled={props.finer !== 'yes'}
      onChange={(on) => props.onSettings({ ...s, fineDetail: on, autoFine: false })}
    />
  )
  const sharpen =
    look.id === 'pixel' ? null : (
      <div className="space-y-4 border-b border-rule pb-4">
        {finer}
        {props.smallImage && (
          <Toggle label="Upscale 4× with AI" hint="A small image is sharpened and enlarged before tracing, so edges come out clean. Downloads a 4.9 MB model once." checked={s.aiUpscale} onChange={(on) => set('aiUpscale', on)} />
        )}
        {blurOk && (
          <Toggle label="Remove blur" hint="Works out the flat shapes behind a soft photo or enlarged copy, so they don’t trace with a halo. Leaves a sharp image as it is." checked={s.deblur} onChange={(on) => set('deblur', on)} />
        )}
      </div>
    )
  // Keep painted outlines, as the full app's Prepare offers it on Logo, Illustration and Outline art.
  const outlines = (
    <Toggle label="Keep painted outlines" hint="Darkens faint drawn lines, like a mouth or a dark edge on a dark background, so they stay in the trace. Can add paths on textured backgrounds." checked={s.keepOutlines} onChange={(on) => set('keepOutlines', on)} />
  )
  let controls: ReactNode
  if (look.id === 'logo')
    controls = (
      <>
        <Stepper label="Colors" value={s.colors} min={COLOUR_RANGE.min} max={COLOUR_RANGE.max} onChange={(v) => set('colors', v)} hint="Two colors became one? Add one. Stray shades? Take one away." />
        {edges}
        {specks}
        {outlines}
        {text}
        {background}
      </>
    )
  else if (look.id === 'illustration' || look.id === 'outline')
    controls = (
      <>
        <Stepper label="Colors" value={s.colors} min={COLOUR_RANGE.min} max={COLOUR_RANGE.max} onChange={(v) => set('colors', v)} hint="More keeps more shading; fewer makes it flatter and smaller." />
        {specks}
        <Toggle label="Keep outlines as lines" hint="Drawn outlines become editable lines of their own." checked={s.preset === 'outline'} onChange={(on) => props.onPreset(on ? 'outline' : 'illustration')} />
        <Toggle label="Even out noise and shading" hint={s.smoothShading || !smoothingOn(s, props.smoothed) ? 'JPEG noise, AI grain and brushy shading trace as whole areas instead of flecks.' : 'On by itself: this image looks noisy. Flat areas trace as whole shapes with fewer points.'} checked={smoothingOn(s, props.smoothed)} onChange={(on) => props.onSettings({ ...s, smoothShading: on, autoSmooth: false })} />
        {outlines}
        {text}
        {background}
      </>
    )
  else if (look.id === 'lineart')
    controls = (
      <>
        <Segmented label="Ink" options={INK_CHOICES} value={chosenInk(s)} onPick={(v) => set('threshold', v)} hint="Which lines count as ink: only the darkest, or faint pencil too." />
        {specks}
        <Toggle label="Close small gaps" hint="Joins a line’s ends across small breaks, so shapes close." checked={s.closeGaps} onChange={(on) => set('closeGaps', on)} />
        <Toggle label="Lines only" hint="Keeps the drawn lines and leaves out dark areas, like shadows or a dark mug. On for images in color." checked={s.linesOnly} onChange={(on) => set('linesOnly', on)} />
        <Toggle label="White lines on a dark background" hint="Traces the light lines instead of the dark." checked={s.lightInk} onChange={(on) => set('lightInk', on)} />
        {background}
      </>
    )
  else if (look.id === 'photo')
    controls = (
      <>
        <Stepper label="Bands" value={s.colors} min={COLOUR_RANGE.min} max={COLOUR_RANGE.max} onChange={(v) => set('colors', v)} hint="Fewer bands for a bolder print, more for a closer likeness." />
        <Toggle label="Black and white" hint="Bands of gray instead of color." checked={s.grayscale} onChange={(on) => set('grayscale', on)} />
        {background}
        {text}
      </>
    )
  else if (look.id === 'centerline')
    controls = (
      <>
        <Segmented
          label="Line thickness"
          options={[
            { label: 'As drawn', value: 0 },
            { label: 'Thin', value: 1 },
            { label: 'Bold', value: 4 },
          ]}
          value={s.strokeWidth === 0 ? { label: 'As drawn', value: 0 } : s.strokeWidth < 2.5 ? { label: 'Thin', value: 1 } : { label: 'Bold', value: 4 }}
          onPick={(v) => set('strokeWidth', v)}
          hint="Plotters draw at their pen’s width whatever this says."
        />
        {specks}
        <Toggle label="Close small gaps" hint="Joins a line’s ends across small breaks." checked={s.closeGaps} onChange={(on) => set('closeGaps', on)} />
        <Toggle label="Lines only" hint="Keeps the drawn lines and leaves out dark areas, like shadows or a dark mug. On for images in color." checked={s.linesOnly} onChange={(on) => set('linesOnly', on)} />
        <Toggle label="White lines on a dark background" hint="Traces the light lines instead of the dark." checked={s.lightInk} onChange={(on) => set('lightInk', on)} />
        {background}
      </>
    )
  else controls = <p className="text-[13.5px] text-ink-muted">Pixel art keeps every pixel as it is: nothing to tidy. On to the finish.</p>
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_380px]" data-guide-found={props.found?.settings === s ? props.found.colors : undefined}>
      <div className="mat grid place-items-center p-4 sm:p-6">
        <Compare imageUrl={props.source?.url ?? ''} svg={props.plainSvg} />
      </div>
      <div className="space-y-5 border-rule p-4 sm:p-6 lg:border-l">
        <div>
          <p className="text-[12px] font-semibold tracking-widest text-ink-muted uppercase">{look.title}</p>
          {/* What's running, beside the heading: over a large image it was easy to miss. */}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-[21px] font-semibold">Tidy it up</h3>
            <span role="status" data-guide-working="">
              {props.working && (
                <span className="rounded bg-ink/80 px-2 py-0.5 text-[12px] text-paper">
                  {props.workingLine ? (
                    <>
                      <span className="sr-only">{props.working}…</span>
                      <span aria-hidden="true" data-trace-line="">
                        {props.workingLine}…
                      </span>
                    </>
                  ) : (
                    `${props.working}…`
                  )}
                </span>
              )}
            </span>
          </div>
          <p className="mt-1 text-[13.5px] text-ink-muted">Drag the handle to compare. Each change re-traces in a moment.</p>
        </div>
        {sharpen}
        {controls}
        {props.prepError && (
          <p role="alert" className="text-[12.5px] text-mark">
            {props.prepError}
          </p>
        )}
      </div>
    </div>
  )
}

// ---- 4 · Finish -------------------------------------------------------------

const BORDERS: Choice<number>[] = [
  { label: 'Thin', value: MARGINS.thin },
  { label: 'Medium', value: MARGINS.medium },
  { label: 'Thick', value: MARGINS.thick },
]

function FinishStep(props: Props) {
  const url = useSvgUrl(props.svg)
  const st = props.sticker
  const set = (patch: Partial<StickerSettings>, key?: string) => props.onSticker({ ...(st ?? STICKER_DEFAULTS), ...patch }, key)
  const border = st ? BORDERS.reduce((a, b) => (Math.abs(b.value - st.margin) < Math.abs(a.value - st.margin) ? b : a)) : null
  const cornered = st?.shape === 'square' || st?.shape === 'rectangle'
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_380px]">
      <div className="mat relative grid place-items-center p-6">
        {st?.cutLine && <span className="absolute top-3 left-3 rounded bg-ink/70 px-2 py-0.5 text-[12px] text-paper">The pink line is the cut line, left out of a PNG</span>}
        {url ? <img src={url} alt="Your SVG" className="max-h-[min(560px,60vh)] max-w-full object-contain" data-guide-final="" /> : <span className="num text-on-mat">Tracing…</span>}
        {props.stickerError && (
          <span role="alert" className="absolute inset-x-3 bottom-3 rounded bg-ink/80 px-2 py-1 text-[12.5px] text-paper">
            Couldn’t make the backing: {props.stickerError}
          </span>
        )}
        {(props.working || props.stickerBusy) && (
          <span className="absolute right-3 bottom-3 rounded bg-ink/70 px-2 py-0.5 text-[12px] text-paper">
            {props.stickerBusy ? (
              'Making the backing…'
            ) : props.workingLine ? (
              <>
                <span className="sr-only">{props.working}…</span>
                <span aria-hidden="true">{props.workingLine}…</span>
              </>
            ) : (
              `${props.working}…`
            )}
          </span>
        )}
      </div>
      <div className="space-y-5 border-rule p-4 sm:p-6 lg:border-l">
        <Segmented
          label="Finish"
          options={[
            { label: 'Just the SVG', value: false },
            { label: 'Sticker', value: true },
          ]}
          value={st ? { label: 'Sticker', value: true } : { label: 'Just the SVG', value: false }}
          onPick={(on) => props.onSticker(on ? (st ?? STICKER_DEFAULTS) : null)}
        />
        {st && (
          <>
            <ShapePicker shape={st.shape} onShape={(shape) => set({ shape })} />
            <div className="space-y-1.5">
              <Segmented label={st.shape === 'contour' ? 'Border' : 'Margin'} options={BORDERS} value={border} onPick={(margin) => set({ margin })} />
              <p className="num">{props.marginLabel} at the export size</p>
            </div>
            {cornered && (
              <Segmented
                label="Corners"
                options={[
                  { label: 'Sharp', value: 0 },
                  { label: 'Rounded', value: 0.25 },
                  { label: 'Round', value: 1 },
                ]}
                value={st.corners === 0 ? { label: 'Sharp', value: 0 } : st.corners >= 0.75 ? { label: 'Round', value: 1 } : { label: 'Rounded', value: 0.25 }}
                onPick={(corners) => set({ corners })}
              />
            )}
            <div className="space-y-1.5">
              <span className="text-[13.5px] font-semibold">Backing color</span>
              <ColourPicker color={st.color} inks={props.inks} onColor={(color) => set({ color }, 'guide-colour')} />
            </div>
            <Toggle label="Add a cut line" hint="For Cricut, Silhouette or a print shop: on its own layer, with the backing running 1 mm past it so a slightly-off cut never shows a gap." checked={st.cutLine} onChange={(cutLine) => set({ cutLine })} />
          </>
        )}
        <div className="space-y-2 border-t border-rule pt-5">
          <button className="btn btn-primary h-11 w-full justify-center text-[15px]" disabled={!props.svg || props.stickerBusy} onClick={() => props.onDownload('svg')}>
            Download SVG
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn h-10 justify-center" disabled={!props.svg || props.stickerBusy} onClick={() => props.onDownload('png')}>
              PNG
            </button>
            <button className="btn h-10 justify-center" disabled={!props.svg || props.stickerBusy} onClick={() => props.onDownload('pdf')}>
              PDF
            </button>
            {props.useCase?.downloads.map((kind) => (
              <button key={kind} className="btn h-10 justify-center" disabled={!props.svg || props.stickerBusy} onClick={() => props.onDownload(kind)} data-guide-download={kind}>
                {kind === 'dxf' ? 'DXF' : 'Layers (.zip)'}
              </button>
            ))}
          </div>
          {props.downloadError && (
            <p role="alert" className="text-[12.5px] text-accent">
              {props.downloadError}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
