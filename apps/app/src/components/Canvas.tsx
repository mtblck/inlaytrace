import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { RAIL_ROOM, useWide } from './Workspace'
import { CUT_COLOR } from '../lib/doc'
import { parsePath, type Pt, type Subpath } from '../lib/pathdata'
import { angleAt, HANDLE_SET, handlePoint, pathBounds, transformShape, union, type Affine } from '../lib/transform'
import { DrawLayer } from './DrawLayer'
import { effective } from '../lib/zoom'
import { useZoomGestures } from './canvas/useZoomGestures'
import { AxisOverlay, HIT_PX, HitPath, OutlinePath, SelectedOutline, ThinMarks, VectorPath } from './canvas/parts'
import { RULER_PX } from '../lib/rulers'
import { Rulers } from './Rulers'
import type { Props } from './canvas/types'
import { AimLayer } from './canvas/AimLayer'
import { GradientLayer } from './canvas/GradientLayer'
import { NodeLayer, NODE_PX } from './canvas/NodeLayer'
import { useCanvasDrag } from './canvas/useCanvasDrag'
export type { Overlays, SelectMode, ShownPath, Tool, ViewMode } from './canvas/types'

/** A fingertip's reach around a node or handle: about 40 px across, near the 44 px touch-target guideline. */
const TOUCH_HIT_PX = 20
/** Whether the main pointer is a finger, so nodes and handles take a bigger reach. */
const coarsePointer = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
/** Bounding-box handles: a square this size on screen. */
const BOX_PX = 8
/** How far above the box the rotate handle sits, on screen. */
const ROTATE_PX = 22
const CURSORS: Record<string, string> = { '-1-1': 'nwse-resize', '11': 'nwse-resize', '1-1': 'nesw-resize', '-11': 'nesw-resize', '0-1': 'ns-resize', '01': 'ns-resize', '-10': 'ew-resize', '10': 'ew-resize' }
/** Beyond this many nodes the overlay is skipped: drawing them costs seconds and shows nothing legible. */
export const MAX_OVERLAY_NODES = 20_000

/**
 * The work surface. Everything is drawn into one box so the split, the
 * difference blend and every overlay line up to the pixel:
 *
 *   raster image  →  the vector (clipped for Split, blended for Difference)
 *                 →  one overlay SVG, never clipped or blended
 *
 * The overlay carries everything interactive: invisible hit shapes for
 * selection, path outlines, nodes, the selected path's handles and the mirror
 * axis. Keeping interaction off the vector layer means clicking a shape works on
 * both sides of the split, and the export never contains editor furniture.
 */
export function Canvas(props: Props) {
  const { width, height, mode, zoom, tool, overlays } = props
  const matRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<SVGSVGElement>(null)
  const [fit, setFit] = useState({ w: 0, h: 0 })
  // How far a sticker's backing reaches past the drawing, each way (the larger side), in SVG units.
  const stickerBox = props.sticker?.box
  const reach = stickerBox ? { x: Math.max(0, -stickerBox.x, stickerBox.x + stickerBox.width - width), y: Math.max(0, -stickerBox.y, stickerBox.y + stickerBox.height - height) } : { x: 0, y: 0 }
  const [view, setView] = useState({ w: 0, h: 0 })
  const [split, setSplit] = useState(50)

  const wide = useWide()
  useLayoutEffect(() => {
    const mat = matRef.current
    if (!mat) return
    const measure = () => {
      const pad = 32
      const availW = Math.max(0, mat.clientWidth - (wide ? RAIL_ROOM : pad) * 2)
      const availH = Math.max(0, mat.clientHeight - pad * 2)
      // A sticker's backing reaches past the drawing: fit both, the drawing centred.
      const scale = Math.min(availW / (width + 2 * reach.x), availH / (height + 2 * reach.y))
      setFit({ w: Math.floor(width * scale), h: Math.floor(height * scale) })
      setView({ w: mat.clientWidth, h: mat.clientHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(mat)
    return () => ro.disconnect()
  }, [width, height, reach.x, reach.y, wide])

  const fitScale = fit.w > 0 && props.naturalWidth > 0 ? fit.w / props.naturalWidth : 1
  const scale = effective(zoom, fitScale)
  const w = fit.w > 0 ? Math.round(props.naturalWidth * scale) : 0
  const h = width > 0 ? Math.round((w * height) / width) : 0
  // Zoomed past fit, the sheet can be panned until any edge reaches the middle
  // of the window, so zooming around a point near an edge keeps that point
  // under the cursor instead of snapping to the edge. At fit or below it is
  // simply centred.
  const zoomedIn = scale > fitScale * 1.001
  const stickerPadX = width > 0 ? Math.ceil((reach.x * w) / width) : 0
  const stickerPadY = height > 0 ? Math.ceil((reach.y * h) / height) : 0
  const padX = zoomedIn ? Math.max(32 + stickerPadX, Math.round(view.w / 2)) : 32 + stickerPadX
  const padY = zoomedIn ? Math.max(32 + stickerPadY, Math.round(view.h / 2)) : 32 + stickerPadY
  // SVG units per screen pixel.
  const unit = w > 0 ? width / w : 1

  /** The rulers' own measuring of where the sheet is, called after a zoom has settled its scroll and on every scroll. */
  const rulersMeasure = useRef<(() => void) | null>(null)
  /** The rulers and guides, whose wheel, pinch and zoom keys count as the canvas's. */
  const rulersRef = useRef<HTMLDivElement>(null)

  const { onFitScale } = props
  useLayoutEffect(() => {
    if (fit.w > 0) onFitScale(fitScale)
  }, [fit.w, fitScale, onFitScale])

  // ---- Zoom around a point (canvas/useZoomGestures) ----------------------------
  const sheetRef = useRef<HTMLDivElement>(null)
  const live = useRef({ scale, fitScale, onZoom: props.onZoom, view: props.view ?? null })
  live.current = { scale, fitScale, onZoom: props.onZoom, view: props.picking ? null : (props.view ?? null) }
  /** Whether a finger held still goes through as a press (not with Fill or the eyedropper, which act on a tap). */
  const holdPasses = useRef<() => boolean>(() => true)
  holdPasses.current = () => !props.picking && tool !== 'fill'
  /** Whether a finger sliding from `at` drags something there (see the touch handling below) rather than panning. */
  const touchDrags = useRef<(at: EventTarget | null) => boolean>(() => false)
  touchDrags.current = (at) => {
    if (!(at instanceof Element)) return false
    if ((tool === 'pen' || tool === 'shape' || tool === 'erase' || tool === 'knife') && props.draw && !props.picking) return true
    if (props.picking || tool === 'fill') return false
    if (tool === 'gradient') return true
    if (at.closest('[role="slider"], [data-overlay="axis"]')) return true
    if (tool === 'select') return !!at.closest('[data-rotate-handle], [data-box-handle]') || selectedSet.has((at as SVGElement).dataset?.pathId ?? '')
    if (tool === 'nodes') return !!at.closest('[data-selected]') && !at.hasAttribute('data-outline-hit')
    return false
  }
  const { pointer } = useZoomGestures({ matRef, sheetRef, rulersRef, rulersMeasure, live, holdPasses, touchDrags, w, h, scale })

  /** Screen → SVG coordinates, through the overlay's own transform, so zoom and scroll never matter. */
  const toSvg = useCallback((e: { clientX: number; clientY: number }): Pt | null => {
    const svg = overlayRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }, [])

  const selectedSet = useMemo(() => new Set(props.selectedIds), [props.selectedIds])
  // A move, scale or rotation in progress is drawn here, and reaches the drawing (and the rest of the app)
  // only when it ends: updating the whole workspace at every step was slow on a large drawing.
  const [preview, setPreview] = useState<Affine | null>(null)
  const paths = useMemo(() => (preview ? props.paths.map((p) => (selectedSet.has(p.id) ? { ...p, ...transformShape(p, preview) } : p)) : props.paths), [preview, props.paths, selectedSet])
  const selectedPaths = useMemo(() => paths.filter((p) => selectedSet.has(p.id)), [paths, selectedSet])
  // The Nodes tool edits one shape at a time.
  const selected = tool === 'nodes' ? (selectedPaths.find((p) => p.id === props.selectedIds[0]) ?? null) : null
  const box = useMemo(() => (tool === 'select' && selectedPaths.length ? union(selectedPaths.map((p) => pathBounds(p.d))) : null), [tool, selectedPaths])
  const selectedSubs = useMemo<Subpath[]>(() => (selected ? parsePath(selected.d) : []), [selected])
  const hit = useMemo(() => (coarsePointer() ? TOUCH_HIT_PX : HIT_PX), [])
  // Nodes per path, cached by path data: during a drag only one path changes,
  // so only that one is parsed again.
  const nodeCache = useRef(new Map<string, Pt[]>())
  const allNodes = useMemo(() => {
    if (!overlays.nodes) return null
    const prev = nodeCache.current
    const next = new Map<string, Pt[]>()
    const pts: Pt[] = []
    for (const p of paths) {
      let n = next.get(p.d) ?? prev.get(p.d)
      if (!n) n = parsePath(p.d).flatMap((s) => s.nodes.map(({ x, y }) => ({ x, y })))
      next.set(p.d, n)
      for (const q of n) pts.push(q)
    }
    nodeCache.current = next
    return pts
  }, [overlays.nodes, paths])
  // Every node as one path of squares: one element instead of tens of thousands.
  const nodeOverlay = useMemo(() => {
    if (!allNodes || allNodes.length > MAX_OVERLAY_NODES) return null
    const s = NODE_PX * unit
    const r = (n: number) => Math.round(n * 100) / 100
    return allNodes.map((n) => `M${r(n.x - s / 2)} ${r(n.y - s / 2)}h${r(s)}v${r(s)}h${r(-s)}z`).join('')
  }, [allNodes, unit])
  const { marquee, snapAt, onMove, onUp, startDrag, grabNode, startMarquee, onShapeDown, onShapeDouble } = useCanvasDrag(props, { tool, width, height, unit, toSvg, sheetRef, setSplit, selectedSet, selectedSubs, setPreview })

  const onSplitKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2
    if (e.key === 'ArrowLeft') setSplit((s) => Math.max(0, s - step))
    else if (e.key === 'ArrowRight') setSplit((s) => Math.min(100, s + step))
    else if (e.key === 'Home') setSplit(0)
    else if (e.key === 'End') setSplit(100)
    else return
    e.preventDefault()
  }

  const aiming = props.picking || tool === 'fill'

  const vectorBox = `0 0 ${width} ${height}`

  return (
    <>
      <div
        ref={matRef}
        className="mat absolute inset-0 touch-none overflow-auto select-none [-webkit-touch-callout:none]"
        // With rulers, the canvas starts past them, so they never cover the drawing.
        style={props.rulers ? { top: RULER_PX, left: RULER_PX } : undefined}
        data-zoom={Math.round(scale * 1000) / 1000}
        data-view={props.picking ? undefined : (props.view ?? undefined)}
        onPointerMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
        onPointerLeave={() => (pointer.current = null)}
      >
        {/* Sized to the sheet plus padding, never smaller than the window, so a
            zoomed sheet scrolls in both directions and a fitted one stays centred. */}
        <div
          className="grid min-h-full min-w-full place-items-center"
          style={{ width: w + 2 * padX, height: h + 2 * padY, padding: `${padY}px ${padX}px` }}
          // A marquee can start in the margin round the image, which matters when a
          // background shape covers the whole canvas.
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && (tool === 'select' || tool === 'nodes')) startMarquee(e, null)
          }}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <div
            ref={sheetRef}
            // A sticker sits on the mat: no checks or sheet edge round it, as its backing reaches past them.
            className={`relative select-none ${props.sticker && mode === 'vector' ? '' : 'checker shadow-[0_0_0_1px_var(--c-rule)]'}`}
            // Touches never scroll or zoom the page here: the mat sorts taps, drags, pans and pinches itself.
            style={{ width: w, height: h }}
          >
            {mode !== 'vector' && (
              <img
                src={props.imageUrl}
                alt="Original image"
                draggable={false}
                className="absolute inset-0 h-full w-full"
                style={{ imageRendering: scale >= 3 ? 'pixelated' : undefined }}
              />
            )}

            {/* The vector, exactly as it will be exported. */}
            <svg
              className="absolute inset-0 h-full w-full"
              viewBox={vectorBox}
              preserveAspectRatio="none"
              role="img"
              aria-label="Traced SVG"
              style={{
                clipPath: mode === 'split' ? `inset(0 0 0 ${split}%)` : undefined,
                mixBlendMode: mode === 'difference' ? 'difference' : undefined,
                pointerEvents: 'none',
                // A sticker's backing reaches past the sheet.
                overflow: props.sticker ? 'visible' : undefined,
              }}
            >
              {props.sticker && <path d={props.sticker.backing} fill={props.sticker.fill} data-sticker="" />}
              {props.background && <rect width={width} height={height} fill={props.background} data-background="" />}
              {paths.map((p) => (
                <VectorPath key={p.id} id={p.id} d={p.d} fill={p.fill} stroke={p.stroke} gradient={p.gradient} opacity={p.opacity} />
              ))}
              {props.sticker?.cut && <path d={props.sticker.cut} fill="none" stroke={props.sticker.cutColor ?? CUT_COLOR} strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" data-cut-line="" />}
            </svg>

            {/* Everything interactive or editorial. Never exported. */}
            <svg
              ref={overlayRef}
              className="absolute inset-0 h-full w-full"
              viewBox={vectorBox}
              preserveAspectRatio="none"
              onPointerDown={(e) => {
                // Empty canvas: a drag draws a marquee, a click clears the selection.
                if ((tool === 'select' || tool === 'nodes') && e.target === e.currentTarget) startMarquee(e, null)
              }}
            >
              {tool !== 'mirror' &&
                paths.map((p) => !props.locked?.has(p.id) && <HitPath key={p.id} id={p.id} d={p.d} stroke={p.stroke} unit={p.stroke ? unit : 1} movable={tool === 'select' && selectedSet.has(p.id)} onDown={onShapeDown} onDouble={onShapeDouble} />)}

              {overlays.paths && (
                <g fill="none" stroke={overlays.pathColor} strokeWidth={1} pointerEvents="none" data-outlines="">
                  {paths.map((p) => (
                    <OutlinePath key={p.id} d={p.d} />
                  ))}
                </g>
              )}

              {overlays.marks && <ThinMarks marks={overlays.marks} />}

              {nodeOverlay !== null && (
                <path d={nodeOverlay} fill={overlays.nodeColor} opacity={0.9} pointerEvents="none" data-overlay="nodes" data-count={allNodes!.length} />
              )}

              {selected && <NodeLayer selected={selected} selectedSubs={selectedSubs} selectedNodes={props.selectedNodes} unit={unit} hit={hit} onShapeDown={onShapeDown} onAddNode={props.onAddNode} toSvg={toSvg} grabNode={grabNode} />}

              {/* Any other tool (and the Nodes tool's further shapes): the selection's outlines alone, so a
                  shape picked in the Shapes list always shows on the drawing. */}
              {!box && selectedPaths.length > 0 && (
                <g data-selection-outline={selectedPaths.length} pointerEvents="none">
                  {selectedPaths.map((p) => (p === selected ? null : <SelectedOutline key={p.id} d={p.d} />))}
                </g>
              )}

              {tool === 'gradient' && props.gradient && !props.picking && <GradientLayer gradient={props.gradient} unit={unit} toSvg={toSvg} onSelect={props.onSelect} />}

              {box && (
                <g data-selection-box={props.selectedIds.length}>
                  {selectedPaths.length > 1 &&
                    selectedPaths.map((p) => <SelectedOutline key={p.id} d={p.d} />)}
                  {selectedPaths.length === 1 && <SelectedOutline d={selectedPaths[0].d} />}
                  <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="var(--c-accent)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  {(() => {
                    const top = handlePoint(box, { h: 0, v: -1 })
                    const knob = { x: top.x, y: top.y - ROTATE_PX * unit }
                    const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
                    return (
                      <g>
                        <line x1={top.x} y1={top.y} x2={knob.x} y2={knob.y} stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                        <circle
                          cx={knob.x}
                          cy={knob.y}
                          r={(BOX_PX / 2 + 1) * unit}
                          fill="var(--c-paper)"
                          stroke="var(--c-accent)"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                          data-rotate-handle=""
                          style={{ cursor: 'grab' }}
                          onPointerDown={(e) => {
                            const p = toSvg(e)
                            if (p) startDrag(e, { kind: 'rotate', centre, start: angleAt(centre, p), from: { x: e.clientX, y: e.clientY }, moved: false, last: null })
                          }}
                        />
                      </g>
                    )
                  })()}
                  {HANDLE_SET.map((k) => {
                    const at = handlePoint(box, k)
                    const s = BOX_PX * unit
                    return (
                      <rect
                        key={`${k.h}${k.v}`}
                        x={at.x - s / 2}
                        y={at.y - s / 2}
                        width={s}
                        height={s}
                        fill="var(--c-paper)"
                        stroke="var(--c-accent)"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        data-box-handle={`${k.h},${k.v}`}
                        style={{ cursor: CURSORS[`${k.h}${k.v}`] }}
                        onPointerDown={(e) => {
                          const p = toSvg(e)
                          if (p) startDrag(e, { kind: 'scale', handle: k, box, grab: { x: at.x - p.x, y: at.y - p.y }, from: { x: e.clientX, y: e.clientY }, moved: false, last: null })
                        }}
                      />
                    )
                  })}
                </g>
              )}

              {snapAt && <circle cx={snapAt.x} cy={snapAt.y} r={6 * unit} fill="none" stroke="var(--c-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" data-snap-at="" />}
              {marquee && (
                <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="var(--c-accent-dim)" stroke="var(--c-accent)" strokeWidth={1} strokeDasharray={marquee.contain ? undefined : '3 3'} vectorEffect="non-scaling-stroke" pointerEvents="none" data-marquee={marquee.contain ? 'contain' : 'touch'} />
              )}

              {tool === 'mirror' && props.axis && <AxisOverlay axis={props.axis} width={width} height={height} unit={unit} onGrab={(e) => startDrag(e, { kind: 'axis' })} />}

              {aiming && <AimLayer picking={!!props.picking} width={width} height={height} unit={unit} toSvg={toSvg} onPick={props.onPick} onFill={props.onFill} />}
              {(tool === 'pen' || tool === 'shape' || tool === 'erase' || tool === 'knife') && !props.picking && props.draw && (
                <DrawLayer tool={tool} width={width} height={height} unit={unit} toSvg={toSvg} {...props.draw} />
              )}
            </svg>

            {allNodes && allNodes.length > MAX_OVERLAY_NODES && (
              <p className="absolute bottom-2 left-2 rounded bg-paper/90 px-2 py-1 text-[12px] text-ink-muted shadow-sm" role="status">
                {allNodes.length.toLocaleString()} nodes is too many to draw. Select a shape to see its own.
              </p>
            )}

            {mode === 'split' && (
              <div
                role="slider"
                tabIndex={0}
                aria-label="Comparison split. Left is the original, right is the SVG."
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(split)}
                onKeyDown={onSplitKey}
                onPointerDown={(e) => startDrag(e, { kind: 'split' })}
                className="group absolute top-0 bottom-0 -ml-3 w-6 cursor-ew-resize"
                style={{ left: `${split}%`, touchAction: 'none' }}
              >
                {/* White with a dark edge, so the line shows on any artwork; the handle in the site's mustard. */}
                <div className="mx-auto h-full w-0.5 bg-white shadow-[0_0_0_1px_rgb(22_32_28/0.55)]" />
                <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#16201c] bg-mark text-mark-ink shadow-sm">
                  <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
                    <path d="M5 3 1 7l4 4M9 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  </svg>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {props.rulers && (
        <Rulers ref={rulersRef} mat={matRef} sheet={sheetRef} measure={rulersMeasure} view={view} unit={unit} width={width} height={height} guides={props.rulers.guides} onGuides={props.rulers.onGuides} per={props.rulers.per} hideGuides={props.rulers.hideGuides} />
      )}
    </>
  )
}
