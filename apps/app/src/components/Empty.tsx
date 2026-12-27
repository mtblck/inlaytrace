/** The canvas before there is an image: where to drop one, and the ways in (choose, a sample, the guide). */
import { useEffect, useRef, useState } from 'react'
import type { Sample } from '../lib/sample'
import { SamplePicker } from './SamplePicker'

export function Empty(props: { editFirst: boolean; error: string | null; onChoose: () => void; onSample: (sample: Sample) => Promise<void>; onGuide: () => void }) {
  const [samples, setSamples] = useState(false)
  // Back from the samples puts focus back on the button that opened them.
  const tryButton = useRef<HTMLButtonElement>(null)
  const back = useRef(false)
  useEffect(() => {
    if (!samples && back.current) tryButton.current?.focus()
    back.current = false
  }, [samples])
  return (
    <div className="mat grid flex-1 place-items-center p-4 sm:p-6">
      <div className={`w-full rounded-2xl border-2 border-dashed border-on-mat/45 bg-mat-panel text-center ${samples ? 'max-w-xl px-4 py-6 sm:px-8 sm:py-8' : 'max-w-lg px-6 py-10 sm:px-10 sm:py-14'}`}>
        {samples ? (
          <>
            <SamplePicker
              tone="mat"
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
          </>
        ) : (
          <>
            <h2 className="font-display text-[32px] leading-tight text-on-mat-strong sm:text-[42px]">{props.editFirst ? 'Drop an SVG to edit' : 'Drop an image here'}</h2>
            <p className="mx-auto mt-3 max-w-md text-[14.5px] leading-relaxed text-balance text-on-mat">
              {props.editFirst
                ? 'Or paste one, or choose a file. Its shapes open to edit. A PNG, JPG, WebP, AVIF, HEIC, TIFF, GIF or BMP is traced into shapes first. It never leaves this device: everything runs in your browser.'
                : 'Or paste one, or choose a file. PNG, JPG, WebP, AVIF, HEIC, TIFF, GIF or BMP to trace, or an SVG to edit; several at once to trace them all. It never leaves this device: everything runs in your browser.'}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button className="btn btn-primary h-11 px-5 text-[15px]" onClick={props.onChoose}>
                {props.editFirst ? 'Choose a file' : 'Choose an image'}
              </button>
              <button className="btn h-11 border-on-mat/50 bg-transparent px-5 text-[15px] text-on-mat-strong hover:bg-white/5" ref={tryButton} onClick={() => setSamples(true)}>
                Try a sample
              </button>
            </div>
            {!props.editFirst && (
              <p className="mt-6 border-t border-on-mat/25 pt-5 text-[14px] text-on-mat">
                New to tracing?{' '}
                <button className="font-semibold text-on-mat-strong underline underline-offset-2 hover:no-underline" onClick={props.onGuide} data-guide-me="">
                  Guide me through it
                </button>
                : pick a look by eye, tidy it up, and download.
              </p>
            )}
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
