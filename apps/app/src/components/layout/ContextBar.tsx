/** The context bar, under the header: the tool in hand and its options, in reach with the panel shut. */
import { PRESETS } from '../../engine/presets'
import { GradientBar } from '../Gradient'
import type { AlignHow } from '../../lib/align'
import { BRUSH_MAX, BRUSH_MIN } from '../../lib/cleanup'
import { ALT } from '../../lib/keys'
import { VIEW_TOOLS } from '../Workspace'
import { Num, ToolFields } from '../ToolBar'
import { IconButton } from '../IconButton'
import { CLEAN_HINT, EDIT_HINT } from '../../lib/hints'
import type { Workspace } from '../../state/useWorkspace'

/** Align, as the context bar's icons: a line for the edge or center, and two bars against it. */
const BAR_ALIGN: [AlignHow, string, string][] = [
  ['left', 'Align left edges', 'M3 2v14M6 5h8v3H6zM6 10h5v3H6z'],
  ['centre', 'Align centers, side to side', 'M9 2v14M4 5h10v3H4zM6 10h6v3H6z'],
  ['right', 'Align right edges', 'M15 2v14M4 5h8v3H4zM7 10h5v3H7z'],
  ['top', 'Align top edges', 'M2 3h14M5 6h3v8H5zM10 6h3v5h-3z'],
  ['middle', 'Align middles, top to bottom', 'M2 9h14M5 4h3v10H5zM10 6h3v6h-3z'],
  ['bottom', 'Align bottom edges', 'M2 15h14M5 4h3v8H5zM10 7h3v5h-3z'],
]

export function ContextBar(w: Workspace) {
  const {
    applyCrop,
    doc,
    viewPicking,
    editTools,
    cleanTools,
    panelShown,
    pickPanel,
    settings,
    tool,
    workMode,
    openRows,
    viewTool,
    axis,
    cleanTool,
    cropDraft,
    setCropDraft,
    brush,
    setBrush,
    source,
    editing,
    selectedIds,
    selectedNodes,
    nodeOp,
    groupSelection,
    ungroupSelection,
    alignSelection,
    deleteSelection,
    gradientProps,
    mirror,
    fillColour,
    setFillColour,
    shape,
    setShape,
    drawStroke,
    setDrawStroke,
    setPenCommand,
    penNodes,
    eraserWidth,
    setEraserWidth,
    mirroring,
  } = w
  const barTool = workMode === 'edit' ? editTools.find((t) => t.id === tool) : workMode === 'clean' ? cleanTools.find((t) => t.id === cleanTool) : VIEW_TOOLS.find((t) => t.id === viewTool)
  const brushLike = workMode === 'clean' && ['brush', 'eraser', 'despeckle', 'heal', 'keep', 'remove'].includes(cleanTool)
  const barHint =
    workMode === 'edit'
      ? EDIT_HINT[tool]
      : workMode === 'clean'
        ? CLEAN_HINT[cleanTool]
        : viewTool === 'move'
          ? 'Drag to move around the image when it is zoomed in.'
          : viewTool === 'zoom'
            ? `Click to zoom in, ${ALT}-click to zoom out.`
            : 'Click the image to pick its color into the swatch.'
  // The options show here while the panel's tool row doesn't: one set on screen, in reach with the panel shut or on another row.
  const barOptions = !(panelShown && openRows[workMode] === 'tool')
  const barSep = <span aria-hidden="true" className="h-5 w-px shrink-0 bg-rule" />
  return (
    <div role="toolbar" aria-label="Tool options" className="hidden h-[42px] shrink-0 items-center gap-3 border-b border-rule bg-paper px-3 text-[13px] lg:flex" data-context-bar={barTool?.id}>
      <span className="flex shrink-0 items-center gap-2 font-medium text-ink">
        {barTool?.icon}
        {barTool?.label}
      </span>
      {barSep}
      {workMode === 'trace' && !source?.svg && (
        <span className="shrink-0 text-ink-muted" data-bar-look="">
          Look: <span className="font-medium text-ink">{PRESETS.find((x) => x.id === settings.preset)?.label ?? settings.preset}</span>
        </span>
      )}
      {viewPicking && <span className="num shrink-0">{fillColour}</span>}
      {barOptions && workMode === 'edit' && tool === 'select' && selectedIds.length > 0 && (
        <>
          <span className="num shrink-0">
            {selectedIds.length} {selectedIds.length === 1 ? 'shape' : 'shapes'}
          </span>
          <div role="group" aria-label="Align selection" className="flex shrink-0 gap-0.5">
            {BAR_ALIGN.map(([how, label, d]) => (
              <IconButton key={how} label={label} onClick={() => alignSelection(how)}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" data-bar-align={how}>
                  <path d={d} />
                </svg>
              </IconButton>
            ))}
          </div>
          {barSep}
          <button className="btn h-8 shrink-0 px-2.5" disabled={selectedIds.length < 2} onClick={groupSelection} data-bar-group="">
            Group
          </button>
          <button className="btn h-8 shrink-0 px-2.5" disabled={!(doc && doc.paths.some((x) => x.group && selectedIds.includes(x.id)))} onClick={ungroupSelection} data-bar-ungroup="">
            Ungroup
          </button>
          <button className="btn h-8 shrink-0 px-2.5" onClick={deleteSelection} data-bar-delete="">
            Delete
          </button>
        </>
      )}
      {barOptions && workMode === 'edit' && tool === 'gradient' && <GradientBar {...gradientProps} onOpenPanel={() => pickPanel('tool')} />}
      {barOptions && workMode === 'edit' && tool !== 'select' && tool !== 'gradient' && (
        <div className="flex min-w-0 items-center gap-2.5" data-bar-fields={tool}>
          <ToolFields
            tool={tool}
            shape={shape}
            onShape={setShape}
            colour={fillColour}
            onColour={setFillColour}
            strokeWidth={drawStroke}
            onStrokeWidth={setDrawStroke}
            eraserWidth={eraserWidth}
            onEraserWidth={setEraserWidth}
            penNodes={penNodes}
            onPenCommand={(kind) => setPenCommand((c) => ({ kind, seq: (c?.seq ?? 0) + 1 }))}
            axis={axis}
            mirroring={mirroring}
            onMirror={mirror}
            nodes={{ shape: !!editing, selected: selectedNodes.length, onDelete: deleteSelection, onOp: (op) => nodeOp(op) }}
          />
        </div>
      )}
      {barOptions && brushLike && (
        <div className="flex shrink-0 items-center gap-2.5" data-bar-brush="">
          <Num id="bar-brush-size" label="Size" value={brush.size} min={BRUSH_MIN} max={BRUSH_MAX} step={1} onChange={(n) => setBrush((b) => ({ ...b, size: Math.round(n) }))} />
          <Num id="bar-brush-hardness" label="Hardness %" value={Math.round(brush.hardness * 100)} min={0} max={100} step={10} onChange={(n) => setBrush((b) => ({ ...b, hardness: n / 100 }))} />
        </div>
      )}
      {barOptions && workMode === 'clean' && cleanTool === 'crop' && cropDraft && (
        <>
          <button className="btn btn-primary h-8 shrink-0 px-2.5" onClick={applyCrop} data-bar-crop="">
            Crop to the box
          </button>
          <button className="btn h-8 shrink-0 px-2.5" onClick={() => setCropDraft(null)}>
            Cancel the box
          </button>
        </>
      )}
      <span className="ml-auto min-w-0 truncate text-ink-muted" data-bar-hint="">
        {barHint}
      </span>
    </div>
  )
}
