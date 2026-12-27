/**
 * What shows while there is no trace yet: the image you opened, where the drawing will be, with the
 * tracer's progress over it. Later traces keep the last drawing up instead, under the same pill.
 */
import type { ReactNode } from 'react'

/** The tracer's step, told lightly (lib/traceLines); a screen reader hears the plain word once, not every line. */
export function BusyLabel({ busy, line }: { busy: string; line: string | null }) {
  if (busy !== 'Tracing' || !line) return <>{busy}…</>
  return (
    <>
      <span className="sr-only">Tracing…</span>
      <span aria-hidden="true" data-trace-line="">
        {line}…
      </span>
    </>
  )
}

/** The pill over the middle of the canvas. It never takes the pointer, so work carries on underneath. */
export function BusyPill({ children, busy }: { children: ReactNode; busy: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-4">
      <div key={busy} role="status" className="busy flex items-center gap-2.5 rounded-full border border-rule bg-paper px-4 py-2 text-[13.5px] font-medium text-ink shadow-md" data-busy={busy}>
        <span className="spinner" aria-hidden="true" />
        {children}
      </div>
    </div>
  )
}

type Props = {
  imageUrl: string
  /** The image's own size, for its shape: it's fitted to the canvas as the drawing will be. */
  width: number
  height: number
  /** What it is waiting on ('Tracing', 'Upscaling'…). */
  busy: string
  line: string | null
  /** A step before the trace that failed, so no trace is coming until it is tried again or turned off. */
  error: string | null
  /** How far the trace is, by its steps (null before it starts, or while an AI step runs). */
  step: { n: number; of: number } | null
  /** Stop, and close the image. */
  onCancel: () => void
}

export function FirstTrace({ imageUrl, width, height, busy, line, error, step, onCancel }: Props) {
  return (
    <div className="mat relative min-h-0 flex-1 overflow-hidden" data-first-trace="">
      <div className="absolute inset-8 grid place-items-center" style={{ containerType: 'size' }}>
        <img src={imageUrl} alt="Your image" draggable={false} className="checker shadow-[0_0_0_1px_var(--c-rule)]" style={{ width: `min(100cqw, ${(100 * width) / height}cqh)`, aspectRatio: `${width} / ${height}` }} />
      </div>
      {error ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center p-4">
          <p role="alert" className="max-w-sm rounded-lg border border-rule bg-paper px-4 py-3 text-[13.5px] text-accent shadow-md">
            {error}
          </p>
        </div>
      ) : (
        // Read out by App's own status line, which is on the page before this is: one that arrives with its words in it often isn't read.
        <div aria-hidden="true">
          <BusyPill busy={busy}>
            <BusyLabel busy={busy} line={line} />
            {step && (
              <span className="num text-[12px] font-normal text-ink-muted" data-trace-step={`${step.n}/${step.of}`}>
                {step.n} of {step.of}
              </span>
            )}
          </BusyPill>
        </div>
      )}
      {/* A long first trace can be stopped: nothing is lost, as nothing is traced or edited yet. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 grid place-items-center">
        <button className="btn pointer-events-auto bg-paper shadow-sm" onClick={onCancel} data-trace-cancel="">
          {error ? 'Close the image' : 'Stop and close the image'}
        </button>
      </div>
    </div>
  )
}
