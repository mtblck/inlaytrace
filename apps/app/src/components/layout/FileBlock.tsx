/** The image: its name (click to rename), size, Replace and Start over. In the header's menu on a wide screen, at the top of a phone's panel. */
import { FileName } from '../FileName'
import type { Workspace } from '../../state/useWorkspace'

export function FileBlock(w: Workspace) {
  const { fileInput, session, startOver, source, fileBase, trace } = w
  return (
    <>
      {source && (
        <div className="border-b border-rule px-5 py-3">
          <FileName name={fileBase} original={source.name} onRename={session.rename} />
          <div className="truncate text-[13px] text-ink-muted tabular-nums" data-image-info="">
            {source.originalWidth} × {source.originalHeight}
            {trace && trace.width > source.originalWidth && `, upscaled ${Math.round((trace.width / source.originalWidth) * 10) / 10}× to trace`}
            {trace && trace.width < source.originalWidth && `, traced at ${trace.width} × ${trace.height}`}
          </div>
          <div className="mt-2.5 flex gap-1.5">
            {!w.imageSet.active && (
              <button className="btn btn-primary" onClick={() => fileInput.current?.click()}>
                Replace
              </button>
            )}
            {!source.svg && (
              <button className="btn" onClick={() => w.imageSet.pickImages()} title="Trace several images, each in its own look, and download them together" data-add-images="">
                Add images
              </button>
            )}
            <button className="btn" onClick={startOver} title="Clear this image and your edits, here and from this browser’s storage">
              Start over
            </button>
          </div>
        </div>
      )}
      {source && session.note && (
        <p className="border-b border-rule px-5 py-2 text-[12px] text-ink-faint" data-session={session.note}>
          {session.note === 'unsaved'
            ? 'This browser didn’t keep your image, so a reload starts empty. Download your work before you leave.'
            : `${session.note === 'restored' ? 'Restored from your last visit. ' : ''}Your image and edits are kept in this browser only, so a reload doesn’t lose them.`}
        </p>
      )}
    </>
  )
}
