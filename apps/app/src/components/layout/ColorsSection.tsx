/** The drawing's colors: recolor, remove, merge, and a background behind them. */
import { canMerge } from '../../engine/presets'
import { normalizeHex } from '../../lib/svg'
import { NO_INKS, recolorInk, removeInk, restoreInk } from '../../lib/doc'
import { isMask } from '../../lib/mask'
import { Inks } from '../Inks'
import type { Workspace } from '../../state/useWorkspace'

export function ColorsSection(w: Workspace) {
  const { recolorSeq, backgroundSeq, doc, inks, mergeInk, unmergeInk, settings, picking, setPicking, edits, commit, selectedPaths, editInks, selectIds } = w
  if (!doc) return null
  return (
    <Inks
      inks={inks}
      edits={edits.inks}
      // The row lights up while every selected shape is in one color.
      selectedInk={selectedPaths.length && selectedPaths.every((p) => p.fill === selectedPaths[0].fill) ? selectedPaths[0].fill : null}
      onReplace={(hex, to) => {
        const v = normalizeHex(to)
        if (v) editInks((i) => recolorInk(i, hex, v), `recolor-${hex}-${recolorSeq.current}`)
      }}
      onReplaceDone={() => recolorSeq.current++}
      onRemove={(hex) => editInks((i) => removeInk(i, hex))}
      onRestore={(hex) => editInks((i) => restoreInk(i, hex))}
      onRestoreAll={() => editInks(() => NO_INKS)}
      background={edits.background}
      onBackground={(c) => {
        // Adding and removing are each their own undo step; colour
        // changes in one picker session undo together.
        const sweep = c !== null && edits.background !== null
        if (!sweep) backgroundSeq.current++
        commit((e) => ({ ...e, background: c === null ? null : normalizeHex(c) }), sweep ? `background-${backgroundSeq.current}` : null)
      }}
      onBackgroundDone={() => backgroundSeq.current++}
      picking={picking?.target ?? null}
      onPick={(target) => setPicking((p) => (p?.target === target ? null : { target }))}
      merged={canMerge(settings.preset) ? settings.merge : null}
      onMerge={mergeInk}
      onUnmerge={unmergeInk}
      // Keyed by the traced color, so a recolored ink still finds its shapes; hidden and locked ones are left out.
      onSelectInk={(hex, how) => selectIds(doc.paths.filter((p) => p.fill === hex && !isMask(p)).map((p) => p.id), how)}
    />
  )
}
