/** The guided trace, filled in from the workspace. */
import { maxTraceEdge } from '../../engine/presets'
import { canTraceFiner, UPSCALE_BELOW } from '../../lib/image'
import { inksOf } from '../../lib/doc'
import { track } from '../../lib/track'
import { marginLabel } from '../../lib/sticker'
import { Guide } from '../Guide'
import { bestSettings, setGuideSkipped } from '../../lib/guide'
import { fontsUsed, STAGE } from '../controls/Prepare'
import type { Workspace } from '../../state/useWorkspace'

export function GuideWindow(w: Workspace) {
  const {
    viewChosen,
    fileInput,
    session,
    pipeline,
    openSample,
    sampleOpen,
    traced,
    doc,
    size,
    stickerSettings,
    svg,
    stickerInks,
    traceLine,
    firstTrace,
    stats,
    plainSvg,
    exports,
    changeSettings,
    choosePreset,
    pickLook,
    settings,
    presetPicked,
    useCase,
    setUseCase,
    setGuideOpen,
    skipGuide,
    setSkipGuide,
    pending,
    setPending,
    setMode,
    source,
    commit,
    fileBase,
    base,
    trace,
    status,
    prep,
    side,
    stickerBusy,
    stickerError,
  } = w
  return (
    <Guide
      source={source && !source.svg ? source : null}
      name={fileBase}
      loading={!!firstTrace}
      error={session.error ?? (status.kind === 'error' ? status.message : null)}
      onChoose={() => fileInput.current?.click()}
      onSample={openSample}
      sampleLook={sampleOpen?.look ?? null}
      settings={settings}
      presetPicked={presetPicked}
      // An image opened in the guide starts on its best guess with the clean-up steps on:
      // AI upscaling for a small image, and Remove blur (which leaves a sharp image alone).
      onGuideStart={(id) => source && !source.svg && choosePreset(id, { ...bestSettings(Math.max(source.bitmap.width, source.bitmap.height), id, sampleOpen?.settings), recogniseText: false, ...useCase?.settings(id) })}
      useCase={useCase}
      smoothed={pipeline.smoothed}
      smallImage={!!source && Math.max(source.bitmap.width, source.bitmap.height) < UPSCALE_BELOW}
      finer={!base || canTraceFiner(base, maxTraceEdge(settings.preset)) ? 'yes' : Math.max(base.bitmap.width, base.bitmap.height) < UPSCALE_BELOW ? 'small' : 'large'}
      // A job's setup follows the look: picking another card keeps its Tidier specks and so on.
      onPreset={(id) => pickLook(id, useCase?.settings(id))}
      onSettings={changeSettings}
      plainSvg={plainSvg}
      svg={svg}
      working={prep.status ? STAGE[prep.status.stage] : status.kind === 'tracing' ? 'Tracing' : null}
      workingLine={!prep.status && status.kind === 'tracing' ? traceLine : null}
      textFound={prep.text ? (prep.text.length ? `Set as type: ${fontsUsed(prep.text)}.` : 'No text matched a font well enough, so it’s traced.') : null}
      prepError={prep.error}
      stats={stats}
      found={traced && pipeline.tracedWith ? { settings: pipeline.tracedWith, colors: inksOf(traced).length } : null}
      inks={stickerInks}
      sticker={stickerSettings}
      onSticker={(next, key) => commit((e) => ({ ...e, sticker: next }), key ?? null)}
      marginLabel={stickerSettings && doc ? marginLabel(stickerSettings, side, doc.width, size) : ''}
      stickerBusy={stickerBusy}
      stickerError={stickerError}
      onDownload={(kind) => {
        // A finished guided trace: once per image.
        if (source) track('guided', source.name)
        void (kind === 'svg' ? exports.svg() : kind === 'png' ? exports.png(2, 300) : kind === 'pdf' ? exports.pdf() : kind === 'dxf' ? exports.dxf() : exports.layers())
      }}
      downloadError={exports.pngError ?? exports.fileError ?? exports.layersError}
      confirm={pending}
      onConfirm={(yes) => {
        const run = pending?.run
        setPending(null)
        if (yes) run?.()
      }}
      skipNextTime={skipGuide}
      onSkipNextTime={(skip) => {
        setSkipGuide(skip)
        setGuideSkipped(skip)
      }}
      onClose={() => {
        setGuideOpen(false)
        // Guide me, later, starts plain: the job was for the image you came with.
        setUseCase(null)
        // The drawing as chosen, not half hidden behind the original.
        if (trace) {
          viewChosen.current = true
          setMode('vector')
        }
      }}
    />
  )
}
