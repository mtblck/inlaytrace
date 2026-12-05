/**
 * "Try a sample", the step after: four sample images to pick from, each
 * saying what it shows off and the look it opens on, and the small badge.
 * Shown in place of the drop box's buttons (on the mat) and in the guide's
 * Image step (on paper). Focus moves to its heading as it opens, since the
 * button that opened it is gone; `onBack` should put it back on that button.
 */
import { useEffect, useRef, useState } from 'react'
import { lookOf } from '../lib/guide'
import { BADGE, SAMPLES, type Sample } from '../lib/sample'

export function SamplePicker(props: { onPick: (sample: Sample) => void | Promise<void>; onBack: () => void; tone: 'mat' | 'paper' }) {
  const [opening, setOpening] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const mat = props.tone === 'mat'
  const muted = mat ? 'text-on-mat' : 'text-ink-muted'
  const strong = mat ? 'text-on-mat-strong' : 'text-ink'
  // The cards' labels are light on the mat in either theme: light text on the green grid was hard to read.
  const cardStrong = mat ? 'text-[#1b1b1b]' : 'text-ink'
  const cardMuted = mat ? 'text-[#4a5a53]' : 'text-ink-muted'
  const pick = async (s: Sample) => {
    if (opening) return
    setOpening(s.name)
    try {
      await props.onPick(s)
    } finally {
      setOpening(null)
    }
  }
  return (
    <div data-samples="">
      <h3 ref={heading} tabIndex={-1} className={`font-display outline-none text-[26px] leading-tight sm:text-[30px] ${strong}`}>Pick a sample</h3>
      <p className="sr-only" role="status">
        {opening ? `Opening ${[...SAMPLES, BADGE].find((s) => s.name === opening)?.title}…` : ''}
      </p>
      <p className={`mx-auto mt-2 max-w-md text-[14px] text-balance ${muted}`}>Each one opens on the look that suits it. You can change it after.</p>
      <ul className="mt-5 grid grid-cols-2 gap-3 text-left">
        {SAMPLES.map((s) => (
          <li key={s.name}>
            <button
              className={`group block w-full overflow-hidden rounded-xl border text-left transition-colors disabled:opacity-60 ${mat ? 'border-white/40 bg-[#f4f6f4] hover:border-white' : 'border-rule bg-paper-sunk hover:border-ink'}`}
              onClick={() => void pick(s)}
              disabled={!!opening}
              aria-busy={opening === s.name}
              data-sample={s.name}
            >
              <span className="relative block aspect-[4/3] overflow-hidden">
                <img src={s.thumb} alt="" width={480} height={360} className="size-full object-cover transition-transform group-hover:scale-[1.03]" loading="lazy" decoding="async" />
                {opening === s.name && <span className="absolute inset-0 grid place-items-center bg-black/45 text-[13px] font-medium text-white">Opening…</span>}
              </span>
              <span className="block px-3 pt-2 pb-2.5">
                <span className={`block text-[14px] leading-snug font-semibold ${cardStrong}`}>{s.title}</span>
                <span className={`block text-[12.5px] leading-snug ${cardMuted}`}>{s.shows}</span>
                <span className={`mt-1 block text-[11.5px] tracking-wide uppercase ${cardMuted}`}>{lookOf(s.look).title}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className={`mt-4 flex flex-wrap items-center justify-between gap-2 text-[13.5px] ${muted}`}>
        <button className={`font-medium hover:underline ${strong}`} onClick={props.onBack} disabled={!!opening}>
          ← Back
        </button>
        <span>
          In a hurry?{' '}
          <button className={`font-semibold underline underline-offset-2 hover:no-underline ${strong}`} onClick={() => void pick(BADGE)} disabled={!!opening}>
            {BADGE.title}
          </button>
        </span>
      </div>
    </div>
  )
}
