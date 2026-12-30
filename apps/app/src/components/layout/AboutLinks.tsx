/** Docs, Privacy and Source, in new tabs so a trace in progress stays open. `className` sets how it shows and where. */
export function AboutLinks({ className }: { className: string }) {
  return (
    <nav aria-label="About Inlay" className={`${className} shrink-0 items-center gap-4 text-[12px] text-ink-muted`}>
      <a href="/docs/overview/" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
        Docs
      </a>
      <a href="/privacy/" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
        Privacy
      </a>
      <a href="https://github.com/mtblck/inlaytrace" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
        Source
      </a>
    </nav>
  )
}
