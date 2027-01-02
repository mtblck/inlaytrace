/** The words of a text and how they're set (the Text tool), for one selected text. */
import { useEffect, useRef, useState } from 'react'
import type { TextDraft } from '../state/editing/useText'
import type { FontFamily, FontKind } from '../lib/textRender'
import { TOUCH } from '../lib/keys'
import { MAX_WORDS, keptSize, TEXT_DEFAULT, TEXT_LIMITS, textScale, type TextAlign, type TextAlong, type TextInfo } from '../lib/textShape'
import { Choice, Section } from './controls/fields'

const KINDS: [FontKind, string][] = [
  ['sans', 'Sans serif'],
  ['display', 'Condensed and display'],
  ['serif', 'Serif and slab'],
  ['script', 'Script and hand'],
  ['mono', 'Monospace'],
]
const WEIGHT: Record<number, string> = { 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold' }
/** The weight nearest the one in use, for a family that hasn't got it. */
const nearest = (f: FontFamily, weight: number) => f.styles.reduce((a, b) => (Math.abs(b.weight - weight) < Math.abs(a.weight - weight) ? b : a))
const same = (a: TextDraft, b: TextDraft) => JSON.stringify([a.words, a.font, a.size, a.align, a.spacing, a.leading, a.at, a.along]) === JSON.stringify([b.words, b.font, b.size, b.align, b.spacing, b.leading, b.at, b.along])

/** Changes up to the next pause (a field left, a button let go) share one undo; counted here so that a text picked again starts a new one. */
let burst = 0

export function TextFields(p: {
  id: string
  text: TextInfo
  /** Resolves false when the drawing was changed meanwhile and this wasn't drawn. */
  onText: (id: string, t: TextDraft, key: string) => Promise<boolean>
  /** Whether the words should take the keyboard now; `onTyped` once they have. */
  typing: boolean
  onTyped: () => void
  note: string | null
}) {
  const [draft, setDraft] = useState<TextDraft>(p.text)
  const [families, setFamilies] = useState<FontFamily[] | null>(null)
  const words = useRef<HTMLTextAreaElement>(null)
  /** Changes sent and not drawn yet: until they are, the fields are ahead of the drawing. */
  const sent = useRef(0)
  // The drawing changed by something else (undo, a drag): show it.
  const shown = useRef(p.text)
  if (shown.current !== p.text) {
    const was = JSON.stringify(shown.current.along)
    shown.current = p.text
    // Slid by their handle while a change is on its way: the next one is from where they are now.
    if (sent.current && was !== JSON.stringify(p.text.along) && was === JSON.stringify(draft.along)) setDraft({ ...draft, along: p.text.along })
    if (!sent.current && !same(draft, p.text)) setDraft(p.text)
  }
  useEffect(() => {
    let here = true
    import('../lib/textRender')
      .then((m) => m.fontFamilies())
      .then((f) => here && setFamilies(f))
      .catch(() => {}) // the fonts' names only: the one in use still shows, and setting one says why it can't
    return () => void (here = false)
  }, [])
  // Deselected from inside a field, which leaves no blur behind.
  useEffect(() => () => void burst++, [])
  const { typing, onTyped } = p
  useEffect(() => {
    if (!typing) return
    words.current?.focus()
    words.current?.select()
    // On a phone the dock covers the panel's foot, which the browser counts as in view.
    words.current?.closest('section')?.scrollIntoView?.({ block: 'start' })
    onTyped()
  }, [typing, onTyped])

  const change = (patch: Partial<TextDraft>, key: string) => {
    // Where the text is now, which a drag may have moved since the fields last changed.
    const next = { ...draft, at: p.text.at, ...patch }
    setDraft(next)
    if (!next.words.trim()) return
    sent.current++
    void p.onText(p.id, next, `text-${p.id}-${key}-${burst}`).then((ok) => {
      // Undone while its font loaded: back to what the drawing says.
      if (--sent.current === 0 && !ok) setDraft(shown.current)
    })
  }
  const done = () => burst++

  const [name, weight] = [draft.font.slice(0, -4), Number(draft.font.slice(-3))]
  const family = families?.find((f) => f.styles.some((s) => s.id === draft.font))
  const scale = textScale(p.text)
  const field = 'w-full rounded-md border border-rule bg-paper px-2 py-1.5 text-[13px]'
  return (
    <Section title="Text" sub="tool">
      <div className="space-y-3" data-text-fields="" onBlur={done} onPointerUp={done}>
        <label className="block space-y-1.5">
          <span className="field-label">Words</span>
          <textarea ref={words} className={`${field} block resize-y`} rows={2} maxLength={MAX_WORDS} value={draft.words} onChange={(e) => change({ words: e.target.value }, 'words')} data-text-words="" />
        </label>
        <label className="block space-y-1.5">
          <span className="field-label">Font</span>
          <select
            className={field}
            value={family?.family ?? name}
            onChange={(e) => {
              const f = families?.find((x) => x.family === e.target.value)
              if (f) change({ font: nearest(f, weight).id }, 'font')
              done()
            }}
            data-text-font=""
          >
            {!family && <option value={name}>{name}</option>}
            {families &&
              KINDS.map(([kind, label]) => (
                <optgroup key={kind} label={label}>
                  {families
                    .filter((f) => f.kind === kind)
                    .map((f) => (
                      <option key={f.family}>{f.family}</option>
                    ))}
                </optgroup>
              ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1.5">
            <span className="field-label">Weight</span>
            <select
              className={field}
              value={draft.font}
              disabled={!family || family.styles.length < 2}
              onChange={(e) => {
                change({ font: e.target.value }, 'font')
                done()
              }}
              data-text-weight=""
            >
              {(family?.styles ?? [{ id: draft.font, weight }]).map((s) => (
                <option key={s.id} value={s.id}>
                  {WEIGHT[s.weight] ?? s.weight}
                </option>
              ))}
            </select>
          </label>
          <Amount label="Size (px)" value={draft.size * scale} limits={TEXT_LIMITS.size} step={1} onValue={(v) => change({ size: keptSize(v / scale) }, 'size')} />
          <Amount label="Letter spacing (%)" value={draft.spacing} limits={TEXT_LIMITS.spacing} step={1} onValue={(v) => change({ spacing: v }, 'spacing')} />
          <Amount label="Line height" value={draft.leading} limits={TEXT_LIMITS.leading} step={0.1} onValue={(v) => change({ leading: v }, 'leading')} />
        </div>
        <Choice<TextAlign>
          label="Align"
          value={draft.align}
          options={[
            ['left', 'Left'],
            ['center', 'Center'],
            ['right', 'Right'],
          ]}
          onChange={(align) => change({ align }, 'align')}
        />
        {draft.along && <AlongFields along={draft.along} scale={scale} onAlong={(along) => change({ along }, 'along')} />}
        <p role="status" className="text-[12.5px] text-accent empty:hidden" data-text-note="">
          {draft.words.trim() ? p.note : 'Empty for now: the drawing keeps the last words until you type some. To take the text out, delete the shape.'}
        </p>
        <p className="field-hint">It’s drawn as outlines, so every file shows it the same with no font needed. Change its nodes, cut it or combine it, and it becomes a plain shape you can no longer type in.</p>
      </div>
    </Section>
  )
}

/** Words that follow a line: where along it, how far off it, and on which side. */
function AlongFields({ along, scale, onAlong }: { along: TextAlong; scale: number; onAlong: (a: TextAlong) => void }) {
  /** Along the words' own way, as the handle has it. */
  const way = (v: number) => (along.flip ? 1 - v : v)
  return (
    <fieldset className="space-y-3" data-text-along="">
      <legend className="field-label mb-1.5">On its path</legend>
      <div className="grid grid-cols-2 gap-2">
        <Amount label="Position (%)" value={way(along.start) * 100} limits={[0, 100]} step={1} onValue={(v) => onAlong({ ...along, start: way(v / 100) })} />
        <Amount label="Distance (px)" value={along.off * scale} limits={TEXT_LIMITS.off} step={1} onValue={(v) => onAlong({ ...along, off: v / scale })} />
      </div>
      <button className="btn w-full" onClick={() => onAlong({ ...along, flip: !along.flip })} title="Put the words on the other side of the path, running the other way: inside a circle instead of round it">
        Flip to the other side
      </button>
      <p className="field-hint">Or drag the round handle on the drawing: along the path to slide them, across it to flip.</p>
    </fieldset>
  )
}

const show = (v: number) => String(Math.round(v * 100) / 100)

/** A number as typed: a half-typed one stays on screen, and only one within its limits is applied. */
function Amount(p: { label: string; value: number; limits: readonly [number, number]; step: number; onValue: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <label className="block space-y-1.5">
      <span className="field-label">{p.label}</span>
      <input
        type="number"
        className="w-full rounded-md border border-rule bg-paper px-2 py-1.5 font-mono text-[13px]"
        min={p.limits[0]}
        max={p.limits[1]}
        step={p.step}
        value={text ?? show(p.value)}
        onChange={(e) => {
          setText(e.target.value)
          const v = Number(e.target.value)
          if (e.target.value.trim() && v >= p.limits[0] && v <= p.limits[1]) p.onValue(v)
        }}
        onBlur={() => setText(null)}
      />
    </label>
  )
}

/** The first text's font, while they pick a place for it. */
const warmFont = () => void import('../lib/textRender').then((m) => m.loadFont(TEXT_DEFAULT.font)).catch(() => {})

/** The Text tool's own panel, before there is a text: what to do, and a way to do it without a click on the drawing. */
export function TextToolFields(p: { onAdd: () => void; note: string | null }) {
  useEffect(warmFont, [])
  return (
    <div className="space-y-3" data-text-tool="">
      <p className="field-hint">Click where the text should start, then type it here. Click text already in the drawing to change it. It takes the Pen and Shape tools’ color, and goes just above the selected shape.</p>
      <button className="btn w-full" onClick={p.onAdd} title="Put text in the middle of the drawing; then move it with Select">
        Add text
      </button>
      <p role="status" className="text-[12.5px] text-accent empty:hidden">
        {p.note}
      </p>
    </div>
  )
}

/** Type on a path's own panel, before there is a text. */
export function TextPathToolFields(p: { note: string | null }) {
  useEffect(warmFont, [])
  return (
    <div className="space-y-3" data-text-path-tool="">
      <p className="field-hint">{TOUCH ? 'Tap' : 'Click'} a line, or the edge of a shape, where the words should start, then type them here. They go round the outside of a shape; flip them to run inside. They follow a copy of the line, so the shape stays as it is, and you can move or delete it after.</p>
      <p role="status" className="text-[12.5px] text-accent empty:hidden" data-text-path-note="">
        {p.note}
      </p>
    </div>
  )
}
