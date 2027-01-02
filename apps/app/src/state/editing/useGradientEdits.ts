/** The Gradient tool: the selected filled shapes' gradients. */
import { useMemo, useRef, useState } from 'react'
import { checkGradient, meanOf, type Gradient } from '../../lib/svg'
import type { Edits } from '../../lib/doc'
import { ownFill } from '../../lib/shapeStyle'
import { baked, defaultGradient, lineOf } from '../../lib/gradientEdit'
import { pathBounds } from '../../lib/transform'
import type { Selection } from './useSelection'
import type { ShapeEdits } from './useShapeEdits'

export function useGradientEdits(edits: Edits, { selectedIds, selectedPaths }: Selection, editDoc: ShapeEdits['editDoc']) {
  /**
   * The Gradient tool. It works on the selected filled shapes: each one's own
   * gradient (its matrix folded in), or a first one made from its color. A
   * shape's `fill` follows as the gradient's average, the ink it is listed under.
   */
  const fillable = useMemo(() => selectedPaths.filter((p) => !p.stroke), [selectedPaths])
  const selectionGradient = useMemo(() => (fillable[0]?.gradient ? baked(fillable[0].gradient) : null), [fillable])
  const changeGradient = (f: (g: Gradient) => Gradient, key: string) => {
    const ids = new Set(selectedIds)
    editDoc(
      (d) => ({
        ...d,
        paths: d.paths.map((p) => {
          if (!ids.has(p.id) || p.stroke) return p
          const box = pathBounds(p.d)
          const base = p.gradient ? baked(p.gradient) : box ? defaultGradient(box, p.fill) : null
          const gradient = base ? checkGradient(f(base)) : null
          return gradient ? { ...p, gradient, fill: ownFill(meanOf(gradient), edits.inks) } : p
        }),
      }),
      key,
    )
  }
  const removeGradient = () => {
    const ids = new Set(selectedIds)
    editDoc((d) => ({
      ...d,
      paths: d.paths.map((p) => {
        if (!ids.has(p.id) || !p.gradient) return p
        const { gradient: _, ...flat } = p
        return flat
      }),
    }))
  }
  // A drag on the canvas is one undo step: its moves share a key until it ends.
  const [gradientStop, setGradientStop] = useState(0)
  const gradientProps = { gradient: selectionGradient, shapes: fillable.length, onChange: changeGradient, onAdd: () => changeGradient((g) => g, 'gradient-add'), onRemove: removeGradient, picked: gradientStop, onPicked: setGradientStop }
  const gradientSeq = useRef(0)
  const gradientLine = useMemo(() => (selectionGradient ? lineOf(selectionGradient) : null), [selectionGradient])

  return {
    selectionGradient,
    changeGradient,
    gradientProps,
    gradientSeq,
    gradientLine,
  }
}
