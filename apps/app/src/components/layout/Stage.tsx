/** The canvas, or Clean up's, with what floats over it. */
import type { CSSProperties } from 'react'
import { onDemand } from '../onDemand'
import type { Source } from '../../lib/image'
import { canMask, maskedGroups } from '../../lib/mask'
import { textOf } from '../../lib/textShape'
import { withLine, withPoints } from '../../lib/gradientEdit'
import { addOp } from '../../lib/cleanup'
import { RULER_PX } from '../../lib/rulers'
import { Canvas } from '../Canvas'
import { editsNodes, picksShapes } from '../canvas/types'
import { convert } from '../../lib/exportSize'
import { BusyLabel, BusyPill } from '../Tracing'
import { CanvasFloats } from './CanvasFloats'
import { showsCut, showsEngraving, showsMaterial, showsShading, showsStencil } from '../../make/cards'
import type { Workspace } from '../../state/useWorkspace'

// Clean up is loaded the first time it opens, with the replay it runs.
const CleanCanvas = onDemand(() => import('../CleanUp').then((m) => m.CleanCanvas))
// A phone's bar for the Edit tool in hand.
const ToolBar = onDemand(() => import('../ToolBar').then((m) => m.ToolBar))
// The Engrave card's view of the photo on its material, loaded with the card.
const EngraveStage = onDemand(() => import('../make/EngraveStage').then((m) => m.EngraveStage))
const ShadeStage = onDemand(() => import('../make/ShadeStage').then((m) => m.ShadeStage))
const CutStage = onDemand(() => import('../make/CutStage').then((m) => m.CutStage))
const StencilStage = onDemand(() => import('../make/StencilStage').then((m) => m.StencilStage))
// The right-click menu, loaded the first time it opens.
const SelectionMenu = onDemand(() => import('../SelectionMenu').then((m) => m.SelectionMenu))

export function Stage(w: Workspace & { source: Source }) {
  const {
    cleanup,
    tracedCleanup,
    cleanable,
    editCleanup,
    doc,
    shown,
    size,
    artIds,
    enterNodes,
    onText,
    onTextPath,
    slideText,
    textNote,
    typeIn,
    moveAxis,
    wide,
    traceLine,
    busy,
    onPick,
    screenDropper,
    pickFromScreen,
    docked,
    studio,
    reveal,
    rulersOn,
    tool,
    workMode,
    canvasView,
    picking,
    setPicking,
    axis,
    overlays,
    card,
    mode,
    zoom,
    setZoom,
    setFitScale,
    rulerPref,
    guides,
    setGuides,
    cleanTool,
    cropDraft,
    setCropDraft,
    showOriginal,
    brush,
    setBrush,
    cleanPick,
    setCleanPick,
    fillSettings,
    wand,
    setWand,
    cleanFocus,
    snapping,
    source,
    edits,
    base,
    traceSource,
    prep,
    sticker,
    lockedSet,
    onCanvas,
    editing,
    selectNodes,
    onMarquee,
    onLasso,
    selectedIds,
    selectedNodes,
    select,
    onWand,
    wandTolerance,
    setWandTolerance,
    onDragNode,
    onTransform,
    onAddNode,
    onEditNode,
    nodeNote,
    nodeOp,
    deleteSelection,
    selectionGradient,
    changeGradient,
    gradientSeq,
    gradientLine,
    onDrawn,
    onErase,
    onKnife,
    cutFrom,
    onPencil,
    onWidth,
    width,
    fillAt,
    mirror,
    fillColour,
    setFillColour,
    shape,
    setShape,
    drawStroke,
    pencil,
    setDrawStroke,
    penCommand,
    setPenCommand,
    penNodes,
    setPenNodes,
    eraserWidth,
    setEraserWidth,
    mirroring,
    previewPaths,
    commandPreview,
    previewCommand,
    doCommand,
    dropCopy,
    again,
    menuAt,
    openMenu,
    closeMenu,
    selectedPaths,
    selectedSet,
    breakable,
    groupSelection,
    ungroupSelection,
    buildShapes,
    buildRemoves,
  } = w
  /** A right-click on the canvas in Edit, with Select or Direct select: the menu, on the shape there (selected first) or the selection. */
  const onMenu = (at: { x: number; y: number }, id: string | null) => {
    if (workMode !== 'edit' || !(picksShapes(tool) || editsNodes(tool))) return false
    if (id && !selectedSet.has(id)) select(id)
    else if (!id && !selectedIds.length) return false
    openMenu(at)
    return true
  }
  // With a sticker the drawing's background is left out, of a command's preview too.
  const background = sticker ? new Set(onCanvas.filter((p) => !p.mask && !artIds.has(p.id)).map((p) => p.id)) : null
  return (
    <div className="relative min-h-0 flex-1" data-stage="" data-rulers={rulersOn ? '' : undefined} style={{ '--ruler': rulersOn ? `${RULER_PX}px` : '0px' } as CSSProperties}>
      {picking && (
        <div role="status" className={`absolute ${studio ? 'top-[calc(var(--ruler)+3.75rem)]' : 'top-[calc(var(--ruler)+0.75rem)]'} left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-md border border-rule bg-paper px-3 py-2 text-[13px] shadow-md`} data-picking={picking.target}>
          <span>Click the image to pick a color from the original.</span>
          {screenDropper && (
            <button className="text-ink-muted underline-offset-2 hover:text-ink hover:underline" onClick={pickFromScreen}>
              Pick from screen
            </button>
          )}
          <button className="text-ink-muted underline-offset-2 hover:text-ink hover:underline" onClick={() => setPicking(null)}>
            Cancel
          </button>
        </div>
      )}
      {workMode === 'clean' && cleanable && (
        <CleanCanvas
          source={source}
          ops={cleanup}
          traced={tracedCleanup}
          outline={doc ? { paths: shown, width: doc.width, height: doc.height } : null}
          showOriginal={showOriginal}
          tool={cleanTool}
          draft={cropDraft}
          onDraft={setCropDraft}
          onStraighten={(degrees) => editCleanup(addOp(cleanup, { kind: 'rotate', degrees }))}
          brush={brush}
          onBrush={setBrush}
          onStroke={(op) => editCleanup(addOp(cleanup, op))}
          picking={cleanPick}
          onPick={(hex) => {
            setBrush((b) => ({ ...b, color: hex }))
            setCleanPick(false)
          }}
          fill={fillSettings}
          onFill={(op) => editCleanup(addOp(cleanup, op))}
          wand={wand}
          onWand={setWand}
          mask={prep.mask}
          focus={cleanFocus}
        />
      )}
      {/* Under a material view (Engrave, Laser cut's preview) the trace is out of reach: nothing in it can take focus or a click. */}
      <div className="contents" inert={showsMaterial(w)}>
      <Canvas
        imageUrl={(traceSource ?? source).url}
        paths={background ? (previewPaths ?? onCanvas).filter((p) => !background.has(p.id)) : (previewPaths ?? onCanvas)}
        locked={lockedSet}
        width={doc!.width}
        height={doc!.height}
        mode={mode}
        zoom={zoom}
        naturalWidth={(base ?? source).originalWidth}
        onZoom={setZoom}
        onFitScale={setFitScale}
        tool={tool}
        // A Make card that cuts or draws outlines shows them while it's picked (make/cards.ts), as the Paths overlay, and its thin parts circled.
        overlays={{ ...overlays, paths: overlays.paths || (docked && workMode === 'sticker' && card.preview === 'outlines'), marks: w.thin && w.thin !== 'failed' ? w.thin.spots : null }}
        background={edits.background}
        sticker={sticker}
        selectedIds={commandPreview?.selected ?? selectedIds}
        selectedNodes={selectedNodes}
        onMenu={onMenu}
        onBuild={(ids, remove) => void buildShapes(ids, remove)}
        buildRemoves={buildRemoves}
        axis={axis}
        onSelect={tool === 'wand' ? onWand : select}
        onSelectNodes={selectNodes}
        onMarquee={onMarquee}
        onLasso={onLasso}
        onEnterNodes={(id) => (doc?.paths.some((q) => q.id === id && textOf(q)) ? typeIn(id) : enterNodes(id))}
        onDragNode={onDragNode}
        snapping={snapping}
        groups={doc?.groups}
        onTransform={(m, phase, copy) => (copy ? void dropCopy(m) : onTransform(m, phase))}
        onAddNode={onAddNode}
        picking={!!picking}
        onPick={onPick}
        view={wide ? canvasView : null}
        viewTouch={workMode === 'edit'}
        gradient={{
          line: gradientLine,
          radial: selectionGradient?.type === 'radial',
          along: selectionGradient?.type === 'along',
          path: selectionGradient?.type === 'along' ? selectionGradient.points.map(([x, y]) => ({ x, y })) : null,
          onLine: (a, b) => changeGradient((g) => withLine(g, a, b), `gradient-line-${gradientSeq.current}`),
          // Tidied to within a third of a screen pixel: smooth at any zoom, and never more points than it needs.
          onPath: (points, unit) => changeGradient((g) => withPoints(g, points, unit / 3), `gradient-line-${gradientSeq.current}`),
          onDone: () => gradientSeq.current++,
        }}
        onFill={(at) => void fillAt(at)}
        onAxis={moveAxis}
        onWidth={onWidth}
        onSlideText={slideText}
        draw={{ shape, colour: fillColour, strokeWidth: drawStroke, onDrawn, onText, onTextPath, onEditNode, cutFrom, onPencil, eraserWidth, onErase, onKnife, penCommand, onPenNodes: setPenNodes }}
        rulers={rulersOn ? { guides, onGuides: setGuides, hideGuides: !rulerPref.guides, per: rulerPref.unit === 'px' || !doc ? 1 : convert(size.width, size.unit, rulerPref.unit) / doc.width } : null}
      />
      </div>
      {showsEngraving(w) && <EngraveStage {...w} />}
      {showsShading(w) && <ShadeStage {...w} />}
      {showsCut(w) && <CutStage {...w} />}
      {showsStencil(w) && <StencilStage {...w} />}
      {studio && <CanvasFloats {...w} />}
      {menuAt && workMode === 'edit' && selectedPaths.length > 0 && (
        <SelectionMenu
          at={menuAt}
          paths={selectedPaths}
          breakable={breakable}
          maskable={canMask(doc, selectedIds)}
          masked={!!doc && maskedGroups(doc, selectedSet).length > 0}
          grouped={!!doc && doc.paths.some((p) => p.group && selectedSet.has(p.id))}
          onClose={closeMenu}
          onPreview={previewCommand}
          onCommand={doCommand}
          onGroup={groupSelection}
          onUngroup={ungroupSelection}
          onEditNodes={enterNodes}
          again={again}
          nodes={editsNodes(tool) ? selectedNodes : undefined}
          onDeleteNodes={editsNodes(tool) && editing && selectedNodes.length ? deleteSelection : undefined}
        />
      )}
      {busy && (
        <BusyPill busy={busy}>
          <BusyLabel busy={busy} line={traceLine} />
        </BusyPill>
      )}
      {/* A phone's Edit tool settings, along the foot of the canvas so they show with the panel tucked away. */}
      {docked && !wide && workMode === 'edit' && (
        <ToolBar
          tool={tool}
          shape={shape}
          onShape={setShape}
          colour={fillColour}
          onColour={setFillColour}
          smoothness={pencil.smoothness}
          onSmoothness={pencil.setSmoothness}
          strength={pencil.strength}
          onStrength={pencil.setStrength}
          smoothNote={pencil.error ?? pencil.note}
          width={width}
          textNote={textNote(null)}
          strokeWidth={drawStroke}
          onStrokeWidth={setDrawStroke}
          eraserWidth={eraserWidth}
          onEraserWidth={setEraserWidth}
          wandTolerance={wandTolerance}
          onWandTolerance={setWandTolerance}
          penNodes={penNodes}
          onPenCommand={(kind) => setPenCommand((c) => ({ kind, seq: (c?.seq ?? 0) + 1 }))}
          axis={axis}
          mirroring={mirroring}
          onMirror={mirror}
          onMore={() => reveal('#panel-edit')}
          nodes={{ shape: !!editing, note: nodeNote, selected: selectedNodes.length, onDelete: deleteSelection, onOp: (op) => nodeOp(op) }}
        />
      )}
    </div>
  )
}
