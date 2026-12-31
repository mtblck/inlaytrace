/** The panel in Trace: what the image is, preparing it and adjusting the trace. With a trace open, the Look step's looks and Fine-tune come first, in place of the type grid. */
import { canSetText, canSmooth, maxTraceEdge } from '../../engine/presets'
import { OWN_COLORS } from '../../lib/colors'
import { canTraceFiner, UPSCALE_BELOW } from '../../lib/image'
import { Controls } from '../Controls'
import { SvgOpened } from '../SvgOpened'
import type { Workspace } from '../../state/useWorkspace'
import { onDemand } from '../onDemand'

const LookStep = onDemand(() => import('../look/LookStep').then((m) => m.LookStep))

export function TraceSection(w: Workspace) {
  const { sizeSearch, cancelSize, pipeline, doc, stats, changeSettings, findSize, applySize, traceInstead, takeSharper, suggest, pickLook, settings, guessed, workMode, picking, setPicking, source, base, trace, prep, docked } = w
  const looks = docked && !!source && !source.svg
  return (
    <div role="group" id="panel-trace" aria-label="Trace options" hidden={!!doc && workMode !== 'trace'}>
      {source?.svg ? (
        <SvgOpened svg={source.svg} onTrace={() => traceInstead()} />
      ) : (
        <>
          {looks && <LookStep {...w} />}
          <Controls
            types={!looks}
            settings={settings}
            onChange={changeSettings}
            onPreset={(id) => pickLook(id)}
            guessed={guessed === settings.preset ? guessed : null}
            suggest={suggest}
            shaded={pipeline.shaded}
            measuredStroke={settings.preset === 'centerline' && settings.strokeWidth === 0 ? (trace?.paths[0]?.stroke ?? null) : null}
            prep={{
              smallImage: !!base && Math.max(base.bitmap.width, base.bitmap.height) < UPSCALE_BELOW,
              finer: !!base && settings.preset !== 'pixel' && settings.preset !== 'lowpoly' && canTraceFiner(base, maxTraceEdge(settings.preset)),
              textPreset: canSetText(settings.preset),
              smoothable: canSmooth(settings.preset),
              blurry: pipeline.blurry,
              smoothed: pipeline.smoothed && canSmooth(settings.preset),
              text: prep.text,
              status: prep.status,
              error: prep.error,
              retry: prep.retry,
              sharper: takeSharper,
              symmetry: { auto: pipeline.symmetric.auto, onAuto: pipeline.symmetric.setAuto },
            }}
            currentBytes={stats?.bytes ?? null}
            sizeRun={sizeSearch.run}
            onFindSize={findSize}
            onApplySize={applySize}
            onCancelSize={cancelSize}
            pickingOwn={picking?.target === OWN_COLORS}
            onPickOwn={() => setPicking((p) => (p?.target === OWN_COLORS ? null : { target: OWN_COLORS }))}
          />
        </>
      )}
    </div>
  )
}
