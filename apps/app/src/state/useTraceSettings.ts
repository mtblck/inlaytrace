import { useMemo, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { PresetId, Settings } from '../engine/presets'
import type { Edits } from '../lib/doc'
import { manyColored, type Source } from '../lib/image'
import { kindOf, lookFor, withLook } from '../lib/guide'
import type { useSizeSearch } from './useSizeSearch'

type Args = {
  settings: Settings
  setSettings: Dispatch<SetStateAction<Settings>>
  source: Source | null
  traceSource: Parameters<ReturnType<typeof useSizeSearch>['find']>[2] | null | undefined
  traceText: Parameters<ReturnType<typeof useSizeSearch>['find']>[3]
  sizeSearch: ReturnType<typeof useSizeSearch>
  /** Asks first when shapes are edited (state/useOpening). */
  guard: (message: string, confirm: string, then: () => void) => void
  detached: boolean
  commit: (change: (e: Edits) => Edits) => void
  clearSelection: () => void
  setPicking: (p: null) => void
  presetPicked: boolean
  setPresetPicked: (v: boolean) => void
  ownLook: MutableRefObject<boolean>
  setGuessed: (v: PresetId | null) => void
  /** A use-case page's look for the app's guess (lib/uses), so its look isn't taken for one you picked. */
  jobLook?: (guess: PresetId) => PresetId
  /** Takes the upscaled image's trace, held because the shapes were edited (pipeline/usePrepared). */
  sharper: (() => void) | null
}

/** Changing the trace settings: every change asks before it replaces edited shapes, and re-traces. Looks, merges and the size search go through it. */
export function useTraceSettings(a: Args) {
  const { settings, setSettings, source, traceSource, traceText, sizeSearch, guard, detached, commit, setPicking, presetPicked, setPresetPicked, ownLook, setGuessed } = a
  const cancelSize = sizeSearch.cancel
  /**
   * Trace settings re-trace, which replaces detached shapes. Ask first; on
   * confirm, re-attaching is itself an undoable edit, so Undo brings the
   * edited shapes back.
   */
  const changeSettings = (next: Settings, after?: () => void) =>
    guard('Changing a trace setting re-traces the image and replaces your shape edits. Undo brings them back.', 'Discard edits and re-trace', () => {
      if (detached) {
        commit((e) => ({ ...e, doc: null }))
        a.clearSelection()
      }
      setSettings(next)
      setPicking(null)
      // A size search (or its result) was for the settings before this change.
      cancelSize()
      after?.()
    })

  /** Search for settings that fit the SVG under `kb`: of the image as traced, the prepared copy when an AI step is on. */
  const findSize = (kb: number) => traceSource && void sizeSearch.find(kb, settings, traceSource, traceText)
  const applySize = () => {
    if (!sizeSearch.run?.result) return
    // Only what the search changes, on top of the settings as they are now.
    const { colors, speckle, smoothing } = sizeSearch.run.result.best.settings
    changeSettings({ ...settings, colors, speckle, smoothing })
  }
  /**
   * Fold one traced colour into another. It's a trace setting, so it re-traces
   * (asking first if shapes are edited), and the shared edge disappears; Unmerge
   * in the colour list takes it back.
   */
  const mergeInk = (from: string, into: string) => changeSettings({ ...settings, merge: { ...settings.merge, [from]: into } })
  const unmergeInk = (from: string) => {
    const merge = { ...settings.merge }
    delete merge[from]
    changeSettings({ ...settings, merge })
  }
  const many = useMemo(() => (source ? manyColored(source) : null), [source])
  // Only for an image that opened in a look you had picked for another: a photo is pointed to Poster from any other look, a drawing in many colors to Illustration from Logo.
  const suggest = presetPicked ? null : many === 'photo' && settings.preset !== 'photo' ? ('photo' as const) : many === 'drawing' && settings.preset === 'logo' ? ('illustration' as const) : null

  /** `extra`: settings to set with it, over what a preset keeps (the guided trace's defaults). `after` runs once it is applied, not when the prompt is cancelled. */
  const choosePreset = (id: PresetId, extra: Partial<Settings> = {}, after?: () => void) => {
    setPresetPicked(true)
    changeSettings({ ...withLook(settings, id, source ? kindOf(source) : null), ...extra }, after)
  }
  /** A look you picked yourself, in the panel or the guide, rather than the app's guess. */
  const pickLook = (id: PresetId, extra?: Partial<Settings>, after?: () => void) => {
    ownLook.current = !!source && !source.svg && id !== (a.jobLook ?? ((g: PresetId) => g))(lookFor(source))
    setGuessed(null)
    choosePreset(id, extra, after)
  }

  /** The held upscaled trace: taking it re-traces, which asks first when shapes are edited, like a setting. Ink edits carry over as on any re-trace. */
  const takeSharper = a.sharper
    ? () =>
        guard('Tracing the upscaled image replaces your shape edits. Undo brings them back.', 'Discard edits and re-trace', () => {
          if (detached) {
            commit((e) => ({ ...e, doc: null }))
            a.clearSelection()
          }
          a.sharper?.()
        })
    : null
  return { changeSettings, takeSharper, findSize, applySize, mergeInk, unmergeInk, suggest, choosePreset, pickLook }
}
