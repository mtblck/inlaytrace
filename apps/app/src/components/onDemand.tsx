/**
 * Parts of the page that load when they are first needed, so the first visit
 * downloads less: `const ExportDialog = onDemand(() => import('./ExportDialog').then((m) => m.ExportDialog))`.
 *
 * `loadParts()` fetches them all ahead of time, once there is an image to work
 * on. A part that has arrived draws at once, like any component. Offline they
 * come from the service worker, which keeps every file of the app.
 */
import { createPortal } from 'react-dom'
import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'

/** Code that didn't arrive: no connection, or the app was updated since this page opened. */
class LoadError extends Error {}

const parts: (() => Promise<unknown>)[] = []

/** Fetch every part now. One that fails is tried again when it is needed. */
export function loadParts() {
  for (const load of parts) void load().catch(() => {})
}

/** Says a part didn't load. Any other error is a bug in the part, and goes on up. */
class Boundary extends Component<{ children: ReactNode; inSvg?: boolean }, { error: unknown }> {
  state = { error: null }
  static getDerivedStateFromError(error: unknown) {
    return { error }
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (!((error as unknown) instanceof LoadError)) throw error
    const note = (
      <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-rule bg-accent-dim px-5 py-4 text-[13.5px] text-ink" data-part-failed="">
        <p>Part of the app didn’t load. Your work is saved in this browser: check your connection, then reload.</p>
        <button className="btn" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    )
    // HTML put inside an <svg> never shows: over the page instead.
    return this.props.inSvg ? createPortal(<div className="fixed inset-x-0 top-0 z-50 bg-paper">{note}</div>, document.body) : note
  }
}

/** `inSvg`: a part drawn inside an <svg>. */
export function onDemand<P extends object>(load: () => Promise<ComponentType<P>>, o: { inSvg?: boolean } = {}) {
  let ready: ComponentType<P> | null = null
  let loading: Promise<ComponentType<P>> | null = null
  const get = () =>
    (loading ??= load().then(
      (part) => (ready = part),
      (cause) => {
        loading = null
        throw new LoadError('Part of the app didn’t load', { cause })
      },
    ))
  parts.push(get)
  return function OnDemand(props: P) {
    // Kept for as long as it is on the page: a part that changed component would lose its state.
    const [Part] = useState<ComponentType<P>>(() => ready ?? (lazy(async () => ({ default: await get() })) as unknown as ComponentType<P>))
    return (
      <Boundary inSvg={o.inSvg}>
        <Suspense fallback={null}>
          <Part {...props} />
        </Suspense>
      </Boundary>
    )
  }
}
