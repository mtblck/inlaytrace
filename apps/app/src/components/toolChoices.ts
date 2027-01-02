/** What the Shape and Mirror tools offer, as the panel, a phone's dock and the canvas's own bar name it. */
import type { ShapeKind } from '../lib/draw'
import type { Axis } from '../lib/mirror'

export const SHAPE_KINDS: [ShapeKind, string][] = [
  ['rect', 'Rectangle'],
  ['ellipse', 'Ellipse'],
  ['polygon', 'Polygon'],
  ['line', 'Line'],
]

/** The keys that pick the Shape tool on one of its shapes, as Illustrator's do; a polygon has none there either. */
export const SHAPE_KEYS: Partial<Record<ShapeKind, string>> = { rect: 'M', ellipse: 'L', line: '\\' }

/** The axis after choosing an orientation: centered on the drawing, keeping the side kept where it can. */
export function axisFor(o: Axis['orientation'], axis: Axis, width: number, height: number): Axis {
  return o === 'rotation'
    ? { orientation: 'rotation', cx: width / 2, cy: height / 2, order: 4 }
    : { orientation: o, position: (o === 'vertical' ? width : height) / 2, keep: axis.orientation === 'rotation' ? 'start' : axis.keep }
}

/** Mirror's axis choices, as the panel names them. */
export const AXIS_CHOICES: [Axis['orientation'], string][] = [
  ['vertical', 'Vertical'],
  ['horizontal', 'Horizontal'],
  ['rotation', 'Turn'],
]

/** What Mirror's button will do. */
export function actionLabel(axis: Axis) {
  if (axis.orientation === 'rotation') return `Repeat the top slice ${axis.order} times`
  const v = axis.orientation === 'vertical'
  return `Mirror ${v ? (axis.keep === 'start' ? 'left onto right' : 'right onto left') : axis.keep === 'start' ? 'top onto bottom' : 'bottom onto top'}`
}
