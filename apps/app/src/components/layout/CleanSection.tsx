/** The panel in Clean up. */
import { lazy, Suspense } from 'react'
import type { Source } from '../../lib/image'
import { save } from '../../lib/save'
import type { Workspace } from '../../state/useWorkspace'

const CleanPanel = lazy(() => import('../CleanPanel').then((m) => ({ default: m.CleanPanel })))

export function CleanSection(w: Workspace & { source: Source }) {
  const {
    cleanup,
    pipeline,
    cleanupPending,
    editCleanup,
    applyCrop,
    doc,
    inks,
    settings,
    workMode,
    cleanTool,
    cropDraft,
    setCropDraft,
    showOriginal,
    setShowOriginal,
    brush,
    setBrush,
    cleanPick,
    setCleanPick,
    fillSettings,
    setFillSettings,
    wand,
    setWand,
    source,
    fileBase,
    prep,
  } = w
  return (
    <div role="group" id="panel-clean" aria-label="Clean up options" hidden={!doc || workMode !== 'clean'}>
      {workMode === 'clean' && (
        <Suspense fallback={null}>
          <CleanPanel
            source={source}
            ops={cleanup}
            onOps={editCleanup}
            tool={cleanTool}
            draft={cropDraft}
            onDraft={setCropDraft}
            onApplyCrop={applyCrop}
            showOriginal={showOriginal}
            onShowOriginal={setShowOriginal}
            pending={cleanupPending}
            onSave={save}
            fileBase={fileBase}
            brush={brush}
            onBrush={setBrush}
            inks={inks}
            picking={cleanPick}
            onPicking={setCleanPick}
            fill={fillSettings}
            onFill={setFillSettings}
            wand={wand}
            onWand={setWand}
            mask={!settings.removeBackground ? 'off' : prep.mask ? 'ready' : pipeline.pixelsStale ? 'stale' : 'working'}
          />
        </Suspense>
      )}
    </div>
  )
}
