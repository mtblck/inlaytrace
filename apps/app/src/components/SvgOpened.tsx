import type { Source } from '../lib/image'

/** The Trace tab for an opened SVG: what came in, what didn't, and the way to trace it instead. */
export function SvgOpened({ svg, onTrace }: { svg: NonNullable<Source['svg']>; onTrace: () => void }) {
  const fills = svg.trace.paths.filter((p) => !p.stroke).length
  const strokes = svg.trace.paths.length - fills
  return (
    <section className="space-y-3 border-b border-rule px-5 py-5" data-svg-opened="">
      <h2 className="text-[13.5px] font-medium">An SVG to edit</h2>
      <p className="text-[13px]">
        Opened {fills ? `${fills} ${fills === 1 ? 'shape' : 'shapes'}` : ''}
        {fills && strokes ? ' and ' : ''}
        {strokes ? `${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}` : ''}, ready in Edit mode. Nothing is traced: the SVG’s own paths are the drawing.
      </p>
      {svg.outsideChoice && (
        <p className="text-[12.5px]">
          {svg.outsideChoice === 'delete'
            ? `Left out ${svg.outside === 1 ? 'the shape' : `${svg.outside} shapes`} outside its artboard.`
            : `Grew the artboard to show ${svg.outside === 1 ? 'the shape' : `${svg.outside} shapes`} outside it.`}
        </p>
      )}
      {svg.notes.length > 0 && (
        <div className="text-[12.5px]" role="status">
          <p className="font-medium">Not kept as it was:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {svg.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
      <button className="btn w-full" onClick={onTrace}>
        Trace it as an image instead
      </button>
    </section>
  )
}
