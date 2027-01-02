/** The panel in Edit: the tool's options, the selection's style, the layers and the colors. */
import { renameGroup, renamePath } from '../../lib/doc'
import { GradientFields } from '../Gradient'
import { BucketFields, ShapesList } from '../Shapes'
import { StyleFields } from '../StyleFields'
import { nodeCount } from '../../lib/pathdata'
import { editsNodes, editsPaths, picksShapes } from '../canvas/types'
import { EditPanel } from '../EditPanel'
import { LineFields } from '../NodeFields'
import { WandFields } from '../WandFields'
import { BuilderFields } from '../CommandFields'
import { PathNodeFields } from '../PathNodeFields'
import { ColorsSection } from './ColorsSection'
import type { Workspace } from '../../state/useWorkspace'
import { DRAW_COLOUR, SELECTION_COLOUR } from '../../lib/colors'
import { shapePath } from '../../lib/draw'
import { canMask, maskedGroups } from '../../lib/mask'
import { WidthFields } from '../WidthFields'
import { textOf } from '../../lib/textShape'
import { TextFields, TextPathToolFields, TextToolFields } from '../TextFields'

/** The eyedropper is armed for the draw color, from the panel or the I key (which colors the selection too). */
const setsDrawColor = (p: { target: string } | null) => p?.target === DRAW_COLOUR || p?.target === SELECTION_COLOUR

export function EditSection(w: Workspace) {
  const {
    pipeline,
    detached,
    cleanable,
    doc,
    listed,
    strokes,
    moveAxis,
    fixInImage,
    tool,
    workMode,
    picking,
    setPicking,
    axis,
    snapping,
    setSnapping,
    hiddenSet,
    lockedSet,
    editingSubs,
    selectIds,
    selectedPaths,
    selectedSet,
    selectedShown,
    selectionBox,
    selectedIds,
    selectedNodes,
    nodeNote,
    select,
    editDoc,
    setBox,
    boxDone,
    nodeOp,
    rotateSelection,
    nodesOfSelection,
    simplifyPreview,
    flagShapes,
    styleSelection,
    groupSelection,
    ungroupSelection,
    breakable,
    alignSelection,
    distributeSelection,
    groupObjects,
    deleteSelection,
    shareEdges,
    setShareEdges,
    objectsNote,
    gradientProps,
    previewCommand,
    doCommand,
    tryCommand,
    again,
    buildRemoves,
    setBuildRemoves,
    buildError,
    shownInks,
    mirror,
    fillColour,
    setFillColour,
    shape,
    onDrawn,
    setShape,
    drawStroke,
    pencil,
    width,
    setDrawStroke,
    setPenCommand,
    penNodes,
    eraserWidth,
    setEraserWidth,
    cutError,
    cutNote,
    cutting,
    wandTolerance,
    setWandTolerance,
    fillError,
    filling,
    mirroring,
    mirrorError,
    onText,
    setText,
    typing,
    typed,
    textNote,
  } = w
  const text = picksShapes(tool) && selectedPaths.length === 1 ? textOf(selectedPaths[0]) : null
  return (
    <div role="group" id="panel-edit" aria-label="Edit options" hidden={!doc || workMode !== 'edit'}>
      {text && <TextFields key={`text-${selectedIds[0]}`} id={selectedIds[0]} text={text} onText={setText} typing={typing === selectedIds[0]} onTyped={typed} note={textNote(selectedIds[0])} />}
      {doc && axis && (
        <EditPanel
          tool={tool}
          toolFields={
            tool === 'wand' ? (
              <WandFields tolerance={wandTolerance} onTolerance={setWandTolerance} />
            ) : tool === 'fill' ? (
              <BucketFields colour={fillColour} onColour={setFillColour} inks={shownInks} busy={filling} error={fillError} />
            ) : tool === 'gradient' ? (
              <GradientFields {...gradientProps} />
            ) : tool === 'builder' ? (
              <BuilderFields remove={buildRemoves} onRemove={setBuildRemoves} error={buildError} />
            ) : tool === 'text' ? (
              <TextToolFields onAdd={() => onText({ x: doc.width / 2, y: doc.height / 2 })} note={textNote(null)} />
            ) : tool === 'textPath' ? (
              <TextPathToolFields note={textNote(null)} />
            ) : tool === 'width' ? (
              <WidthFields width={width} />
            ) : (tool === 'pen' && selectedIds.length) || editsPaths(tool) ? (
              <PathNodeFields tool={tool} shareEdges={shareEdges} onShareEdges={setShareEdges} note={nodeNote} />
            ) : undefined
          }
          draw={{
            pencil: { ...pencil, shareEdges, onShareEdges: setShareEdges },
            shape,
            onShape: setShape,
            strokeWidth: drawStroke,
            onStrokeWidth: setDrawStroke,
            colour: fillColour,
            onColour: setFillColour,
            inks: shownInks,
            onPick: () => setPicking((p) => (setsDrawColor(p) ? null : { target: DRAW_COLOUR })),
            picking: setsDrawColor(picking),
            penNodes,
            onPenCommand: (kind) => setPenCommand((c) => ({ kind, seq: (c?.seq ?? 0) + 1 })),
            onAddShape: () => {
              // A third of the drawing's shorter side, in its middle.
              const r = Math.min(doc.width, doc.height) / 6
              const c = { x: doc.width / 2, y: doc.height / 2 }
              const d = shapePath(shape, { x: c.x - r, y: c.y - r }, { x: c.x + r, y: c.y + r })
              if (d) onDrawn(d, shape.kind === 'line')
            },
          }}
          cut={{ eraserWidth, onEraserWidth: setEraserWidth, error: cutError, note: cutNote, selected: selectedIds.length, busy: cutting }}
          lineFields={editsNodes(tool) && selectedPaths.find((q) => q.id === selectedIds[0])?.stroke ? <LineFields key={selectedIds[0]} nodes={selectedNodes} onCommand={doCommand} onPreview={previewCommand} /> : undefined}
          detached={detached}
          selection={selectedPaths.length ? { key: selectedIds.join(' '), shapes: selectedPaths.length, nodes: editingSubs ? nodeCount(editingSubs) : 0, selectedNodes: editsNodes(tool) ? selectedNodes.length : 0, box: selectionBox, maskable: canMask(doc, selectedIds), masked: !!doc && maskedGroups(doc, selectedSet).length > 0 } : null}
          onDeleteSelection={deleteSelection}
          onGroup={groupSelection}
          onUngroup={ungroupSelection}
          onBreakApart={breakable ? () => void doCommand({ kind: 'apart' }) : undefined}
          onGroupObjects={groupObjects}
          onAlign={alignSelection}
          onDistribute={distributeSelection}
          snapping={snapping}
          onSnapping={setSnapping}
          objectsNote={objectsNote}
          onArrange={(how) => void doCommand({ kind: 'arrange', how })}
          onCombine={(op) => doCommand({ kind: 'combine', op })}
          onPreview={previewCommand}
          onCommand={doCommand}
          tidyPaths={selectedPaths.filter((p) => !p.stroke)}
          grouped={!!doc && doc.paths.some((p) => p.group && selectedIds.includes(p.id))}
          onBox={setBox}
          onBoxDone={boxDone}
          onNodeOp={nodeOp}
          shareEdges={shareEdges}
          onShareEdges={setShareEdges}
          nodeNote={nodeNote}
          selectionNodes={nodesOfSelection}
          simplifyPreview={simplifyPreview}
          onSimplify={(tolerance) => void tryCommand({ kind: 'simplify', tolerance })}
          onRotate={rotateSelection}
          again={again}
          onFixInImage={cleanable ? fixInImage : undefined}
          axis={axis}
          width={doc.width}
          height={doc.height}
          onAxis={moveAxis}
          strokes={strokes}
          detected={pipeline.symmetry}
          mirroring={mirroring}
          mirrorError={mirrorError}
          onMirror={mirror}
        />
      )}
      {doc && picksShapes(tool) && selectedShown.length > 0 && <StyleFields key={selectedIds.join(' ')} paths={selectedShown} defaultStroke={Math.max(1, Math.round(Math.max(doc.width, doc.height) / 200))} onStyle={styleSelection} onCommand={doCommand} onPreview={previewCommand} />}
      {doc && workMode === 'edit' && (
        <ShapesList
          paths={listed}
          hidden={hiddenSet}
          locked={lockedSet}
          selected={selectedSet}
          onSelect={select}
          onFlag={flagShapes}
          onGroup={groupSelection}
          onUngroup={ungroupSelection}
          groups={doc?.groups}
          onSelectIds={selectIds}
          onRename={(what, id, name) => editDoc((d) => (what === 'group' ? renameGroup(d, id, name) : renamePath(d, id, name)))}
        />
      )}
      <ColorsSection {...w} />
    </div>
  )
}
