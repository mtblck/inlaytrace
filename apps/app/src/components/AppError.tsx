/**
 * The last line: a part of the app that throws while drawing would otherwise
 * leave a blank page. Parts that load late have their own (onDemand.tsx).
 */
import { Component, type ReactNode } from 'react'
import { forgetImage } from '../lib/session'

export class AppError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error(error)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="mx-auto flex min-h-dvh max-w-[34rem] flex-col justify-center gap-4 px-6 text-ink" data-app-failed="">
        <h1 className="text-[20px] font-semibold">Something went wrong</h1>
        <p className="text-[14px] text-ink-muted" role="alert">
          Inlay hit an error it couldn’t recover from. If your image had been saved in this browser, reloading brings it back with your edits. If the error comes back after a reload, start over: that deletes this tab’s saved image.
        </p>
        <p className="flex flex-wrap gap-3">
          <button className="btn" onClick={() => location.reload()}>
            Reload
          </button>
          <button className="btn" onClick={() => void forgetImage().finally(() => location.reload())}>
            Start over
          </button>
        </p>
      </main>
    )
  }
}
