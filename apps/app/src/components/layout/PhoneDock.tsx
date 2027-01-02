/** A phone's dock along the foot of the screen: in Look and Make the steps, in Image and Edit shapes the step's tools and the step picker. */
import type { ReactNode } from 'react'
import type { Axis } from '../../lib/mirror'
import type { ShapeKind } from '../../lib/draw'
import { Dock, DOCK_ICON, STEP_ICON, type DockChoice, type DockSlot } from '../Dock'
import { AXIS_CHOICES, axisFor, SHAPE_KINDS } from '../toolChoices'
import { STEP_LABEL } from '../../lib/steps'
import type { WorkMode } from '../Workspace'
import type { Workspace } from '../../state/useWorkspace'

/** What the step picker calls each mode. */
const LABELS: Record<WorkMode, string> = { ...STEP_LABEL, edit: 'Edit shapes' }

export function PhoneDock(w: Workspace) {
  const { detached, cleanable, chooseCleanTool, doc, moveAxis, chooseMode, chooseTool, reveal, editTools, cleanTools, tool, workMode, setDockNote, axis, cleanTool, selectedIds, shape, setShape, setExportOpen, panelTop } = w
  /** A slot that holds a few of the rail's tools. */
  const toolSlot = <T extends string>(id: string, label: string, icon: ReactNode, rail: { id: T; label: string; icon: ReactNode; disabled?: string }[], ids: T[], current: T, pick: (t: T) => void): DockSlot => {
    const items = ids.map((i) => rail.find((t) => t.id === i)!).filter(Boolean)
    const mine = (ids as string[]).includes(current)
    return {
      id,
      label: mine && ids.length > 1 ? (items.find((t) => t.id === current)?.label ?? label) : label,
      icon,
      active: mine,
      onSelect: () => pick(items.find((t) => !t.disabled)?.id ?? ids[0]),
      items: ids.length > 1 ? items.map((t) => ({ id: t.id, label: t.label, icon: t.icon, disabled: t.disabled })) : undefined,
      current,
      onItem: (t) => pick(t as T),
    }
  }
  /** Give one tool in a slot a follow-up choice, made right after picking it (Shape's shapes, Mirror's axes). */
  const withChoice = (slot: DockSlot, id: string, then: DockChoice): DockSlot => ({ ...slot, items: slot.items?.map((it) => (it.id === id ? { ...it, then } : it)) })
  const shapeChoice: DockChoice = {
    label: 'Shape',
    items: SHAPE_KINDS.map(([k, label]) => ({ id: k, label, icon: DOCK_ICON[k] })),
    current: shape.kind,
    onItem: (k) => setShape((s) => ({ ...s, kind: k as ShapeKind })),
  }
  const axisChoice: DockChoice = {
    label: 'Axis',
    items: AXIS_CHOICES.map(([o, label]) => ({ id: o, label, icon: DOCK_ICON[o] })),
    current: axis?.orientation,
    onItem: (o) => {
      if (axis && doc) moveAxis(axisFor(o as Axis['orientation'], axis, doc.width, doc.height))
    },
  }
  /** A step as a slot of its own, in Look and Make. */
  const step = (m: WorkMode, icon = STEP_ICON[m], disabled?: string): DockSlot => ({
    step: true,
    id: m,
    label: m === 'edit' ? 'Edit' : LABELS[m],
    icon,
    active: workMode === m,
    disabled,
    onSelect: () => (m === workMode ? panelTop() : chooseMode(m)),
  })
  const dockSlots: [DockSlot, DockSlot, DockSlot, DockSlot] =
    workMode === 'edit'
      ? [
          withChoice(toolSlot('select', 'Select', DOCK_ICON.select, editTools, ['select', 'wand', 'mirror'], tool, chooseTool), 'mirror', axisChoice),
          toolSlot('nodes', 'Direct', DOCK_ICON.nodes, editTools, ['nodes'], tool, chooseTool),
          {
            id: 'combine',
            label: 'Combine',
            icon: DOCK_ICON.combine,
            active: false,
            onSelect: () => {
              if (tool !== 'select') chooseTool('select')
              setDockNote(selectedIds.length ? null : 'Tap a shape to select it, then combine it with others below.')
              reveal('[data-combine]')
            },
          },
          // Draw keeps its name and lists its tools on the first tap: none of them is the obvious one to pick.
          { ...withChoice(toolSlot('draw', 'Draw', DOCK_ICON.draw, editTools, ['pen', 'addNode', 'deleteNode', 'pencil', 'smooth', 'width', 'shape', 'text', 'textPath', 'fill', 'gradient', 'erase', 'scissors', 'knife'], tool, chooseTool), 'shape', shapeChoice), label: 'Draw', listFirst: true },
        ]
      : workMode === 'clean'
        ? [
            toolSlot('crop', 'Crop', DOCK_ICON.crop, cleanTools, ['crop', 'straighten'], cleanTool, chooseCleanTool),
            toolSlot('brush', 'Brush', DOCK_ICON.brush, cleanTools, ['brush', 'fill', 'heal', 'despeckle'], cleanTool, chooseCleanTool),
            toolSlot('erase', 'Erase', DOCK_ICON.erase, cleanTools, ['eraser', 'wand', 'keep', 'remove'], cleanTool, chooseCleanTool),
            { id: 'levels', label: 'Levels', icon: DOCK_ICON.levels, active: false, onSelect: () => reveal('[data-section="levels"]') },
          ]
        : [
            step('clean', undefined, cleanable ? undefined : 'An SVG has no image to clean up'),
            step('trace'),
            step('edit'),
            // Every file type and the size: the export dialog (components/layout/ExportWindow.tsx).
            { id: 'export', label: 'Export', icon: DOCK_ICON.export, active: false, dialog: true, onSelect: () => setExportOpen(true) },
          ]
  const stepped = workMode === 'trace' || workMode === 'sticker'
  return (
    <Dock
      modes={cleanable ? ['clean', 'trace', 'sticker', 'edit'] : ['trace', 'sticker', 'edit']}
      labels={LABELS}
      mode={workMode}
      onMode={chooseMode}
      edited={detached}
      slots={dockSlots}
      center={stepped ? step('sticker') : undefined}
    />
  )
}
