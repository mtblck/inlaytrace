/**
 * The last line: a part of the app that throws while drawing would otherwise
 * leave a blank page. Parts that load late have their own (onDemand.tsx).
 */
import { Component, type ReactNode } from 'react'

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
      <main className="mx-auto flex min-h-dvh max-w-[34rem] flex-col justify-center gap-4 px-6 text-ink" role="alert" data-app-failed="">
        <h1 className="text-[20px] font-semibold">Something went wrong</h1>
        <p className="text-[14px] text-ink-muted">Inlay hit an error it couldn’t recover from. Your image and edits are kept in this browser, so reloading should bring them back.</p>
        <p>
          <button className="btn" onClick={() => location.reload()}>
            Reload
          </button>
        </p>
      </main>
    )
  }
}
