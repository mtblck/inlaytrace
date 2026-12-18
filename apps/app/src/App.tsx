import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { zipSync, strToU8 } from 'fflate'
import type { StickerOptions, TraceStage } from 'inlaytrace'
import { TraceClient } from './engine/client'
import { TracePool } from './engine/pool'
import { BatchDialog } from './components/Batch'
import { FileName } from './components/FileName'
import { SVGO } from './engine/svgo'
import { PrepClient } from './engine/prepClient'
import type { PrepStage } from './engine/prep'
import { paintOut, type TextRun } from './engine/text/match'
import type { Candidate } from './engine/targetSize'
import type { SizeRun } from './components/Controls'
import { canMerge, canSetText, canSmooth, isInk, maxTraceEdge, ownPaletteOf, PRESETS, settingsFor, toTraceOptions, type PresetId, type Settings } from './engine/presets'
import { addColors, nearestColor, OWN_COLORS } from './lib/colors'
import { swatchColors, swatchFile, type SwatchFormat } from './lib/swatches'
import type { OutsideChoice } from './lib/svgImport'
import { ACCEPTED, BLURRY, blurPixels, canTraceFiner, colourAt, hasColor, hasDarkBackground, loadSource, manyColored, pixelsOf, UPSCALE_BELOW, type Pixels, type Source } from './lib/image'
import { checkGradient, formatBytes, meanOf, normalizeHex, parseTrace, statsOf, withText, type Gradient, type Trace } from './lib/svg'
import {
  buildSvg,
  deletePath,
  docFromTrace,
  arrange,
  docOf,
  flagIds,
  stylePath,
  groupPaths,
  hasStrokes,
  reserveGroups,
  renameGroup,
  renamePath,
  ungroupPaths,
  withGroups,
  type Arrange,
  inksOf,
  layerFiles,
  newId,
  NO_EDITS,
  NO_INKS,
  recolorInk,
  removeInk,
  replacePath,
  reserveIds,
  restoreInk,
  shownFill,
  ownFill,
  visiblePaths,
  type Doc,
  type Edits,
} from './lib/doc'
import { push, redo, startHistory, undo, type History } from './lib/history'
import { centreAxis, likelyAxis, mirrorDoc, type Axis } from './lib/mirror'
import { booleanOp, type BooleanOp } from './lib/boolean'
import { breakApart, breaksApart } from './lib/apart'
import { GradientBar, GradientFields } from './components/Gradient'
import { baked, defaultGradient, lineOf, withLine } from './lib/gradientEdit'
import { BucketFields, ShapesList, StyleFields, type ShapeFlag, type StylePatch } from './components/Shapes'
import { bucketFill } from './lib/bucket'
import { addShape, SHAPE_DEFAULT, type ShapeKind, type ShapeSettings } from './lib/draw'
import { eraseDoc, knifeDoc } from './lib/cut'
import { dissolveShared, followShared, simplifyShared } from './lib/shared'
import { groupByObject, objectFiles } from './lib/objects'
import { alignMoves, distributeMoves, type AlignHow, type DistributeHow } from './lib/align'
import { SNAP_DEFAULT, type SnapSettings } from './lib/snap'
import type { PenCommand } from './components/DrawLayer'
import { addOp, BRUSH_DEFAULT, BRUSH_MAX, BRUSH_MIN, FILL_DEFAULT, MAX_OPS, pixelOps, type BrushSettings, type CleanupOp, type FillSettings } from './lib/cleanup'
import type { CleanFocus, CleanTool, CropDraft } from './components/CleanUp'
/** The eyedropper's target for the Pen and Shape tools' colour (#210). */
const DRAW_COLOUR = 'draw-colour'
/** Clean up's tool keys. */
const CLEAN_KEYS = { c: 'crop', l: 'straighten', b: 'brush', e: 'eraser', d: 'despeckle', j: 'heal', g: 'fill', w: 'wand', k: 'keep', r: 'remove' } as const satisfies Record<string, CleanTool>
import { loadPaper } from './lib/paper'
import { moveHandle, moveNode, moveNodes, parsePath, serializePath, nodeCount, type NodePart, type NodeRef, type Pt } from './lib/pathdata'
import { addNode, dissolveNodes, nearestOnPath, roundNode, sharpenNode, simplifySubpaths, smoothNode } from './lib/nodeops'
import { allRefs, boxToBox, rotateAbout, hasRef, nodesInRect, pathBounds, pathsInRect, transformShape, translate, union, type Affine, type Box, type MarqueeHow } from './lib/transform'
import { usePersisted } from './lib/persisted'
import { RULER_PX, type Guide as RulerGuide } from './lib/rulers'
import { bounds, effective, fromSlider, snap, step, toSlider, type Zoom } from './lib/zoom'
import { isSample, sampleNamed, type Sample, sampleFile } from './lib/sample'
import { SamplePicker } from './components/SamplePicker'
import { track } from './lib/track'
import { Canvas, type Overlays, type SelectMode, type Tool, type ViewMode } from './components/Canvas'
import { ALT, REDO_KEYS, SHIFT, ShortcutsDialog, UNDO_KEYS } from './components/Shortcuts'
import { ExportOptions } from './components/ExportOptions'
import { CLEAN_TOOLS, EDIT_TOOLS, MODE_LABEL, ToolRail, useWide, VIEW_TOOLS, type ViewTool, type WorkMode } from './components/Workspace'
import { DownloadSplit, ExportDialog, FileMenu, FillSwatch, PanelRail, PickMenu, RulerMenu, type PanelItem, type RulerUnit } from './components/Studio'
import { Dock, DOCK_ICON, MoreMenu, type DockChoice, type DockSlot } from './components/Dock'
import { PanelHandle } from './components/PanelHandle'
import { Num, ToolBar, ToolFields } from './components/ToolBar'
import { clearSession, loadSession, newSessionId, saveImage, saveState } from './lib/session'
import { buildDxf, buildEps, buildPdf, convert, pngPixels, withSize, type ExportSize } from './lib/vectorExport'
import { buildCutDxf, buildCutSvg } from './lib/cutFile'
import { marginLabel, sideOf, withoutBackground, STICKER_SHAPES, pageSize, stickerOptions, withoutCutLine, type StickerShapes } from './lib/sticker'
import { StickerPanel } from './components/Sticker'
import { Row, RowsProvider } from './components/Rows'
import { Guide } from './components/Guide'
import { bestSettings, fineFor, guideSkipped, setGuideSkipped } from './lib/guide'
import { useTraceLine } from './lib/traceLines'
import { findUse } from './lib/uses'
import { IconButton, KeyboardIcon, MoonIcon, RedoIcon, RulerIcon, SunIcon, UndoIcon } from './components/IconButton'
import { AXIS_CHOICES, axisFor, EditPanel, SHAPE_KINDS } from './components/EditPanel'
import { Support, SUPPORT_URL } from './components/Support'
import { Controls, fontsUsed, STAGE } from './components/Controls'
import { Inks } from './components/Inks'
import { useTheme } from './lib/theme'

/** The parts of Trace's panel a phone shows one at a time (the dock's buttons). */
type PhoneView = 'image' | 'type' | 'tune' | 'export'

type Status = { kind: 'idle' } | { kind: 'tracing' } | { kind: 'done'; ms: number } | { kind: 'opened' } | { kind: 'error'; message: string }

const NO_TEXT: TextRun[] = []
// Clean up is loaded the first time it opens, with the replay it runs.
const CleanCanvas = lazy(() => import('./components/CleanUp').then((m) => ({ default: m.CleanCanvas })))
const CleanPanel = lazy(() => import('./components/CleanUp').then((m) => ({ default: m.CleanPanel })))
const NO_CLEANUP: CleanupOp[] = []

/** Just these keys of `o`. */
const keysOf = <T extends object, K extends keyof T>(o: T, keys: K[]) => Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>

/** Logo's defaults, keeping your own colours: they're about what you can print, not this image. */
const keepOwnColors = (s: Settings): Settings => ({ ...settingsFor('logo'), ownColors: s.ownColors, useOwnColors: s.useOwnColors })

export default function App() {
  const client = useMemo(() => new TraceClient(), [])
  // Where the running trace has got to, for the line the canvas shows meanwhile (lib/traceLines).
  const [traceStage, setTraceStage] = useState<TraceStage | null>(null)
  useEffect(() => {
    client.onStage = setTraceStage
    return () => void (client.onStage = undefined)
  }, [client])
  useEffect(() => () => client.dispose(), [client])
  const prepClient = useMemo(() => new PrepClient(), [])
  useEffect(() => () => prepClient.stop(), [prepClient])
  // `text`: lines found in the image, drawn as type (recognise text), in the prepared image's pixels.
  // The worker's result as it came back (`prepRaw`), then with the mask strokes laid over it (`prepared`, keyed by both).
  type PrepRaw = { key: string; source: Source; rgba: Uint8ClampedArray; width: number; height: number; text: TextRun[] }
  const [prepRaw, setPrepRaw] = useState<PrepRaw | null>(null)
  const prepRawRef = useRef<PrepRaw | null>(null)
  const [prepared, setPrepared] = useState<{ key: string; mask: string; source: Source; text: TextRun[] } | null>(null)
  const [prepStatus, setPrepStatus] = useState<{ stage: PrepStage; done: number; total: number } | null>(null)
  const [prepError, setPrepError] = useState<string | null>(null)
  // Target size runs dozens of traces: on workers of its own, several at once, so tracing stays responsive.
  const sizePool = useMemo(() => new TracePool(), [])
  useEffect(() => () => sizePool.dispose(), [sizePool])
  const [sizeRun, setSizeRun] = useState<SizeRun | null>(null)
  /** Several images dropped or chosen at once, waiting to be batch traced. */
  const [batch, setBatch] = useState<File[] | null>(null)

  const [source, setSource] = useState<Source | null>(null)
  /** Rulers on the canvas (remembered in this browser), and the guides dragged out of them (for the open image only). */
  const [rulerPref, setRulerPref] = usePersisted<{ on: boolean; guides: boolean; unit: RulerUnit }>('inlay:rulers', { on: false, guides: true, unit: 'px' })
  const [guides, setGuides] = useState<RulerGuide[]>([])
  useEffect(() => setGuides([]), [source?.url])
  /** The open image's name, for counts made outside render (edits). */
  const sourceName = useRef<string | null>(null)
  /** Whether this image's first trace counts as "traced": not the sample, and not a session restored on reload. */
  const countTrace = useRef(false)
  const [settings, setSettings] = useState<Settings>(() => settingsFor('logo'))
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  /** Whether a preset was chosen for the image on screen; until one is, a photo gets the Poster suggestion and a many-colored drawing Illustration's. */
  const [presetPicked, setPresetPicked] = useState(false)
  const [trace, setTrace] = useState<Trace | null>(null)
  /** The settings the trace on screen was made with (the guide's Colors stepper starts on what it found). */
  const [tracedWith, setTracedWith] = useState<Settings | null>(null)
  const [traceCount, setTraceCount] = useState(0)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [loadError, setLoadError] = useState<string | null>(null)
  const [history, setHistory] = useState<History<Edits>>(() => startHistory(NO_EDITS))
  const edits = history.present
  /**
   * Record an edit, computed from the latest state rather than the render that
   * started it, so an async step (loading paper.js) or a confirm prompt never
   * reverts edits made in the meantime. Edits sharing a `key` in a row (a drag,
   * a colour-picker sweep) undo as one.
   */
  /** Undo or redo. A node selection is indices into a shape whose nodes may change, so it is cleared. */
  const historyStep = useCallback((dir: 'undo' | 'redo') => {
    setHistory((h) => (dir === 'undo' ? undo(h) : redo(h)))
    setSelectedNodes([])
  }, [])
  const commit = useCallback(
    (next: (present: Edits) => Edits, key: string | null = null) =>
      setHistory((h) => {
        const edits = next(h.present)
        // A change to the drawing itself (colors or shapes), not export settings such as the sticker. Once per image.
        if ((edits.inks !== h.present.inks || edits.doc !== h.present.doc) && sourceName.current) track('edited', sourceName.current)
        return push(h, edits, key)
      }),
    [],
  )
  /** Bumped when a colour picker closes, so the next sweep is its own undo step. */
  const recolorSeq = useRef(0)
  const backgroundSeq = useRef(0)
  /**
   * A new image opens on Split, for comparing. The first time you start editing
   * it (Edit mode, or selecting a shape) the view switches to Vector, so the
   * original is out of the way. Once per image, and never over a view you
   * picked yourself.
   */
  const viewChosen = useRef(false)
  const startEditing = useCallback(() => {
    if (viewChosen.current) return
    viewChosen.current = true
    setMode('vector')
  }, [])
  const [tool, setTool] = useState<Tool>('select')
  /** Opened as the SVG editor (/app/?mode=edit, from the site's /svg-editor/ page): the empty screen asks for an SVG, and the first file opens in Edit mode. */
  const [editEntry] = useState(() => typeof location !== 'undefined' && new URLSearchParams(location.search).get('mode') === 'edit')
  const editFirst = useRef(editEntry)
  /**
   * The guided trace (components/Guide.tsx): opened by the landing page's links
   * (/app/?guide) unless you asked not to be guided, or by Guide me. Never for
   * the SVG editor link.
   */
  /**
   * The job a use-case page sent you for (/app/?guide=cricut, lib/uses.ts): the guide starts set up
   * for it. Those links open the guide even if you asked not to be guided: it's what they're for.
   */
  const [useCase, setUseCase] = useState(() => (typeof location !== 'undefined' && !editEntry ? findUse(new URLSearchParams(location.search).get('guide')) : null))
  const [guideOpen, setGuideOpen] = useState(() => typeof location !== 'undefined' && new URLSearchParams(location.search).has('guide') && !editEntry && (!!useCase || !guideSkipped()))
  const [skipGuide, setSkipGuide] = useState(guideSkipped)
  // ?guide has done its job once read: a reload brings back the work, not the guide.
  useEffect(() => {
    // Arrived from a use-case page (or its link): counted once per page load, by name only, not the job.
    if (useCase) track('use_guide', 'arrival')
    const url = new URL(location.href)
    if (!url.searchParams.has('guide')) return
    url.searchParams.delete('guide')
    window.history.replaceState(window.history.state, '', url)
  }, [])
  /**
   * Once a file has opened, ?mode=edit has done its job: drop it from the URL,
   * so a reload restores the work like any other session instead of starting empty.
   */
  const consumeEditEntry = () => {
    editFirst.current = false
    const url = new URL(location.href)
    url.searchParams.delete('mode')
    window.history.replaceState(window.history.state, '', url)
  }
  /** The workspace's mode (components/Workspace.tsx): Trace sets up the trace, Edit fixes its shapes. */
  const [workMode, setWorkMode] = useState<WorkMode>('trace')
  /** The rail's open row in each mode (components/Rows.tsx), kept in this browser. */
  const [openRows, setOpenRows] = usePersisted<Record<WorkMode, string | null>>(ROWS_KEY, { trace: 'type', clean: 'tool', edit: 'tool', sticker: 'sticker' })
  /** A wide screen's panel, which opens over the canvas from the icon rail at the right (components/Studio.tsx); kept in this browser. */
  const [panel, setPanel] = usePersisted('inlay:panel', { open: true })
  const [exportOpen, setExportOpen] = useState(false)
  /** The tool in hand where the mode has none of its own (Trace, Sticker & Cut): move around, zoom, or pick a color from the image. */
  const [viewTool, setViewTool] = useState<ViewTool>('move')
  const openRow = (mode: WorkMode, id: string | null) => setOpenRows((r) => (r[mode] === id ? r : { ...r, [mode]: id }))
  /** Which part of Trace's panel a phone shows, picked in the dock. */
  const [phoneView, setPhoneView] = useState<PhoneView>('type')
  /** A line under the canvas on a phone, after a dock button that needs something first. */
  const [dockNote, setDockNote] = useState<string | null>(null)
  const aside = useRef<HTMLElement>(null)
  /** The canvas's column, which a phone's panel grip resizes while it drags. */
  const canvasColumn = useRef<HTMLDivElement>(null)
  /** A phone's options panel is tucked away under the canvas, its grip and the row under it still showing (components/PanelHandle.tsx). */
  const [panelDown, setPanelDown] = useState(false)
  // A new image starts with the panel out.
  useEffect(() => setPanelDown(false), [source?.name])
  // The note goes after a while, or once there is a selection or another mode (below).
  useEffect(() => {
    if (!dockNote) return
    const t = setTimeout(() => setDockNote(null), 5000)
    return () => clearTimeout(t)
  }, [dockNote])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  useEffect(() => setDockNote(null), [selectedIds, workMode])
  /** Nodes selected in the shape the Nodes tool is editing (the first selected shape). */
  const [selectedNodes, setSelectedNodes] = useState<NodeRef[]>([])
  /** Why Delete kept some nodes (where shapes meet); cleared when you pick nodes again. */
  const [nodeNote, setNodeNote] = useState<string | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  /** The eyedropper is armed for an ink (its traced hex) or the background. */
  const [picking, setPicking] = useState<{ target: string } | null>(null)
  // When the eyedropper is put away (a pick, Esc, Cancel), the canvas's
  // keyboard target unmounts and focus would fall to the page: hand it back to
  // whatever armed the eyedropper (#223).
  const pickOpener = useRef<HTMLElement | null>(null)
  const armed = !!picking
  useEffect(() => {
    if (armed) {
      pickOpener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
      return
    }
    const opener = pickOpener.current
    pickOpener.current = null
    const active = document.activeElement
    if (opener?.isConnected && (!active || active === document.body)) opener.focus()
  }, [armed])
  const [axis, setAxis] = useState<Axis | null>(null)
  /** The likeliest symmetry in the traced pixels, and which pixels it was found in. */
  const [detected, setDetected] = useState<{ pixels: Pixels; axis: (Axis & { score: number }) | null } | null>(null)
  /** Whether the user has moved the axis since this image opened; until then a detected one replaces it. */
  const axisTouched = useRef(false)
  const symmetryOf = useRef<Pixels | null>(null)
  /** How soft the image's edges measured (`edgeBlur`), the image it was asked for, and the asking (set further down, where what it needs is known). */
  const [blurOf, setBlurOf] = useState<{ source: Source; px: number } | null>(null)
  /** Whether the last trace smoothed the image's noise away first (asked for, or because it measured noisy). */
  const [smoothedNow, setSmoothedNow] = useState(false)
  /** Whether the last trace found soft shading and so drew gradients unasked (Logo and Poster). */
  const [shadedNow, setShadedNow] = useState(false)
  const blurAsked = useRef<Source | null>(null)
  const askBlur = useRef(() => {})
  const [mirroring, setMirroring] = useState(false)
  const [mirrorError, setMirrorError] = useState<string | null>(null)
  /** An action that would throw away shape edits, waiting for the user to confirm. */
  const [pending, setPending] = useState<{ message: string; confirm: string; run: () => void } | null>(null)
  const [overlays, setOverlays] = usePersisted<Overlays>('img-to-svg:overlays', { // key predates the rename; kept so settings survive
    paths: false,
    pathColor: '#c4451f',
    nodes: false,
    nodeColor: '#2f6fd6',
  })
  const dragSeq = useRef(0)
  const [optimized, setOptimized] = useState<{ from: string; svg: string; trace: Trace } | null>(null)
  const [mode, setMode] = useState<ViewMode>('split')
  /** Screen px per original px, or null to fit; see lib/zoom. */
  const [zoom, setZoom] = useState<Zoom>(null)
  const [fitScale, setFitScale] = useState(1)
  const [dragOver, setDragOver] = useState(false)
  const [copied, setCopied] = useState(false)
  // The drop outline goes on Escape, a click or a plain mouse move (the drag ended somewhere we never heard about,
  // such as a file dragged in and back out of the window, or dropped on another app).
  useEffect(() => {
    if (!dragOver) return
    const clear = () => setDragOver(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && clear()
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', clear)
    window.addEventListener('pointermove', clear)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', clear)
      window.removeEventListener('pointermove', clear)
      window.removeEventListener('blur', clear)
    }
  }, [dragOver])
  /**
   * The export width and unit, or null for the drawing's own size. The height
   * always follows the drawing's current proportions, so a re-trace at a
   * slightly different shape (Pixel art keeps every source pixel) can't leave
   * a stale height that stretches the PDF.
   */
  const [exportSize, setExportSize] = useState<{ width: number; unit: ExportSize['unit'] } | null>(null)
  const [pngError, setPngError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const pixelCache = useRef<{ source: Source; maxEdge: number; upscale: boolean; fine: boolean; pixels: Pixels } | null>(null)

  // ---- Loading ------------------------------------------------------------
  /** The original file, kept so the session can be saved on this device. */
  const fileRef = useRef<Blob | null>(null)
  /** `restore` reopens a saved session: its settings and edits instead of fresh ones. */
  /** Bumped by every open, so a slower earlier one (a restore still decoding) can't land on top of a newer one. */
  const openSeq = useRef(0)
  /** The saved session's id for the image on screen: a new one per image, the saved one when restoring. */
  const sessionId = useRef<string | null>(null)
  /** The name you gave the image, which downloads are named after; null keeps the file's own (`source.name`, which stays its identity). */
  const [title, setTitle] = useState<string | null>(null)
  const fileBase = title ?? source?.name ?? 'image'
  /**
   * `start`: a sample's settings, set once it has loaded (not before, so a failed
   * load leaves the image on screen as it was); `picked` when they name its look.
   * `outside`: an SVG opened again with its shapes outside the artboard deleted or kept.
   */
  const openNow = useCallback(async (file: Blob, name?: string, restore?: { settings: Settings; edits: Edits; id: string; title?: string | null }, start?: { settings: (s: Settings) => Settings; picked: boolean }, outside?: OutsideChoice) => {
    const seq = ++openSeq.current
    setLoadError(null)
    try {
      const next = await loadSource(file, name ?? (file instanceof File ? file.name : 'image'), outside)
      if (seq !== openSeq.current) {
        URL.revokeObjectURL(next.url)
        return
      }
      fileRef.current = file
      // A sample's own settings (the pumpkin poster's Recognize text and Trace at 2×) don't follow it to the next image.
      const after = sampleNamed(sourceName.current)?.settings
      sourceName.current = next.name
      countTrace.current = !restore && !next.svg && !isSample(next.name)
      if (!restore && !outside && next.svg) track('svg_opened', next.name)
      if (!restore && isSample(next.name)) track('sampled')
      sessionId.current = restore?.id ?? newSessionId()
      setTitle(restore?.title ?? null)
      imageSaved.current = !!restore
      setSessionNote(restore ? 'restored' : null)
      setSource((prev) => {
        if (prev) URL.revokeObjectURL(prev.url)
        return next
      })
      setTrace(null)
      setPresetPicked(!!restore || !!start?.picked)
      if (restore) {
        reserveIds(restore.edits.doc)
        reserveGroups(restore.edits.doc)
        setSettings({ ...restore.settings, merge: restore.settings.merge ?? {} })
      } else if (start) {
        setSettings(start.settings)
      } else {
        // Merges name this image's colours; another image starts without them.
        // Smoothing turned off by hand was about that image's noise, and gradients about its shading: this one is measured afresh.
        setSettings((s) => {
          const kept = after ? { ...s, ...keysOf(settingsFor(s.preset), Object.keys(after) as (keyof Settings)[]) } : s
          const plain = kept.autoSmooth && kept.autoGradients ? kept : { ...kept, autoSmooth: true, autoGradients: true }
          return Object.keys(plain.merge).length ? { ...plain, merge: {} } : plain
        })
      }
      setHistory(startHistory(restore ? restore.edits : NO_EDITS))
      // An SVG sized in inches or mm exports at that size, as it was.
      setExportSize(next.svg?.size ?? null)
      setPicking(null)
      setSelectedIds([])
      setSelectedNodes([])
      setAxis(null)
      setDetected(null)
      sizePool.dispose()
      setSizeRun(null)
      axisTouched.current = false
      setTool('select')
      // Opened from the SVG editor page (/app/?mode=edit): the first file opens in Edit, traced first if it's an image.
      const toEdit = !restore && editFirst.current
      if (editFirst.current) consumeEditEntry()
      setWorkMode(restore?.edits.doc || next.svg || toEdit ? 'edit' : 'trace')
      // An SVG is its own drawing: there's no original to compare it with, so it opens in Vector.
      setMode(restore || toEdit || next.svg ? 'vector' : 'split')
      viewChosen.current = !!restore || toEdit || !!next.svg
      setZoom(null)
    } catch (error) {
      if (seq === openSeq.current) setLoadError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  // ---- The session, kept on this device ----------------------------------------
  /** 'restored' after bringing back a previous visit; 'saved' once this session is in storage. */
  const [sessionNote, setSessionNote] = useState<'restored' | 'saved' | null>(null)
  const restoredOnce = useRef(false)
  useEffect(() => {
    // StrictMode runs effects twice in development; restore once.
    if (restoredOnce.current) return
    restoredOnce.current = true
    // The SVG editor link starts empty, waiting for a file, rather than bringing back the last image;
    // so does a use-case page's link, which came to set up a new image for its job.
    if (editEntry || useCase) return
    const seqAtStart = openSeq.current
    void loadSession().then((saved) => {
      // Anything opened meanwhile (a drop, a paste, the sample) wins.
      if (!saved || openSeq.current !== seqAtStart) return
      void openNow(saved.image.file, saved.image.name, { settings: saved.settings, edits: saved.edits, id: saved.image.id, title: saved.title }, undefined, saved.image.outside)
    })
  }, [openNow, editEntry, useCase])
  // A batch isn't the first file: whatever opens after it opens as usual.
  useEffect(() => {
    if (batch && editFirst.current) consumeEditEntry()
  }, [batch])
  // The image is stored once, after it has traced: one that can't be traced is never brought back.
  const imageSaved = useRef(false)
  useEffect(() => {
    if (!source || !trace || !fileRef.current || !sessionId.current || imageSaved.current) return
    imageSaved.current = true
    const id = sessionId.current
    const outside = source.svg?.outsideChoice
    void saveImage({ id, file: fileRef.current, name: source.name, ...(outside ? { outside } : {}) }).then((ok) => ok && sessionId.current === id && setSessionNote((n) => n ?? 'saved'))
  }, [source, trace])
  // Settings and edits, as you work: 600 ms after the last change (a drag is
  // many changes), and at once when the page is hidden or unloads, so a
  // reload straight after a change keeps it (it was lost before).
  const pendingState = useRef<Parameters<typeof saveState>[0] | null>(null)
  useEffect(() => {
    if (!source || !trace || !sessionId.current) return
    const state = { id: sessionId.current, settings, edits, title }
    pendingState.current = state
    const t = setTimeout(() => {
      pendingState.current = null
      void saveState(state)
    }, 600)
    return () => clearTimeout(t)
  }, [source, trace, settings, edits, title])
  useEffect(() => {
    const flush = () => {
      const state = pendingState.current
      if (!state || state.id !== sessionId.current) return
      pendingState.current = null
      void saveState(state)
    }
    const onHidden = () => document.visibilityState === 'hidden' && flush()
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [])
  /** Forget everything: the saved session and what's on screen. Always asks. */
  const startOver = () =>
    setPending({
      message: 'Start over? This clears the image and all your edits, here and from this browser’s storage. It can’t be undone.',
      confirm: 'Start over',
      run: async () => {
        openSeq.current++
        sessionId.current = null
        // Cleared before the screen is: once the empty page shows, a reload (or
        // closing the tab) can't bring the old session back.
        await clearSession()
        fileRef.current = null
        sessionId.current = null
        setSource((prev) => {
          if (prev) URL.revokeObjectURL(prev.url)
          return null
        })
        setTrace(null)
        setHistory(startHistory(NO_EDITS))
        setSelectedIds([])
        setSelectedNodes([])
        setSettings(keepOwnColors)
        setSessionNote(null)
        setTitle(null)
        setExportSize(null)
        setPicking(null)
      },
    })

  const detached = edits.doc !== null
  /** Run `action` now, or ask first when it would discard shape edits. */
  const guard = useCallback(
    (message: string, confirm: string, action: () => void) => {
      if (detached) setPending({ message, confirm, run: action })
      else action()
    },
    [detached],
  )

  /** Shapes outside an opened SVG's artboard: open it again without them, or with the artboard grown round them. */
  const chooseOutside = useCallback(
    (choice: OutsideChoice) => {
      const file = fileRef.current
      if (!file || !source?.svg) return
      // Typed, so it reads as an SVG though its name has lost the .svg; named as you named it.
      const svgFile = file.type === 'image/svg+xml' ? file : new Blob([file], { type: 'image/svg+xml' })
      const keepTitle = title
      const run = () => void openNow(svgFile, source.name, undefined, undefined, choice).then(() => keepTitle && setTitle(keepTitle))
      const edited = edits.doc !== null || edits.background !== null || edits.inks.removed.length > 0 || Object.keys(edits.inks.recolor).length > 0
      if (edited) setPending({ message: 'Opening the SVG again discards your edits. This can’t be undone.', confirm: choice === 'delete' ? 'Discard and delete them' : 'Discard and keep them', run })
      else run()
    },
    [openNow, source, title, edits],
  )

  const open = useCallback(
    (file: Blob, name?: string) =>
      guard('Opening another image discards your edits. This can’t be undone.', 'Discard and open', () => {
        void openNow(file, name)
      }),
    [guard, openNow],
  )

  /**
   * A sample opens on its own look, with your own colors kept. In the guide
   * the look is its best guess instead (Guide's sampleLook), so it gets the guide's
   * settings as any image opened there does.
   */
  const openSample = async (sample: Sample) => {
    // Anything opened while it downloads (a drop, a paste) wins.
    const seq = ++openSeq.current
    let file: Blob
    try {
      file = await sampleFile(sample)
    } catch (e) {
      if (seq === openSeq.current) setLoadError(e instanceof Error ? e.message : 'The sample could not be loaded.')
      return
    }
    if (seq !== openSeq.current) return
    const settings = (s: Settings): Settings => ({ ...settingsFor(sample.look), ...(guideOpen ? {} : sample.settings), ownColors: s.ownColors, useOwnColors: s.useOwnColors })
    guard('Opening another image discards your edits. This can’t be undone.', 'Discard and open', () => {
      void openNow(file, sample.name, undefined, { settings, picked: !guideOpen })
    })
  }
  /** The sample on screen, if it is one: the guide starts it on its own look. */
  const sampleOpen = source ? sampleNamed(source.name) : undefined

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // Not behind an open batch dialog.
      if (document.querySelector('dialog[open][data-batch]')) return
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      if (file) {
        e.preventDefault()
        open(file, file.name || 'pasted-image')
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [open])

  // ---- Clean up -----------------------------------------------------------------
  // Clean up (#199) edits the image before tracing, as a list of ops in the
  // edits (so Undo and the session carry it). The trace follows the list
  // outside the mode; inside it, the list it was traced from is held while the
  // canvas previews the new one, so leaving the mode re-traces once.
  const cleanup = edits.cleanup ?? NO_CLEANUP
  const [heldCleanup, setHeldCleanup] = useState<CleanupOp[] | null>(null)
  const tracedCleanup = workMode === 'clean' && heldCleanup ? heldCleanup : cleanup
  const cleanable = !!source && !source.svg
  // Written out once per list, not per render: strokes make it long.
  const tracedJson = useMemo(() => JSON.stringify(tracedCleanup), [tracedCleanup])
  const cleanupJson = useMemo(() => JSON.stringify(cleanup), [cleanup])
  /** The list differs from the one traced: leaving Clean up re-traces. Compared by content, so undoing back to it counts as no change. */
  const cleanupPending = cleanupJson !== tracedJson
  // Mask strokes (#204) change no pixels, so they're left out of the cleaned image's key: painting the mask doesn't run background removal again.
  const tracedPixels = useMemo(() => pixelOps(tracedCleanup), [tracedCleanup])
  const tracedPixelJson = useMemo(() => JSON.stringify(tracedPixels), [tracedPixels])
  const cleanupPixelJson = useMemo(() => JSON.stringify(pixelOps(cleanup)), [cleanup])
  const cleanKey = cleanable && tracedPixels.length ? `${source!.url}|${tracedPixelJson}` : null
  const [cleaned, setCleaned] = useState<{ key: string; source: Source } | null>(null)
  useEffect(() => {
    const drop = (prev: { source: Source } | null) => {
      if (prev && prev.source !== source) {
        URL.revokeObjectURL(prev.source.url)
        prev.source.bitmap.close()
      }
    }
    // Nothing to clean (none, or another image): let the last cleaned image go.
    if (!cleanKey || !source) return void setCleaned((prev) => (drop(prev), null))
    let live = true
    const ops = tracedPixels
    void import('./lib/cleanupRun')
      .then((m) => m.cleanedSource(source, ops))
      .then((s) => {
        if (!live) return void (URL.revokeObjectURL(s.url), s.bitmap.close())
        setCleaned((prev) => (drop(prev), { key: cleanKey, source: s }))
      })
      .catch((error) => {
        if (!live) return
        // Trace the original rather than nothing, and say why.
        setLoadError(`Clean-up couldn’t be applied (${error instanceof Error ? error.message : String(error)}), so the original is traced.`)
        setCleaned((prev) => (drop(prev), { key: cleanKey, source }))
      })
    return () => {
      live = false
    }
    // The key names the source and the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanKey, source])
  /** The image the rest of the pipeline sees: the cleaned one once it's ready, or the original when there's nothing to clean. */
  const base = !source ? null : cleanKey ? (cleaned?.key === cleanKey ? cleaned.source : null) : source
  const [cleanTool, setCleanTool] = useState<CleanTool>('crop')
  const [cropDraft, setCropDraft] = useState<CropDraft | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const [brush, setBrush] = useState<BrushSettings>(BRUSH_DEFAULT)
  /** The next click on the image picks the brush colour. */
  const [cleanPick, setCleanPick] = useState(false)
  const [fillSettings, setFillSettings] = useState<FillSettings>(FILL_DEFAULT)
  /** The magic wand's clicks (x, y, … in fractions of the cleaned image), or null with nothing selected. */
  const [wand, setWand] = useState<number[] | null>(null)
  /** Fix in image (#208): the shapes Clean up opened on, zoomed to and highlighted. */
  const [cleanFocus, setCleanFocus] = useState<CleanFocus | null>(null)
  const chooseCleanTool = (t: CleanTool) => {
    setCleanTool(t)
    openRow('clean', 'tool')
    setCropDraft(null)
    setCleanPick(false)
    setWand(null)
  }
  const cleanSeq = useRef(0)
  /**
   * Change the list. The first change made over shape edits asks first, and
   * clears them in the same step, so one Undo brings back both the edits and
   * the image they were drawn on.
   */
  const editCleanup = (next: CleanupOp[], key?: string) => {
    if (next.length > MAX_OPS && next.length > cleanup.length) return setLoadError(`Clean up keeps up to ${MAX_OPS} changes. Undo all clean-up, or download the cleaned PNG and open that to carry on.`)
    const k = key ?? `cleanup-${++cleanSeq.current}`
    if (!detached) return commit((e) => ({ ...e, cleanup: next }), k)
    guard('Cleaning up the image re-traces it, which replaces your shape edits. Undo brings them back.', 'Discard edits and clean up', () => {
      commit((e) => ({ ...e, cleanup: next, doc: null }))
      setSelectedIds([])
      setSelectedNodes([])
    })
  }
  // A crop box is drawn on the image as it is: any other change to it (a turn, an undo) puts the box away.
  // Keep and Remove go with Remove the background.
  useEffect(() => {
    if (!settings.removeBackground && (cleanTool === 'keep' || cleanTool === 'remove')) setCleanTool('brush')
  }, [settings.removeBackground, cleanTool])
  // So is the wand's selection: it was found in pixels that have changed.
  useEffect(() => {
    setCropDraft(null)
    setWand(null)
  }, [cleanup])
  const applyCrop = () => {
    if (!cropDraft) return
    editCleanup(addOp(cleanup, { kind: 'crop', ...cropDraft }))
    setCropDraft(null)
  }

  // ---- AI preparation ---------------------------------------------------------
  // Background removal and 4× upscaling run before tracing, in a worker of
  // their own, and give a prepared copy of the image that's traced (and
  // compared against) instead. Upscaling only applies to small images.
  // Recognising text finds lines to draw as type; the tracer gets the image
  // with them painted out.
  const wantUpscale = settings.aiUpscale && !!base && Math.max(base.bitmap.width, base.bitmap.height) < UPSCALE_BELOW
  const wantText = settings.recogniseText && canSetText(settings.preset) && !!base && !base.svg
  const prepKey = base && (settings.removeBackground || wantUpscale || wantText) ? `${base.url}|${settings.removeBackground}|${settings.removeBackground && settings.ignoreHoles}|${wantUpscale}|${wantText}` : null
  useEffect(() => {
    const source = base
    if (!source || !prepKey) {
      prepClient.stop()
      setPrepStatus(null)
      setPrepError(null)
      return
    }
    if (prepRawRef.current?.key === prepKey) {
      // Back to a copy already made: stop anything still running for another one.
      prepClient.stop()
      setPrepStatus(null)
      setPrepError(null)
      return
    }
    let live = true
    setPrepError(null)
    setPrepStatus({ stage: settings.removeBackground ? 'background' : wantUpscale ? 'upscale' : 'textData', done: 0, total: 0 })
    const native = pixelsOf(source, Infinity, false)
    void prepClient
      .prepare(native.rgba, native.width, native.height, { background: settings.removeBackground, ignoreHoles: settings.ignoreHoles, upscale: wantUpscale, text: wantText }, (stage, done, total) => live && setPrepStatus({ stage, done, total }))
      .then(async (r) => {
        if (!live || !r) return
        if (r instanceof Error) {
          setPrepStatus(null)
          setPrepError(r.message)
          return
        }
        prepRawRef.current = { key: prepKey, source, rgba: r.rgba, width: r.width, height: r.height, text: r.text }
        // Background removal, upscaling or text recognition finished: once per image.
        track('ai_cleanup', source.name)
        setPrepRaw(prepRawRef.current)
        setPrepStatus(null)
      })
    return () => {
      live = false
    }
    // Settings other than the steps don't change what's prepared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, prepKey, prepClient])
  // The Keep and Remove strokes over the mask (#204): the traced list's, so they apply on leaving Clean up, like its other changes.
  const maskKey = settings.removeBackground && tracedCleanup.some((o) => o.kind === 'mask') ? tracedJson : ''
  useEffect(() => {
    const raw = prepRaw
    if (!raw || !source) return
    let live = true
    void (async () => {
      const rgba = maskKey ? (await import('./lib/cleanupRun')).withMaskStrokes(raw.rgba, raw.width, raw.height, source, tracedCleanup) : raw.rgba
      const img = new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, raw.width, raw.height)
      const canvas = new OffscreenCanvas(raw.width, raw.height)
      canvas.getContext('2d')!.putImageData(img, 0, 0)
      const [bitmap, blob] = await Promise.all([createImageBitmap(img), canvas.convertToBlob({ type: 'image/png' })])
      if (!live) return void bitmap.close()
      setPrepared((prev) => {
        if (prev) URL.revokeObjectURL(prev.source.url)
        return { key: raw.key, mask: maskKey, source: { ...raw.source, url: URL.createObjectURL(blob), bitmap }, text: raw.text }
      })
    })()
    return () => {
      live = false
    }
    // maskKey names the strokes (and the list they're carried through).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepRaw, maskKey])
  const preparedNow = prepared?.key === prepKey && prepared.mask === maskKey ? prepared : null
  /** What gets traced: the prepared image when a step is on (none until it's ready), else the (cleaned) original. */
  const traceSource = prepKey ? (preparedNow?.source ?? null) : base
  const foundText = wantText && preparedNow ? preparedNow.text : NO_TEXT
  /** Background removal's mask for Clean up to show and paint over, while the image it was made from is the one on screen. */
  const cleanMask = settings.removeBackground && prepRaw?.key === prepKey && cleanupPixelJson === tracedPixelJson ? prepRaw : null
  // Tracing to your own colours: text set as type takes the nearest of them too.
  const ownKey = ownPaletteOf(settings)?.join() ?? ''
  const traceText = useMemo(() => {
    const own = ownKey ? ownKey.split(',') : null
    return own && foundText.length ? foundText.map((r) => ({ ...r, fill: nearestColor(r.fill, own) })) : foundText
  }, [foundText, ownKey])

  // ---- Tracing ------------------------------------------------------------
  useEffect(() => {
    if (!traceSource) return
    const source = traceSource
    // An SVG opened to edit isn't traced: its own shapes are the drawing.
    if (source.svg) {
      setTrace(source.svg.trace)
      setTraceCount((n) => n + 1)
      setStatus({ kind: 'opened' })
      return
    }
    const timer = setTimeout(async () => {
      const maxEdge = maxTraceEdge(settings.preset)
      const upscale = settings.preset !== 'pixel'
      let cached = pixelCache.current
      const fine = settings.fineDetail
      if (!cached || cached.source !== source || cached.maxEdge !== maxEdge || cached.upscale !== upscale || cached.fine !== fine) {
        cached = { source, maxEdge, upscale, fine, pixels: pixelsOf(source, maxEdge, upscale, fine) }
        pixelCache.current = cached
      }
      const { rgba, width, height } = cached.pixels
      setStatus({ kind: 'tracing' })
      // Text drawn as type is painted out of what's traced, so it isn't drawn twice.
      let traced = rgba
      if (traceText.length) paintOut((traced = rgba.slice()), width, height, traceText, width / source.bitmap.width)
      const res = await client.trace(traced, width, height, toTraceOptions(settings, cached.pixels.upscale))
      if (!res) return // superseded by a newer request
      askBlur.current()
      if (symmetryOf.current !== cached.pixels) {
        // Once per set of pixels, not per trace: settings don't change the answer.
        // Asked after the trace, so detection never delays the first preview.
        const pixels = (symmetryOf.current = cached.pixels)
        void client.symmetry(rgba, width, height).then((res) => {
          if (symmetryOf.current !== pixels) return
          // Dropped (the worker restarted) or failed: the next trace asks again.
          if (res?.type !== 'symmetry') return void (symmetryOf.current = null)
          const found = likelyAxis(res.found)
          setDetected({ pixels, axis: found })
          if (!axisTouched.current) {
            // An untouched axis follows the image: the detected one, or (none
            // found) back to the centre, since these pixels may be another size.
            if (found) {
              const { score: _, ...axis } = found
              setAxis(axis as Axis)
            } else setAxis(null)
          }
        })
      }
      if (res.type === 'error') setStatus({ kind: 'error', message: res.message })
      else if (res.type === 'traced') {
        try {
          setTrace(withText(parseTrace(res.svg), traceText, source.bitmap.width))
          setTracedWith(settings)
          setSmoothedNow(res.smoothed)
          setShadedNow(res.shaded)
          setTraceCount((n) => n + 1)
          setStatus({ kind: 'done', ms: res.ms })
          // Once per image, not per retrace as the settings change; never the sample or a restored session.
          if (countTrace.current) track('traced', source.name)
        } catch (error) {
          setStatus({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
        }
      }
    }, 120)
    return () => clearTimeout(timer)
  }, [client, traceSource, traceText, settings])

  // The trace as a document. New ids per trace, so a selection never points
  // into a stale trace.
  const traced = useMemo(() => (trace ? docFromTrace(trace) : null), [trace])
  const doc = traced ? docOf(edits, traced) : null
  const shown = useMemo(() => (doc ? visiblePaths(doc, edits.inks) : []), [doc, edits.inks])
  // Guides are in the drawing's units: a retrace of the same image at another scale (Fine detail's 2x) keeps
  // them on the same spot of the drawing; a new image to trace (a crop or a rotation in Clean up) clears them.
  const guideFrame = useRef<{ w: number; h: number; ow: number; oh: number } | null>(null)
  const frameW = base?.originalWidth ?? 0
  const frameH = base?.originalHeight ?? 0
  useEffect(() => {
    if (!doc || !frameW || !frameH) return
    const was = guideFrame.current
    guideFrame.current = { w: doc.width, h: doc.height, ow: frameW, oh: frameH }
    if (!was || (was.w === doc.width && was.h === doc.height && was.ow === frameW && was.oh === frameH)) return
    if (was.ow !== frameW || was.oh !== frameH) return setGuides([])
    const kx = doc.width / was.w
    const ky = doc.height / was.h
    setGuides((gs) => gs.map((g) => ({ ...g, at: Math.round(g.at * (g.axis === 'x' ? kx : ky) * 10) / 10 })))
  }, [doc?.width, doc?.height, frameW, frameH]) // eslint-disable-line react-hooks/exhaustive-deps
  /** The size every export uses, for the drawing itself (a sticker's page grows round it). */
  const size: ExportSize = useMemo(
    () => (exportSize && doc ? { ...exportSize, height: (exportSize.width * doc.height) / doc.width } : { width: doc?.width ?? 0, height: doc?.height ?? 0, unit: 'px' }),
    [exportSize, doc?.width, doc?.height], // eslint-disable-line react-hooks/exhaustive-deps
  )

  // ---- Sticker: a backing behind the drawing, worked out in the worker ------
  const stickerSettings = edits.sticker ?? null
  const stickerOn = stickerSettings != null
  /** With a sticker on, the shapes as drawn less the drawing's background, which the backing takes the place of. */
  const art = useMemo(() => (stickerOn && doc ? withoutBackground(shown, doc.width, doc.height) : shown), [stickerOn, doc, shown])
  const artIds = useMemo(() => new Set(art.map((p) => p.id)), [art])
  const side = useMemo(() => (stickerOn ? sideOf(art) : 0), [stickerOn, art])
  const stickerOpts = useMemo(
    () => (stickerSettings && doc && side > 0 ? stickerOptions(stickerSettings, side, doc.width, size) : null),
    [stickerSettings, doc, side, size], // eslint-disable-line react-hooks/exhaustive-deps
  )
  /** The backing as worked out, with what it was worked out from: the trace, the shapes as drawn and the options. */
  const [stickerShapes, setStickerShapes] = useState<{ for: Doc; shown: typeof shown; opts: StickerOptions; shapes: StickerShapes | null; error?: string } | null>(null)
  useEffect(() => {
    if (!stickerOpts || !doc || !traced) return
    let live = true
    const timer = setTimeout(async () => {
      // The art, its background left out here (as drawn on the canvas and exported), not again in the worker.
      const res = await client.sticker(doc.width, doc.height, art, { ...stickerOpts, background: false })
      if (!live || !res) return
      const made = { for: traced, shown, opts: stickerOpts }
      if (res.type === 'sticker') setStickerShapes({ ...made, shapes: { backing: res.backing, fill: res.fill, cut: res.cut, box: res.box } })
      // Failed: say so, rather than wait for a backing that won't come.
      else if (res.type === 'error') setStickerShapes({ ...made, shapes: null, error: res.message })
    }, 60)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [client, doc, traced, shown, art, stickerOpts])
  // The last backing worked out for this trace, while a newer one is on its way; none for another image's.
  const stickerMade = stickerOpts && stickerShapes?.for === traced && stickerShapes.shapes?.backing ? stickerShapes.shapes : null
  // The cut line's colour and name aren't the worker's business: they go on here, so changing one draws at once.
  const cutColor = stickerSettings?.cutColor
  const cutContour = stickerSettings?.cutContour
  const sticker = useMemo(() => (stickerMade ? { ...stickerMade, cutColor, cutContour } : null), [stickerMade, cutColor, cutContour])
  /** A newer backing is on its way: exports wait for it, so they never save the one before a change. */
  const stickerBusy = !!stickerOpts && !(stickerShapes?.for === traced && stickerShapes.shown === shown && stickerShapes.opts === stickerOpts)
  const stickerError = stickerOpts && !stickerBusy ? (stickerShapes?.error ?? null) : null
  const svg = useMemo(() => (doc ? buildSvg(doc, edits.inks, undefined, edits.background, sticker) : ''), [doc, edits.inks, edits.background, sticker])
  /** The drawing's colours, commonest first, offered for the backing. */
  const stickerInks = useMemo(() => [...new Set(shown.filter((p) => !p.stroke).map((p) => p.fill))], [shown])
  // Hidden shapes aren't drawn and locked ones can't be picked (#209); both still export.
  const hiddenSet = useMemo(() => new Set(edits.hidden ?? []), [edits.hidden])
  const lockedSet = useMemo(() => new Set(edits.locked ?? []), [edits.locked])
  const drawn = useMemo(() => (hiddenSet.size ? shown.filter((p) => !hiddenSet.has(p.id)) : shown), [shown, hiddenSet])
  const selectable = useMemo(() => (lockedSet.size ? drawn.filter((p) => !lockedSet.has(p.id)) : drawn), [drawn, lockedSet])
  const selectableIds = useMemo(() => new Set(selectable.map((p) => p.id)), [selectable])
  const selectableRef = useRef(selectableIds)
  selectableRef.current = selectableIds
  const inks = useMemo(() => (doc ? inksOf(doc) : []), [doc])
  const strokes = useMemo(() => !!doc && hasStrokes(doc), [doc])
  // Fill needs the trace's lines filled (not Centerline). A shape given a stroke later just doesn't bound a fill.
  const lineTrace = useMemo(() => !!traced && hasStrokes(traced), [traced])
  // Strokes can't be mirrored or bound a fill: leave those tools if a trace turns into them.
  useEffect(() => {
    if ((strokes && tool === 'mirror') || (lineTrace && (tool === 'fill' || tool === 'gradient' || tool === 'erase' || tool === 'knife'))) setTool('select')
  }, [strokes, lineTrace, tool])

  // Shapes that no longer exist (re-trace, undo past their creation), or are
  // hidden or locked now, drop out of the selection, and so do nodes that no
  // longer exist in the edited shape.
  useEffect(() => {
    if (selectedIds.some((id) => !selectableIds.has(id))) {
      const kept = selectedIds.filter((id) => selectableIds.has(id))
      setSelectedIds(kept)
      if (kept[0] !== selectedIds[0]) setSelectedNodes([])
    }
  }, [selectableIds, selectedIds])
  const editing = shown.find((p) => p.id === selectedIds[0]) ?? null
  const editingSubs = useMemo(() => (editing ? parsePath(editing.d) : null), [editing])
  useEffect(() => {
    if (!editingSubs) return
    const ok = (r: NodeRef) => r.sub < editingSubs.length && r.index < editingSubs[r.sub].nodes.length
    if (selectedNodes.some((r) => !ok(r))) setSelectedNodes((n) => n.filter(ok))
  }, [editingSubs, selectedNodes])
  useEffect(() => {
    if (doc && !axis) setAxis(centreAxis(doc))
  }, [doc, axis])

  // ---- Editing --------------------------------------------------------------
  const select = useCallback(
    (id: string | null, how: SelectMode = 'set') => {
      setSelectedIds((cur) => {
        if (id === null) return how === 'set' ? [] : cur
        // A shape in a group stands for its whole group (but for any of it hidden or locked).
        const ids = (docRef.current ? withGroups(docRef.current, [id]) : [id]).filter((x) => selectableRef.current.has(x))
        if (!ids.length) return cur
        if (how === 'set') return ids
        if (how === 'subtract') return cur.filter((x) => !ids.includes(x))
        if (how === 'add') return [...cur, ...ids.filter((x) => !cur.includes(x))]
        return cur.includes(id) ? cur.filter((x) => !ids.includes(x)) : [...cur, ...ids.filter((x) => !cur.includes(x))]
      })
      setSelectedNodes([])
      // The selection’s tools live in Edit mode.
      if (id) {
        setWorkMode('edit')
        startEditing()
      }
    },
    [startEditing],
  )
  /** Select exactly these shapes, whatever groups they're in: a group's row in the Layers list, or one shape inside a group. */
  const selectIds = useCallback(
    (picked: string[], how: SelectMode = 'set') => {
      const ids = picked.filter((x) => selectableRef.current.has(x))
      if (!ids.length) return
      setSelectedIds((cur) => {
        if (how === 'set') return ids
        if (how === 'subtract') return cur.filter((x) => !ids.includes(x))
        if (how === 'add') return [...cur, ...ids.filter((x) => !cur.includes(x))]
        return ids.every((x) => cur.includes(x)) ? cur.filter((x) => !ids.includes(x)) : [...cur, ...ids.filter((x) => !cur.includes(x))]
      })
      setSelectedNodes([])
      setWorkMode('edit')
      startEditing()
    },
    [startEditing],
  )
  const selectNodes = useCallback((refs: NodeRef[], how: SelectMode) => {
    setNodeNote(null)
    setSelectedNodes((cur) => {
      if (how === 'set') return refs
      if (how === 'subtract') return cur.filter((r) => !hasRef(refs, r))
      if (how === 'add') return [...cur, ...refs.filter((r) => !hasRef(cur, r))]
      // toggle
      const off = cur.filter((r) => !hasRef(refs, r))
      return [...off, ...refs.filter((r) => !hasRef(cur, r))]
    })
  }, [])

  // The latest document, for callbacks that shouldn't re-create on every edit.
  const docRef = useRef(doc)
  docRef.current = doc
  const selectedPaths = useMemo(() => {
    if (!doc) return []
    const ids = new Set(selectedIds)
    return doc.paths.filter((p) => ids.has(p.id))
  }, [doc, selectedIds])
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  /** The selection as drawn (colours resolved), for Fill and stroke. */
  const selectedShown = useMemo(() => shown.filter((p) => selectedSet.has(p.id)), [shown, selectedSet])
  const selectionBox = useMemo(() => union(selectedPaths.map((p) => pathBounds(p.d))), [selectedPaths])

  type DocT = NonNullable<typeof doc>
  const editInks = (f: (inks: Edits['inks']) => Edits['inks'], key: string | null = null) => commit((e) => ({ ...e, inks: f(e.inks) }), key)
  /** A geometry edit, applied to the latest document (detaching it from the trace). */
  const editDoc = useCallback(
    (f: (doc: DocT) => DocT, key: string | null = null) => {
      if (!traced) return
      commit((e) => ({ ...e, doc: f(docOf(e, traced)) }), key)
    },
    [commit, traced],
  )
  /** Shared edges (#212): a node or handle moved on an edge two shapes share moves in both, unless this is off. */
  const [shareEdges, setShareEdges] = useState(true)
  /**
   * Change one path's nodes, reading its current data at commit time. Where it
   * shares an edge with a neighbour, the neighbour's copy follows (#212).
   */
  const editPath = (id: string, f: (subs: ReturnType<typeof parsePath>) => ReturnType<typeof parsePath>, key: string | null = null) =>
    editDoc((d) => {
      const p = d.paths.find((x) => x.id === id)
      if (!p) return d
      const before = parsePath(p.d)
      const subs = f(before)
      if (!subs.length) return deletePath(d, id)
      const next = replacePath(d, id, serializePath(subs))
      return shareEdges ? followShared(next, id, before, subs, lockedSet) : next
    }, key)

  const onDragNode = (ref: NodeRef, part: NodePart, to: Pt, phase: 'move' | 'end', smooth: boolean) => {
    const id = selectedIds[0]
    if (!id) return
    // An anchor in a multi-node selection carries the others with it; a handle
    // keeps its partner in line unless the node is a corner or Alt is held.
    const others = part === 'anchor' && hasRef(selectedNodes, ref) && selectedNodes.length > 1 ? selectedNodes : null
    editPath(
      id,
      (subs) => {
        if (part !== 'anchor') return moveHandle(subs, ref, part, to, smooth)
        if (!others) return moveNode(subs, ref, part, to)
        const n = subs[ref.sub]?.nodes[ref.index]
        return n ? moveNodes(subs, others, to.x - n.x, to.y - n.y) : subs
      },
      `drag-${dragSeq.current}`,
    )
    if (phase === 'end') dragSeq.current++
  }

  /**
   * Moving or scaling the selected shapes. Each update is relative to the
   * drag's start, so it is applied to the paths as they were then, not
   * compounded onto the previous update; the whole drag is one undo step.
   */
  const transformBase = useRef<Map<string, { d: string; stroke?: number }> | null>(null)
  const onTransform = (m: Affine, phase: 'move' | 'end') => {
    if (!traced || !doc || !selectedIds.length) {
      transformBase.current = null
      return
    }
    const ids = new Set(selectedIds)
    // Captured here, not in the updater: React may run the updater after this
    // handler has already cleared the ref at the end of the drag.
    transformBase.current ??= new Map(doc.paths.filter((p) => ids.has(p.id)).map((p) => [p.id, { d: p.d, stroke: p.stroke, gradient: p.gradient }]))
    const base = transformBase.current
    commit((e) => {
      const d = docOf(e, traced)
      return { ...e, doc: { ...d, paths: d.paths.map((p) => (base.has(p.id) ? { ...p, ...transformShape(base.get(p.id)!, m) } : p)) } }
    }, `transform-${dragSeq.current}`)
    if (phase === 'end') {
      transformBase.current = null
      dragSeq.current++
    }
  }
  /** Apply a transform to the selection as one step (nudges, typed sizes). */
  const transformSelection = useCallback(
    (m: Affine, key: string | null = null) => {
      if (!selectedIds.length) return
      const ids = new Set(selectedIds)
      editDoc((d) => ({ ...d, paths: d.paths.map((p) => (ids.has(p.id) ? { ...p, ...transformShape(p, m) } : p)) }), key)
    },
    [editDoc, selectedIds],
  )
  /**
   * Typed X/Y/W/H. Like a drag, every keystroke is applied to the shapes as
   * they were when the field was first changed: typing "120" passes through
   * W = 1 and 12, and compounding those would round the shape away.
   */
  const boxSeq = useRef(0)
  const boxBase = useRef<{ box: Box; paths: Map<string, { d: string; stroke?: number }> } | null>(null)
  const setBox = (field: keyof Box, value: number, lock: boolean) => {
    if (!traced || !doc || !selectionBox) return
    const ids = new Set(selectedIds)
    boxBase.current ??= { box: selectionBox, paths: new Map(doc.paths.filter((p) => ids.has(p.id)).map((p) => [p.id, { d: p.d, stroke: p.stroke, gradient: p.gradient }])) }
    const { box, paths } = boxBase.current
    // Everything but the typed field comes from the captured box too, never
    // from the current one, which the previous keystroke has rounded.
    const next = { ...box, [field]: value }
    if (lock && field === 'w' && box.w > 0) next.h = (box.h * value) / box.w
    if (lock && field === 'h' && box.h > 0) next.w = (box.w * value) / box.h
    const m = boxToBox(box, next)
    commit((e) => {
      const d = docOf(e, traced)
      return { ...e, doc: { ...d, paths: d.paths.map((p) => (paths.has(p.id) ? { ...p, ...transformShape(paths.get(p.id)!, m) } : p)) } }
    }, `box-${boxSeq.current}`)
  }
  const boxDone = () => {
    boxBase.current = null
    boxSeq.current++
  }

  const onMarquee = (rect: Box, how: SelectMode, pick: MarqueeHow) => {
    if (tool === 'nodes') {
      if (editingSubs) selectNodes(nodesInRect(editingSubs, rect), how)
      return
    }
    const inRect = pathsInRect(selectable, rect, pick)
    const hits = (doc ? withGroups(doc, inRect) : inRect).filter((id) => selectableIds.has(id))
    setSelectedIds((cur) => {
      if (how === 'set') return hits
      if (how === 'subtract') return cur.filter((id) => !hits.includes(id))
      return [...cur, ...hits.filter((id) => !cur.includes(id))]
    })
    setSelectedNodes([])
    if (hits.length) {
      setWorkMode('edit')
      startEditing()
    }
  }

  const enterNodes = useCallback(
    (id: string) => {
      setSelectedIds([id])
      setSelectedNodes([])
      setTool('nodes')
      setWorkMode('edit')
      startEditing()
    },
    [startEditing],
  )

  // ---- Node and shape operations (Nodes: add, smooth, sharpen, round; Select: simplify, rotate) ----

  /** Double-click on the edited shape's outline: a node there, selected. */
  const onAddNode = (at: Pt) => {
    if (!editing || !editingSubs) return
    const hit = nearestOnPath(editingSubs, at)
    if (!hit) return
    // Ends of a segment are nodes already.
    if (hit.t < 0.01 || hit.t > 0.99) return
    const { ref } = addNode(editingSubs, hit.sub, hit.seg, hit.t)
    editPath(editing.id, (subs) => addNode(subs, hit.sub, hit.seg, hit.t).subs)
    setSelectedNodes([ref])
  }
  /**
   * Apply `f` to each selected node of the edited shape, as one step. Highest
   * index first within each subpath, so a node that `f` turns into two (round)
   * never shifts one still to come.
   */
  const eachNode = (f: (subs: ReturnType<typeof parsePath>, ref: NodeRef) => ReturnType<typeof parsePath>): boolean => {
    if (!editing || !editingSubs || !selectedNodes.length) return false
    const refs = [...selectedNodes].sort((a, b) => a.sub - b.sub || b.index - a.index)
    const apply = (subs: ReturnType<typeof parsePath>) => refs.reduce((acc, r) => f(acc, r), subs)
    // Nothing to do (rounding a smooth node, sharpening a sharp one): no empty undo step.
    if (serializePath(apply(editingSubs)) === editing.d) return false
    editPath(editing.id, apply)
    return true
  }
  const nodeOp = (op: 'smooth' | 'sharpen' | 'round', radius = 0) => {
    const changed = eachNode((subs, r) => (op === 'smooth' ? smoothNode(subs, r) : op === 'sharpen' ? sharpenNode(subs, r) : roundNode(subs, r, radius)))
    // Rounding replaces each node with two, so the old refs no longer point at the corner.
    if (changed && op === 'round') setSelectedNodes([])
  }
  const simplifySelection = (tolerance: number) => {
    if (!selectedPaths.length) return
    const ids = new Set(selectedPaths.map((p) => p.id))
    // Edge by edge (#212), so a neighbour's side of a re-fitted edge changes with it and no gap opens.
    if (shareEdges) editDoc((d) => simplifyShared(d, [...ids], tolerance, lockedSet))
    else editDoc((d) => ({ ...d, paths: d.paths.map((p) => (ids.has(p.id) ? { ...p, d: serializePath(simplifySubpaths(parsePath(p.d), tolerance)) } : p)) }))
  }
  const rotateSelection = (degrees: number) => {
    if (selectionBox && degrees) transformSelection(rotateAbout({ x: selectionBox.x + selectionBox.w / 2, y: selectionBox.y + selectionBox.h / 2 }, degrees))
  }
  /** What simplifying would leave, for the panel: counted only for selections small enough to be instant. */
  // Previewed only when the selection is small: simplifying is ~10 ms per 100
  // nodes, and the panel works it out after the selection has settled.
  const PREVIEW_NODES = 1500
  const nodesOfSelection = useMemo(() => {
    const n = selectedPaths.reduce((k, p) => k + nodeCount(parsePath(p.d)), 0)
    return n <= PREVIEW_NODES ? n : null
  }, [selectedPaths])
  const simplifyPreview = useCallback(
    (tolerance: number) => {
      if (nodesOfSelection === null || !doc) return null
      if (!shareEdges) return selectedPaths.reduce((n, p) => n + nodeCount(simplifySubpaths(parsePath(p.d), tolerance)), 0)
      const out = simplifyShared(doc, selectedIds, tolerance, lockedSet)
      const ids = new Set(selectedIds)
      return out.paths.reduce((n, p) => n + (ids.has(p.id) ? nodeCount(parsePath(p.d)) : 0), 0)
    },
    [selectedPaths, nodesOfSelection, shareEdges, doc, selectedIds, lockedSet],
  )

  /**
   * Hide or show, lock or unlock shapes (#209): an edit, so it undoes. A group
   * goes all together, so it never splits. They're kept by shape id, and a
   * trace's ids are new each time it's traced, so the first one detaches the
   * drawing from the trace, like a shape edit.
   */
  const flagShapes = useCallback(
    (flag: ShapeFlag, ids: string[], on: boolean) => {
      if (!traced) return
      commit((e) => {
        const d = docOf(e, traced)
        const next = flagIds(d, e[flag] ?? [], ids, on)
        const { [flag]: _, ...rest } = e
        return { ...rest, doc: d, ...(next.length ? { [flag]: next } : {}) }
      })
    },
    [commit, traced],
  )
  /** The selection's own fill, outline or opacity (#209). A slider's drag shares a key, so it undoes as one step. */
  const styleSelection = (patch: StylePatch, key: string) => {
    const ids = new Set(selectedIds)
    editDoc((d) => ({ ...d, paths: d.paths.map((p) => (ids.has(p.id) ? stylePath(p, patch, edits.inks) : p)) }), key)
  }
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
  /** Group, ungroup and paint order: shape edits on the selection, each one undo step. */
  const groupSelection = () => selectedIds.length > 1 && editDoc((d) => groupPaths(d, selectedIds))
  const ungroupSelection = () => selectedIds.length && editDoc((d) => ungroupPaths(d, selectedIds))
  /** Whether a selected shape draws separate areas that Break apart would make shapes of their own. */
  const breakable = useMemo(() => selectedPaths.some(breaksApart), [selectedPaths])
  const breakApartSelection = () => {
    if (!docRef.current || !breakable) return
    const { doc: next, selected } = breakApart(docRef.current, selectedIds)
    if (next === docRef.current) return
    editDoc(() => next)
    setSelectedIds(selected)
    setSelectedNodes([])
  }
  const arrangeSelection = (how: Arrange) => selectedIds.length && editDoc((d) => arrange(d, selectedIds, how))
  /** Align and distribute (#213): each shape or whole group is one item, moved as one undo step. */
  const moveItems = (moves: (boxes: Box[]) => { dx: number; dy: number }[]) => {
    if (!doc || !selectedIds.length) return
    const sel = new Set(selectedIds)
    const items = new Map<string, string[]>()
    for (const p of doc.paths) if (sel.has(p.id)) items.set(p.group ?? p.id, [...(items.get(p.group ?? p.id) ?? []), p.id])
    const ids = [...items.values()]
    const byId = new Map(doc.paths.map((p) => [p.id, p]))
    const boxes = ids.map((m) => union(m.map((id) => pathBounds(byId.get(id)!.d))))
    if (boxes.some((b) => !b)) return
    const by = new Map<string, { dx: number; dy: number }>()
    moves(boxes as Box[]).forEach((m, i) => ids[i].forEach((id) => by.set(id, m)))
    if ([...by.values()].every((m) => Math.abs(m.dx) < 1e-9 && Math.abs(m.dy) < 1e-9)) return
    editDoc((d) => ({ ...d, paths: d.paths.map((p) => (by.has(p.id) ? { ...p, ...transformShape(p, translate(by.get(p.id)!.dx, by.get(p.id)!.dy)) } : p)) }))
  }
  const alignSelection = (how: AlignHow) => doc && moveItems((boxes) => alignMoves(boxes, how, { x: 0, y: 0, w: doc.width, h: doc.height }))
  const distributeSelection = (how: DistributeHow) => moveItems((boxes) => distributeMoves(boxes, how))
  /** Snapping (#213), remembered on this device. */
  const [snapping, setSnapping] = usePersisted<SnapSettings>('inlay:snap', SNAP_DEFAULT)
  /** Group by object (#195): each set of touching shapes in one group, one undo step; says how many it found. */
  const [objectsNote, setObjectsNote] = useState<string | null>(null)
  const groupObjects = () => {
    if (!doc) return
    const { doc: next, objects } = groupByObject(doc, edits.inks)
    if (next !== doc) editDoc((d) => (d === doc ? next : groupByObject(d, edits.inks).doc))
    setObjectsNote(!objects ? 'No separate objects found.' : `${objects === 1 ? '1 object' : `${objects} objects`}${next === doc ? ', already grouped.' : ', each now a group.'}`)
    setTimeout(() => setObjectsNote(null), 6000)
  }
  /** Unite, Subtract, Intersect or Divide the selection (#207); resolves to why it couldn't, or null. */
  const combining = useRef(false)
  const combineSelection = async (op: BooleanOp): Promise<string | null> => {
    const ids = selectedIds
    if (combining.current || ids.length < 2) return null
    combining.current = true
    try {
      const paper = await loadPaper()
      // The drawing as it is now, after the wait for paper.js: edits made meanwhile are kept.
      const current = docRef.current
      if (!current) return null
      const r = booleanOp(paper, current, ids, op)
      if ('error' in r) return r.error
      editDoc(() => r.doc)
      setSelectedIds(r.selected)
      setSelectedNodes([])
      return null
    } catch (error) {
      return `That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`
    } finally {
      combining.current = false
    }
  }

  // ---- Fill tool (#193) -----------------------------------------------------------
  const [fillColour, setFillColour] = useState('#f2c14e')
  // ---- Pen and Shape tools (#210): they draw in the Fill tool's colour --------------
  const [shape, setShape] = useState<ShapeSettings>(SHAPE_DEFAULT)
  const [drawStroke, setDrawStroke] = useState(4)
  /** A finished Pen or Shape path joins the drawing just above the selection, and becomes the selection. */
  const onDrawn = (d: string, open: boolean) => {
    const id = newId()
    const above = selectedIds
    editDoc((doc) => addShape(doc, d, fillColour, open ? drawStroke : null, above, id).doc)
    setSelectedIds([id])
    setSelectedNodes([])
    startEditing()
  }
  const [penCommand, setPenCommand] = useState<PenCommand | null>(null)
  const [penNodes, setPenNodes] = useState(0)

  // ---- Eraser and Knife (#211): on the selection, or every visible unlocked shape ----------
  const [eraserWidth, setEraserWidth] = useState(12)
  const [cutError, setCutError] = useState<string | null>(null)
  const [cutNote, setCutNote] = useState<string | null>(null)
  const [cutting, setCutting] = useState(false)
  const cuttingRef = useRef(false)
  const cutInputs = useRef({ selectedIds, selectableIds })
  cutInputs.current = { selectedIds, selectableIds }
  const cutWith = async (run: (paper: Awaited<ReturnType<typeof loadPaper>>, doc: DocT, targets: string[]) => ReturnType<typeof eraseDoc>, keep: 'add' | 'trim') => {
    // One cut at a time; the panel says "Working…" meanwhile, so a drag made then isn't silently lost.
    if (cuttingRef.current) return setCutError('Still working on the last one: try again in a moment.')
    cuttingRef.current = true
    setCutting(true)
    setCutError(null)
    setCutNote(null)
    try {
      const paper = await loadPaper()
      const current = docRef.current
      if (!current) return
      const { selectedIds, selectableIds } = cutInputs.current
      const sel = selectedIds.filter((id) => selectableIds.has(id))
      const r = run(paper, current, sel.length ? sel : [...selectableIds])
      if ('error' in r) return setCutError(r.error)
      editDoc(() => r.doc)
      if ('note' in r && r.note) setCutNote(r.note)
      // A selection follows its shapes: the Knife's new pieces join it, what the Eraser took leaves it.
      if (sel.length) setSelectedIds(keep === 'add' ? [...new Set([...sel, ...r.selected])] : sel.filter((id) => r.doc.paths.some((p) => p.id === id)))
    } catch (error) {
      setCutError(`That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`)
    } finally {
      cuttingRef.current = false
      setCutting(false)
    }
  }
  const onErase = (points: Pt[]) => void cutWith((paper, doc, targets) => eraseDoc(paper, doc, targets, points, eraserWidth), 'trim')
  const onKnife = (a: Pt, b: Pt) => void cutWith((paper, doc, targets) => knifeDoc(paper, doc, targets, a, b), 'add')

  const [fillError, setFillError] = useState<string | null>(null)
  const [filling, setFilling] = useState(false)
  const fillingRef = useRef(false)
  const drawnIds = useMemo(() => new Set(drawn.map((p) => p.id)), [drawn])
  // Read after the wait for paper.js, so the doc and these are from the same moment.
  const fillInputs = useRef({ inks: edits.inks, drawnIds, lockedSet, fillColour })
  fillInputs.current = { inks: edits.inks, drawnIds, lockedSet, fillColour }
  /** The colours on screen, for the Fill tool's swatches: recolours applied, removed inks dropped. */
  const shownInks = useMemo(() => [...new Set(inks.map((i) => shownFill(edits.inks, i.hex)).filter((h): h is string => !!h))], [inks, edits.inks])
  /** A click with the Fill tool: the shape there takes the colour, or the area the shapes enclose there becomes a shape. */
  const fillAt = async (at: Pt) => {
    if (fillingRef.current) return
    fillingRef.current = true
    setFilling(true)
    setFillError(null)
    try {
      const paper = await loadPaper()
      // Let "Filling…" paint before a big drawing's booleans hold the thread.
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
      // The drawing as it is now, after the wait for paper.js.
      const current = docRef.current
      if (!current) return
      const { inks, drawnIds, lockedSet, fillColour } = fillInputs.current
      const r = bucketFill(paper, current, inks, drawnIds, lockedSet, at, fillColour)
      if ('error' in r) return setFillError(r.error)
      editDoc(() => r.doc)
    } catch (error) {
      setFillError(`That didn’t work: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`)
    } finally {
      fillingRef.current = false
      setFilling(false)
    }
  }

  const deleteSelection = useCallback(() => {
    if (!selectedPaths.length) return
    if (tool === 'nodes' && selectedNodes.length && editing) {
      // Like Illustrator's Delete Anchor Point: the curve between the neighbors is
      // re-fitted, so the outline stays closed and close to where it ran. On a shared
      // edge the neighbor loses the same node; one where shapes meet stays.
      const id = editing.id
      const refs = selectedNodes
      let kept: NodeRef[] = []
      editDoc((d) => {
        const p = d.paths.find((x) => x.id === id)
        if (!p) return d
        if (shareEdges) {
          const r = dissolveShared(d, id, refs, lockedSet)
          kept = r.kept
          return r.doc
        }
        const subs = dissolveNodes(parsePath(p.d), refs)
        return subs.length ? replacePath(d, id, serializePath(subs)) : deletePath(d, id)
      })
      setSelectedNodes(kept)
      const them = kept.length === 1 ? 'it' : 'them'
      setNodeNote(
        kept.length
          ? `${kept.length === 1 ? 'That node is' : `${kept.length} nodes are`} where shapes meet, so deleting ${them} would open a gap. Turn off “Move shared edges with neighbors” to delete ${them} anyway.`
          : null,
      )
    } else {
      const ids = new Set(selectedPaths.map((p) => p.id))
      editDoc((d) => ({ ...d, paths: d.paths.filter((p) => !ids.has(p.id)) }))
      setSelectedIds([])
      setSelectedNodes([])
    }
  }, [editDoc, selectedPaths, selectedNodes, tool, editing, shareEdges, lockedSet])

  const moveAxis = (a: Axis) => {
    axisTouched.current = true
    setAxis(a)
  }

  const mirror = async () => {
    if (!doc || !axis) return
    setMirroring(true)
    setMirrorError(null)
    try {
      const paper = await loadPaper()
      // Mirrors the drawing as it was when the button was pressed (the button is
      // disabled meanwhile); colour edits made while paper.js loaded are kept.
      const mirrored = mirrorDoc(paper, doc, axis)
      editDoc(() => mirrored)
      setSelectedIds([])
      setSelectedNodes([])
      // Back to Select, so the washed-out preview stops hiding the result.
      setTool('select')
    } catch (error) {
      setMirrorError(`Mirroring failed: ${error instanceof Error ? error.message : String(error)}. Your drawing is unchanged.`)
    } finally {
      setMirroring(false)
    }
  }

  /** Arrow-key nudges in trace pixels: the selected nodes with the Nodes tool, else the selected shapes. */
  // A held arrow key repeats; the repeats undo with the press that started them.
  const nudgeSeq = useRef(0)
  const nudge = (dx: number, dy: number, repeat: boolean) => {
    if (!repeat) nudgeSeq.current++
    const key = `nudge-${nudgeSeq.current}`
    if (tool === 'nodes' && editing && selectedNodes.length) {
      const refs = selectedNodes
      editPath(editing.id, (subs) => moveNodes(subs, refs, dx, dy), key)
    } else if (tool === 'select') transformSelection(translate(dx, dy), key)
  }
  /** Fix in image (#208): Clean up, zoomed on the selected shapes with their outline picked out; leaving re-traces as usual. */
  const fixInImage = () => {
    if (!doc || !selectionBox || !cleanable) return
    const pad = 0.02
    const x = Math.max(0, selectionBox.x / doc.width - pad)
    const y = Math.max(0, selectionBox.y / doc.height - pad)
    const ids = selectedIds.slice()
    chooseMode('clean')
    setCleanFocus({ x, y, width: Math.min(1, (selectionBox.x + selectionBox.w) / doc.width + pad) - x, height: Math.min(1, (selectionBox.y + selectionBox.h) / doc.height + pad) - y, ids })
  }
  const chooseMode = (m: WorkMode) => {
    if (m === workMode) return
    setWorkMode(m)
    setCleanFocus(null)
    // Clean up holds the trace's list while you work; leaving lets it follow the edited one, which re-traces.
    setHeldCleanup(m === 'clean' ? cleanup : null)
    setCropDraft(null)
    setShowOriginal(false)
    if (m === 'edit') return startEditing()
    // Leaving Edit puts its tools away: no hidden selection for Delete or the
    // arrows to act on, and no Nodes or Mirror on a canvas without a rail.
    setTool('select')
    setSelectedIds([])
    setSelectedNodes([])
    setPicking(null)
  }
  const chooseTool = useCallback((t: Tool) => {
    setTool(t)
    setOpenRows((r) => (r.edit === 'tool' ? r : { ...r, edit: 'tool' }))
    setPicking(null)
    setSelectedNodes([])
    // Nodes edits one shape and Mirror shows none, so neither keeps a
    // multi-selection that Delete could act on unseen.
    if (t === 'nodes') setSelectedIds((ids) => ids.slice(0, 1))
    else if (t === 'mirror' || t === 'fill') setSelectedIds([])
    if (t === 'mirror' || t === 'fill' || t === 'erase' || t === 'knife') void loadPaper().catch(() => {}) // warm it up while the user picks a side, a colour or a place
    setFillError(null)
    setCutError(null)
  }, [])

  /** Edit mode's tool rail: floating over the canvas on a wide screen, in the mode bar on a phone (one or the other, never both). */
  const wide = useWide()
  // Sticker & Cut is a mode on a wide screen only: a window made narrow goes back to Trace, whose Export view holds the sticker.
  useEffect(() => {
    if (!wide && workMode === 'sticker') setWorkMode('trace')
  }, [wide, workMode])
  /** The swatch under the tools: the selection's color, or with nothing selected the color new shapes are drawn in. */
  const viewMode = workMode === 'trace' || workMode === 'sticker'
  const viewPicking = viewMode && viewTool === 'pick'
  const chooseViewTool = (t: ViewTool) => {
    setViewTool(t)
    setPicking(t === 'pick' ? { target: DRAW_COLOUR } : null)
  }
  // The Eyedropper is put down when its pick is cancelled (Esc, Cancel) or another pick starts, and with the mode.
  useEffect(() => {
    if (viewTool === 'pick' && (!viewMode || picking?.target !== DRAW_COLOUR)) setViewTool('move')
  }, [viewTool, viewMode, picking])
  const swatchSeq = useRef(0)
  const swatchFill = selectedShown.length ? (selectedShown.every((s) => s.fill === selectedShown[0].fill) ? selectedShown[0].fill : null) : fillColour
  const rail = (
    <ToolRail
      tools={EDIT_TOOLS(strokes, lineTrace)}
      tool={tool}
      onTool={chooseTool}
      swatch={(slim) => (
        <FillSwatch
          slim={slim}
          color={swatchFill}
          label={selectedShown.length ? 'Selection color' : 'Draw color'}
          name="Fill"
          hint={selectedShown.length ? `The selected ${selectedShown.length === 1 ? 'shape’s' : 'shapes’'} color: click to change it` : 'The color new shapes and fills are drawn in: click to change it'}
          onColor={(hex) => (selectedShown.length ? styleSelection({ fill: hex }, `style-swatch-${swatchSeq.current}`) : setFillColour(hex))}
          onDone={() => swatchSeq.current++}
        />
      )}
    />
  )
  const cleanRail = (
    <ToolRail
      tools={CLEAN_TOOLS(settings.removeBackground)}
      tool={cleanTool}
      onTool={chooseCleanTool}
      swatch={(slim) => <FillSwatch slim={slim} color={brush.color} label="Paint color" name="Color" hint="The color the Brush and Fill paint in: click to change it" onColor={(hex) => setBrush((b) => ({ ...b, color: hex }))} />}
    />
  )
  const viewRail = (
    <ToolRail
      tools={VIEW_TOOLS}
      tool={viewTool}
      onTool={chooseViewTool}
      swatch={(slim) => <FillSwatch slim={slim} color={fillColour} label="Draw color" name="Fill" hint="The color in hand, which new shapes and fills are drawn in: click to change it, or pick one from the image with the Eyedropper" onColor={setFillColour} />}
    />
  )
  const modeRail = workMode === 'edit' ? rail : workMode === 'clean' ? cleanRail : viewRail

  // Keyboard. The list the shortcuts panel shows is in components/Shortcuts.tsx; keep them in step.
  // The handler reads the latest render through a ref, so it is attached once.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
  {
    onKeyRef.current = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing =
        !!el &&
        (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || (el.tagName === 'INPUT' && !['color', 'range', 'checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type)))
      if (typing || shortcutsOpen) return
      if (picking && e.key === 'Escape') {
        setPicking(null)
        return
      }
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      const hasDoc = !!doc
      if (mod && key === 'z') {
        e.preventDefault()
        historyStep(e.shiftKey ? 'redo' : 'undo')
      } else if (mod && key === 'y') {
        e.preventDefault()
        historyStep('redo')
      } else if (mod && key === 'g' && hasDoc && selectedIds.length) {
        e.preventDefault()
        if (e.shiftKey) ungroupSelection()
        else groupSelection()
      } else if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft') && hasDoc && selectedIds.length) {
        e.preventDefault()
        const up = e.code === 'BracketRight'
        arrangeSelection(e.shiftKey ? (up ? 'front' : 'back') : up ? 'forward' : 'backward')
      } else if (mod && key === 'a' && hasDoc && workMode !== 'clean') {
        e.preventDefault()
        if (tool === 'nodes' && editingSubs) setSelectedNodes(allRefs(editingSubs))
        else {
          if (tool !== 'select') setTool('select')
          setSelectedIds(selectable.map((p) => p.id))
          setSelectedNodes([])
          setWorkMode('edit')
          startEditing()
        }
      } else if (mod || e.altKey) {
        return
      } else if (workMode === 'clean') {
        // Clean up's own keys; Edit's tool keys don't reach past it, so leaving always goes through the mode switch.
        if (e.key === '?' || (e.key === '/' && e.shiftKey)) setShortcutsOpen(true)
        else if (Object.hasOwn(CLEAN_KEYS, key) && (settings.removeBackground || (key !== 'k' && key !== 'r'))) chooseCleanTool(CLEAN_KEYS[key as keyof typeof CLEAN_KEYS])
        else if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && ['brush', 'eraser', 'despeckle', 'heal', 'keep', 'remove'].includes(cleanTool)) {
          // [ ] size, Shift + [ ] hardness, as in most paint programs.
          e.preventDefault()
          const up = e.code === 'BracketRight'
          setBrush((b) =>
            e.shiftKey
              ? { ...b, hardness: Math.round(Math.min(1, Math.max(0, b.hardness + (up ? 0.1 : -0.1))) * 10) / 10 }
              : { ...b, size: Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, up ? Math.max(b.size + 1, Math.round(b.size * 1.25)) : Math.min(b.size - 1, Math.round(b.size / 1.25)))) },
          )
        } else if (e.key === 'Enter' && cropDraft && el?.tagName !== 'BUTTON' && el?.tagName !== 'A') {
          e.preventDefault()
          applyCrop()
        } else if ((e.key === 'Delete' || e.key === 'Backspace') && wand && cleanTool === 'wand') {
          // Delete clears the selection to the background, as in most paint programs.
          e.preventDefault()
          editCleanup(addOp(cleanup, { kind: 'fill', seeds: wand, tolerance: fillSettings.tolerance, contiguous: fillSettings.contiguous }))
        } else if (e.key === 'Escape') {
          setCropDraft(null)
          setCleanPick(false)
          setWand(null)
        }
      } else if (key === 'f' && workMode === 'edit' && selectedIds.length && cleanable && !e.shiftKey) {
        e.preventDefault()
        fixInImage()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length && tool !== 'mirror') {
        e.preventDefault()
        deleteSelection()
      } else if (e.key === 'Escape') {
        if (selectedNodes.length) setSelectedNodes([])
        else if (selectedIds.length) setSelectedIds([])
        else if (tool !== 'select') setTool('select')
      } else if (e.key.startsWith('Arrow') && selectedIds.length && !(el && (el.tagName === 'INPUT' || el.getAttribute('role') === 'slider'))) {
        e.preventDefault()
        const d = e.shiftKey ? 10 : 1
        nudge(e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0, e.repeat)
      } else if (hasDoc && viewMode && wide && !e.shiftKey && (key === 'h' || key === 'z' || key === 'i')) {
        chooseViewTool(({ h: 'move', z: 'zoom', i: 'pick' } as const)[key])
      } else if (hasDoc && e.shiftKey && key === 'r') {
        e.preventDefault()
        setRulerPref((r) => ({ ...r, on: !r.on }))
      } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault()
        setShortcutsOpen(true)
      } else if (hasDoc && !e.shiftKey && (key === 'v' || key === 'a' || key === 'm' || key === 'k' || key === 'g' || key === 'p' || key === 'u' || key === 'e' || key === 'c')) {
        if (!(key === 'm' && strokes) && !(lineTrace && (key === 'k' || key === 'g' || key === 'e' || key === 'c')))
          chooseTool(({ v: 'select', a: 'nodes', m: 'mirror', k: 'fill', g: 'gradient', p: 'pen', u: 'shape', e: 'erase', c: 'knife' } as const)[key])
        setWorkMode('edit')
        startEditing()
      }
    }
  }

  // Optimise in the background so the numbers shown are the numbers exported.
  useEffect(() => {
    if (!svg || !trace) return
    const timer = setTimeout(async () => {
      const res = await client.optimize(svg)
      if (res?.type === 'optimized') setOptimized({ from: svg, svg: res.svg, trace })
    }, 300)
    return () => clearTimeout(timer)
  }, [client, svg, trace])

  const fresh = optimized?.from === svg ? optimized.svg : null
  const traceLine = useTraceLine(status.kind === 'tracing', traceStage)
  /** What the canvas is waiting on, if anything. Optimising counts once per trace, not after every edit. */
  const busy = prepStatus
    ? STAGE[prepStatus.stage]
    : status.kind === 'tracing'
      ? 'Tracing'
      : (status.kind === 'done' || status.kind === 'opened') && !fresh && optimized?.trace !== trace
        ? 'Optimizing'
        : null
  // Numbers come only from the optimised file. While a drag or a sweep keeps
  // changing the SVG, the last optimised numbers stay up rather than measuring
  // every intermediate state (20 ms a move on a busy trace).
  const freshStats = useMemo(() => (fresh ? statsOf(fresh) : null), [fresh])
  const [keptStats, setKeptStats] = useState<{ source: Source; stats: NonNullable<typeof freshStats> } | null>(null)
  if (freshStats && source && keptStats?.stats !== freshStats) setKeptStats({ source, stats: freshStats })
  const stats = freshStats ?? (keptStats?.source === source ? keptStats.stats : null)

  // ---- The guided trace ----------------------------------------------------------
  // An SVG opens straight into Edit, and several images into the batch: neither is the guide's.
  useEffect(() => {
    if (source?.svg || batch) setGuideOpen(false)
  }, [source, batch])
  /** The drawing without a sticker, for the guide's compare. */
  const plainSvg = useMemo(() => (guideOpen && doc ? buildSvg(doc, edits.inks, undefined, edits.background) : ''), [guideOpen, doc, edits.inks, edits.background])

  // ---- Export -------------------------------------------------------------
  /** The page every export is: the drawing at the export size, or with a sticker, its box at the same scale. */
  const page = doc ? pageSize(size, doc, sticker?.box) : size
  /** The optimised SVG at the export size. */
  const finalSvg = async () => withSize(fresh ?? (await optimizeHere(svg)), page)

  /** Save an export of the whole page, counting it as a sticker too when it is one. */
  const savePage = (blob: Blob, name: string) => {
    if (sticker) track('sticker')
    save(blob, name)
  }
  /** Clean up's own download: the cleaned image as a PNG (cleanupRun loads with Clean up). */
  const downloadCleanPng = async () => {
    if (!source) return
    const { cleanedPixels, pngOf } = await import('./lib/cleanupRun')
    save(await pngOf(cleanedPixels(source, cleanup)), `${fileBase}-cleaned.png`)
  }
  const download = async () => savePage(new Blob([await finalSvg()], { type: 'image/svg+xml' }), `${fileBase}.svg`)

  /** What PDF and EPS draw: the shapes as shown, with the background. */
  const drawable = () => {
    const paths = visiblePaths(doc!, edits.inks)
    // As the SVG: a sticker's backing takes the drawing's background shape's place.
    return { width: doc!.width, height: doc!.height, background: edits.background ? normalizeHex(edits.background) : null, paths: sticker ? withoutBackground(paths, doc!.width, doc!.height) : paths, sticker }
  }
  const downloadPdf = () => savePage(new Blob([buildPdf(drawable(), page, fileBase) as BlobPart], { type: 'application/pdf' }), `${fileBase}.pdf`)
  const downloadDxf = (curves: 'arcs' | 'lines' = 'arcs') => savePage(new Blob([buildDxf(drawable(), page, { curves })], { type: 'application/dxf' }), `${fileBase}.dxf`)
  /** The laser cut file: outlines only, each shared edge once, red cuts and blue score lines. */
  /** Stacked shapes run on under one another, and a cut file has every outline whole, the hidden stretches too. */
  const cutOverlaps = !source?.svg && (tracedWith ?? settings).shapes === 'stacked'
  const downloadCut = (format: 'svg' | 'dxf', curves: 'arcs' | 'lines' = 'arcs') =>
    savePage(format === 'svg' ? new Blob([buildCutSvg(drawable(), page)], { type: 'image/svg+xml' }) : new Blob([buildCutDxf(drawable(), page, { curves })], { type: 'application/dxf' }), `${fileBase}-cut.${format}`)
  /** The colours as drawn (#192), so a designer can take the palette into other tools. */
  const downloadSwatches = (format: SwatchFormat) => {
    const f = swatchFile(format, swatchColors(shown, edits.background), fileBase)
    save(new Blob([f.data as BlobPart], { type: f.type }), `${fileBase}-swatches.${f.ext}`)
  }
  const downloadEps = () => savePage(new Blob([buildEps(drawable(), page, fileBase)], { type: 'application/postscript' }), `${fileBase}.eps`)
  /** A PNG rendered by the browser from the SVG, at the export size × scale (px) or at a dpi (physical units). */
  const downloadPng = async (scale: number, dpi: number) => {
    const { width, height } = pngPixels(page, scale, dpi)
    setPngError(null)
    if (width * height > MAX_PNG_PIXELS) return setPngError(`${width} × ${height} is larger than browsers can draw. Choose a smaller size or resolution.`)
    const img = new Image()
    img.src = URL.createObjectURL(new Blob([withSize(withoutCutLine(fresh ?? (await optimizeHere(svg))), { width, height, unit: 'px' })], { type: 'image/svg+xml' }))
    try {
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('no canvas')
      ctx.drawImage(img, 0, 0, width, height)
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
      if (!blob) throw new Error('no PNG')
      savePage(blob, `${fileBase}.png`)
    } catch {
      setPngError('The browser couldn’t make that PNG. Try a smaller size or resolution.')
    } finally {
      URL.revokeObjectURL(img.src)
    }
  }

  const copy = async () => {
    await navigator.clipboard.writeText(await finalSvg())
    track('copied')
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  const downloadLayers = async () => {
    const files: Record<string, Uint8Array> = {}
    for (const f of layerFiles(doc!, edits.inks, fileBase, edits.background)) files[f.name] = strToU8(withSize(await optimizeHere(f.svg), size))
    files[`${fileBase}-all.svg`] = strToU8(await finalSvg())
    const zip = zipSync(files, { level: 6 })
    save(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `${fileBase}-layers.zip`)
  }

  const [objectsError, setObjectsError] = useState<string | null>(null)
  /** One SVG per object (#195), each cropped to it and sized at the export's scale. */
  const downloadObjects = async () => {
    const files: Record<string, Uint8Array> = {}
    const sx = size.width / doc!.width
    const sy = size.height / doc!.height
    const objects = objectFiles(doc!, edits.inks, fileBase)
    if (!objects.length) {
      setObjectsError('Nothing to export: every shape is the background or a hidden color.')
      return
    }
    setObjectsError(null)
    for (const f of objects) files[f.name] = strToU8(withSize(await optimizeHere(f.svg), { width: f.box.w * sx, height: f.box.h * sy, unit: size.unit }))
    const zip = zipSync(files, { level: 6 })
    save(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `${fileBase}-objects.zip`)
  }

  /**
   * Trace settings re-trace, which replaces detached shapes. Ask first; on
   * confirm, re-attaching is itself an undoable edit, so Undo brings the
   * edited shapes back.
   */
  const changeSettings = (next: Settings) =>
    guard('Changing a trace setting re-traces the image and replaces your shape edits. Undo brings them back.', 'Discard edits and re-trace', () => {
      if (detached) {
        commit((e) => ({ ...e, doc: null }))
        setSelectedIds([])
        setSelectedNodes([])
      }
      setSettings(next)
      setPicking(null)
      // A size search (or its result) was for the settings before this change.
      sizePool.dispose()
      setSizeRun(null)
    })

  /** Search for settings that fit the SVG under `kb`. */
  const findSize = async (kb: number) => {
    // The image as traced: the prepared copy when an AI step is on.
    if (!traceSource) return
    const maxEdge = maxTraceEdge(settings.preset)
    const upscale = settings.preset !== 'pixel'
    const { rgba, width, height, upscale: scale } = pixelsOf(traceSource, maxEdge, upscale, settings.fineDetail)
    // Recognised text is the same whatever the settings: it's painted out of what
    // the search traces, and its markup counts against the target.
    if (traceText.length) paintOut(rgba, width, height, traceText, width / traceSource.bitmap.width)
    const textBytes = traceText.length ? withText({ width: width / scale, height: height / scale, paths: [] }, traceText, traceSource.bitmap.width).paths.reduce((n, p) => n + p.d.length + 30, 0) : 0
    const withTextBytes = (c: Candidate): Candidate => ({ ...c, bytes: c.bytes + textBytes })
    const target = Math.round(kb * 1024)
    const from = settings
    setSizeRun({ target, from, tried: 0, best: null, result: null })
    const res = await sizePool.fitSize(rgba, width, height, from, Math.max(1, target - textBytes), (tried, best) => setSizeRun((r) => (r && r.from === from ? { ...r, tried, best: withTextBytes(best) } : r)), scale)
    setSizeRun((r) => {
      if (!r || r.from !== from) return r // cancelled, or another search started
      if (res?.type === 'sized') {
        const result = { ...res.result, start: withTextBytes(res.result.start), best: withTextBytes(res.result.best) }
        return { ...r, tried: result.tried, best: result.best, result }
      }
      return { ...r, error: res?.type === 'error' ? res.message : 'The search stopped.' }
    })
  }
  const cancelSize = () => {
    sizePool.dispose()
    setSizeRun(null)
  }
  const applySize = () => {
    if (!sizeRun?.result) return
    // Only what the search changes, on top of the settings as they are now.
    const { colors, speckle, smoothing } = sizeRun.result.best.settings
    changeSettings({ ...settings, colors, speckle, smoothing })
  }

  /**
   * Fold one traced colour into another. It's a trace setting, so it re-traces
   * (asking first if shapes are edited), and the shared edge disappears; Unmerge
   * in the colour list takes it back.
   */
  /** An opened SVG, traced as an image instead (the drawing of it), after asking if shapes are edited. */
  const traceInstead = () =>
    guard('Tracing the SVG as an image replaces its shapes and your edits to them.', 'Trace it as an image', () => {
      if (detached) commit((e) => ({ ...e, doc: null }))
      setSelectedIds([])
      setSelectedNodes([])
      setSource((s) => (s ? { ...s, svg: undefined } : s))
      setWorkMode('trace')
    })

  const mergeInk = (from: string, into: string) => changeSettings({ ...settings, merge: { ...settings.merge, [from]: into } })
  const unmergeInk = (from: string) => {
    const merge = { ...settings.merge }
    delete merge[from]
    changeSettings({ ...settings, merge })
  }

  // ---- Eyedropper -------------------------------------------------------------
  /** A picked colour lands on its target as one undo step. */
  const applyPicked = (target: string, hex: string) => {
    const v = normalizeHex(hex)
    if (!v) return
    if (target === 'background') commit((e) => ({ ...e, background: v }))
    else if (target === DRAW_COLOUR) setFillColour(v)
    else if (target === OWN_COLORS) {
      // The screen picker resolves later: build on the settings as they are then.
      const now = settingsRef.current
      const ownColors = addColors(now.ownColors, [v])
      if (ownColors.length !== now.ownColors.length) changeSettings({ ...now, ownColors })
    }
    else editInks((i) => recolorInk(i, target, v))
  }
  const onPick = (at: Pt) => {
    if (!picking || !source || !doc) return
    // An ink that a re-trace took away has nothing to recolour.
    if (picking.target !== 'background' && picking.target !== OWN_COLORS && picking.target !== DRAW_COLOUR && !inks.some((i) => i.hex === picking.target)) return setPicking(null)
    const hex = colourAt(traceSource ?? base ?? source, at.x / doc.width, at.y / doc.height)
    // A transparent pixel has no colour: stay armed for another click.
    if (!hex) return
    applyPicked(picking.target, hex)
    // The Eyedropper tool stays in hand, as in most drawing programs; a one-off pick (a row's pipette) is done.
    if (!(viewPicking && picking.target === DRAW_COLOUR)) setPicking(null)
  }
  type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> }
  const screenDropper = typeof window !== 'undefined' ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined
  /** Chromium's EyeDropper: any pixel on screen. Cancelled (Esc) leaves things as they were. */
  const pickFromScreen = async () => {
    if (!picking || !screenDropper) return
    const target = picking.target
    setPicking(null)
    try {
      const { sRGBHex } = await new screenDropper().open()
      applyPicked(target, sRGBHex)
    } catch {
      /* cancelled */
    }
  }

  const many = useMemo(() => (source ? manyColored(source) : null), [source])
  // Measured on the image as given (or as cleaned up), never enlarged: enlarging alone softens edges.
  const smoothable = canSmooth(settings.preset)
  // Measured in the worker, asked for when a trace comes back and once per image: it is only a hint,
  // takes long enough to stall the page, and must not hold up a preview.
  askBlur.current = () => {
    if (!smoothable || !base || blurAsked.current === base) return
    const pixels = blurPixels(base, maxTraceEdge(settings.preset))
    if (!pixels) return
    const asked = (blurAsked.current = base)
    void client.blur(pixels.rgba, pixels.width, pixels.height).then((res) => {
      if (res?.type === 'blur') setBlurOf({ source: asked, px: res.px })
      // Dropped (a newer image's took its place, or the worker restarted): the next trace asks again.
      else if (blurAsked.current === asked) blurAsked.current = null
    })
  }
  const blurry = smoothable && !!base && blurOf?.source === base && blurOf.px > BLURRY
  // A photo is pointed to Poster from any other preset; a drawing in many colors to Illustration from Logo, the preset the app opens on.
  const suggest = presetPicked ? null : many === 'photo' && settings.preset !== 'photo' ? ('photo' as const) : many === 'drawing' && settings.preset === 'logo' ? ('illustration' as const) : null

  /** `extra`: settings to set with it, over what a preset keeps (the guided trace's defaults). */
  const choosePreset = (id: PresetId, extra: Partial<Settings> = {}) => {
    setPresetPicked(true)
    const next = settingsFor(id)
    // Reset (the same preset again) puts the sliders back but keeps merges:
    // they're decisions about this image's colours, not settings to tune.
    if (id === settings.preset) next.merge = settings.merge
    next.removeBackground = settings.removeBackground
    next.ignoreHoles = settings.ignoreHoles
    next.aiUpscale = settings.aiUpscale
    // Set by the guide, 2× follows the look (on where it pays); set by hand, it stays.
    next.fineDetail = fineFor(settings, id)
    next.autoFine = settings.autoFine
    next.deblur = settings.deblur
    next.smoothShading = settings.smoothShading
    next.autoSmooth = settings.autoSmooth
    next.autoGradients = settings.autoGradients
    next.keepOutlines = settings.keepOutlines
    next.grayscale = settings.grayscale
    next.recogniseText = settings.recogniseText
    // Your own colours are about what you can print, not this preset.
    next.ownColors = settings.ownColors
    next.useOwnColors = settings.useOwnColors
    if (isInk(id) && source && hasDarkBackground(source)) next.lightInk = true
    if (isInk(id) && source && hasColor(source)) next.linesOnly = true
    changeSettings({ ...next, ...extra })
  }

  const { theme, toggle } = useTheme()

  /** A phone with a trace open: the layout fits the screen, with the canvas above, the panel scrolling below it and the dock at the foot. */
  const docked = !!(source && trace)
  const showPhone = (v: PhoneView) => {
    setPhoneView(v)
    openRow('trace', PHONE_ROW[v])
    setPanelDown(false)
    aside.current?.scrollTo({ top: 0 })
  }
  /** Scroll the panel on a phone to a part of it, for the dock's Combine and Levels. */
  const reveal = (selector: string) => {
    setPanelDown(false)
    // Open the row that holds it first, so there is something to scroll to.
    const row = aside.current?.querySelector(selector)?.closest<HTMLElement>('[data-row]')?.dataset.row
    if (row) openRow(workMode, row)
    requestAnimationFrame(() => aside.current?.querySelector(selector)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  const editTools = EDIT_TOOLS(strokes, lineTrace)
  const cleanTools = CLEAN_TOOLS(settings.removeBackground)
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
  const view = (v: PhoneView, label: string): DockSlot => ({ id: v, label, icon: DOCK_ICON[v], active: phoneView === v, onSelect: () => showPhone(v) })
  const dockSlots: [DockSlot, DockSlot, DockSlot, DockSlot] =
    workMode === 'edit'
      ? [
          withChoice(toolSlot('select', 'Select', DOCK_ICON.select, editTools, ['select', 'mirror'], tool, chooseTool), 'mirror', axisChoice),
          toolSlot('nodes', 'Nodes', DOCK_ICON.nodes, editTools, ['nodes'], tool, chooseTool),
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
          // Draw keeps its name and lists its five tools on the first tap: none of them is the obvious one to pick.
          { ...withChoice(toolSlot('draw', 'Draw', DOCK_ICON.draw, editTools, ['pen', 'shape', 'fill', 'gradient', 'erase', 'knife'], tool, chooseTool), 'shape', shapeChoice), label: 'Draw', listFirst: true },
        ]
      : workMode === 'clean'
        ? [
            toolSlot('crop', 'Crop', DOCK_ICON.crop, cleanTools, ['crop', 'straighten'], cleanTool, chooseCleanTool),
            toolSlot('brush', 'Brush', DOCK_ICON.brush, cleanTools, ['brush', 'fill', 'heal', 'despeckle'], cleanTool, chooseCleanTool),
            toolSlot('erase', 'Erase', DOCK_ICON.erase, cleanTools, ['eraser', 'wand', 'keep', 'remove'], cleanTool, chooseCleanTool),
            { id: 'levels', label: 'Levels', icon: DOCK_ICON.levels, active: false, onSelect: () => reveal('[data-section="levels"]') },
          ]
        : [view('image', 'Image'), view('type', 'Type'), view('tune', 'Tune'), view('export', 'Export')]

  /** Show paths and nodes over the canvas: in the canvas's foot on a wide screen, beside the stats on a phone. */
  const overlayToggles = (
    <div className="flex shrink-0 items-center gap-3" role="group" aria-label="Overlays">
      <OverlayToggle
        label="Paths"
        on={overlays.paths}
        color={overlays.pathColor}
        onToggle={(paths) => setOverlays({ ...overlays, paths })}
        onColor={(pathColor) => setOverlays({ ...overlays, pathColor })}
      />
      <OverlayToggle
        label="Nodes"
        on={overlays.nodes}
        color={overlays.nodeColor}
        onToggle={(nodes) => setOverlays({ ...overlays, nodes })}
        onColor={(nodeColor) => setOverlays({ ...overlays, nodeColor })}
      />
    </div>
  )
  /** A phone's Download, in reach above the panel even with the panel tucked away (in Clean up, at the panel's top). */
  const downloadButton = (
    <button className="btn btn-primary h-10 shrink-0 px-4" disabled={!trace || stickerBusy} onClick={download}>
      Download SVG
    </button>
  )

  /** Rulers and guides: at the far right of the mode bar on a wide screen, beside the views on a phone. Not in Clean up, which has a canvas of its own. */
  const rulersOn = rulerPref.on && workMode !== 'clean'
  const rulerToggle = (
    <IconButton label="Rulers" hint={`Rulers (${SHIFT} R)`} aria-keyshortcuts="Shift+R" pressed={rulerPref.on} onClick={() => setRulerPref({ ...rulerPref, on: !rulerPref.on })}>
      <RulerIcon />
    </IconButton>
  )

  /** Split, Difference and Vector: beside the mode tabs on a wide screen, in the canvas's foot on a phone. Active in the primary buttons' mustard. */
  const compare = (
    <div role="radiogroup" aria-label="Compare" className="flex shrink-0 gap-px overflow-hidden rounded-md border border-rule bg-rule">
      {(
        [
          ['split', 'Split'],
          ['difference', 'Difference'],
          ['vector', 'Vector'],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          role="radio"
          aria-checked={mode === v}
          title={COMPARE_HINT[v]}
          onClick={() => {
            viewChosen.current = true
            setMode(v)
          }}
          aria-label={label}
          className={`px-2.5 py-1 text-[13px] sm:px-3 ${mode === v ? 'bg-mark font-medium text-mark-ink' : 'bg-paper-sunk hover:bg-paper'}`}
        >
          {/* "Diff" on a phone, so the row fits one line. */}
          {v === 'difference' ? (
            <>
              <span className="sm:hidden">Diff</span>
              <span className="hidden sm:inline">{label}</span>
            </>
          ) : (
            label
          )}
        </button>
      ))}
    </div>
  )

  /** The image: its name (click to rename), size, Replace and Start over. In the header's menu on a wide screen, at the top of a phone's panel. */
  const fileBlock = (
    <>
      {source && (
              <div className="border-b border-rule px-5 py-3" data-phone="image">
                <FileName name={fileBase} original={source.name} onRename={setTitle} />
                <div className="truncate text-[13px] text-ink-muted tabular-nums" data-image-info="">
                  {source.originalWidth} × {source.originalHeight}
                  {trace && trace.width > source.originalWidth && `, upscaled ${Math.round((trace.width / source.originalWidth) * 10) / 10}× to trace`}
                  {trace && trace.width < source.originalWidth && `, traced at ${trace.width} × ${trace.height}`}
                </div>
                <div className="mt-2.5 flex gap-1.5">
                  <button className="btn btn-primary" onClick={() => fileInput.current?.click()}>
                    Replace
                  </button>
                  <button className="btn" onClick={startOver} title="Clear this image and your edits, here and from this browser’s storage">
                    Start over
                  </button>
                </div>
              </div>
            )}
            {source && (
              sessionNote && (
                <p className="border-b border-rule px-5 py-2 text-[12px] text-ink-faint" data-session={sessionNote} data-phone="image">
                  {sessionNote === 'restored' ? 'Restored from your last visit. ' : ''}Your image and edits are kept in this browser only, so a reload doesn’t lose them.
                </p>
              )
            )}
    </>
  )
  /** The studio shell: a wide screen with a trace open (components/Studio.tsx). */
  const studio = docked && wide
  const modes: WorkMode[] = [...(cleanable ? (['clean'] as const) : []), 'trace', 'edit', ...(wide ? (['sticker'] as const) : [])]
  const editedDot = (
    <span className="inline-block size-1.5 rounded-full bg-accent" data-edited="">
      <span className="sr-only">(edited)</span>
    </span>
  )
  const statusLine =
    status.kind === 'tracing' ? (
      'Tracing…'
    ) : status.kind === 'done' ? (
      `Traced in ${status.ms.toLocaleString()} ms${fresh ? '' : ', optimizing…'}`
    ) : status.kind === 'opened' ? (
      `Opened the SVG${fresh ? '' : ', optimizing…'}`
    ) : status.kind === 'error' ? (
      <span className="text-accent">{status.message}</span>
    ) : null
  /** The panel shows whenever something in it is waiting for an answer, open or not. */
  const outsidePrompt = !!(source?.svg && source.svg.outside > 0 && !source.svg.outsideChoice)
  const panelShown = panel.open || !!pending || outsidePrompt
  /** The context bar, under the header: the tool in hand and its options, in reach with the panel shut. */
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
  const contextBar = (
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
  const toolRow = workMode === 'edit' ? editTools.find((t) => t.id === tool) : workMode === 'clean' ? cleanTools.find((t) => t.id === cleanTool) : undefined
  const panelItems: PanelItem[] =
    workMode === 'sticker'
      ? [{ id: 'sticker', label: 'Sticker & cut lines' }]
      : workMode === 'edit'
        ? [{ id: 'tool', label: `${toolRow?.label ?? 'Tool'} options`, icon: toolRow?.icon }, { id: 'shapes', label: 'Layers' }, { id: 'colors', label: 'Colors' }]
        : workMode === 'clean'
          ? [{ id: 'tool', label: `${toolRow?.label ?? 'Tool'} options`, icon: toolRow?.icon }, { id: 'rotate', label: 'Rotate and flip' }, { id: 'levels', label: 'Levels' }, { id: 'cleaned', label: 'Cleaned image' }]
          : source?.svg
            ? []
            : [{ id: 'type', label: 'What is it?' }, { id: 'prepare', label: 'Prepare' }, { id: 'adjust', label: 'Adjust' }]
  const pickPanel = (id: string) => {
    if (panelShown && openRows[workMode] === id) return setPanel({ open: false })
    openRow(workMode, id)
    setPanel({ open: true })
  }

  return (
    <div
      className={`flex flex-col ${docked ? 'h-full' : 'min-h-full lg:h-full'}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      // Off the page (no relatedTarget, or one outside it): a drag out of a child never reaches the root itself.
      onDragLeave={(e) => {
        const to = e.relatedTarget as Node | null
        if (!to || !e.currentTarget.contains(to)) setDragOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        // A batch is open (and modal): drops onto it are ignored, not traced behind it.
        if (batch) return
        const files = [...e.dataTransfer.files]
        if (files.length > 1) setBatch(files)
        else if (files[0]) open(files[0])
      }}
    >
      {/* On a phone the page scrolls under it until a trace opens; then the layout fits the screen. */}
      <header className="sticky top-0 z-30 shrink-0 lg:static">
      <div className="app-header flex h-14 items-center justify-between border-b border-rule bg-header px-4 lg:px-5">
        <div className={`flex min-w-0 gap-3 ${studio ? 'items-center' : 'items-baseline'}`}>
          <h1 className="shrink-0 leading-none">
            {/* The landing page and docs live beside the app, at the site root. */}
            <a href="/" className="wordmark rounded-sm hover:text-ink-muted" title="Inlay home">
              {/* The mark from brand/mark-dark.svg; its square turns green in the light theme (brand/mark.svg). */}
              <svg className="logo-mark" viewBox="0 0 128 128" aria-hidden="true">
                <path className="logo-mark-square" d="M0 0H128V56A72 72 0 0 0 56 128H0Z" />
                <path d="M128 56V128H56A72 72 0 0 1 128 56Z" fill="#f2c230" />
              </svg>
              Inlay
            </a>
          </h1>
          {!studio && <p className="hidden text-[13px] text-ink-muted sm:block">Image to SVG, in your browser.</p>}
          {/* The studio's bar, on a wide screen with a trace open: the image, the mode and the view as dropdowns, then Undo and Redo. A phone has these in its dock and panel. */}
          {studio && source && (
            <div className="flex min-w-0 items-center gap-2" data-workspace={workMode}>
              <FileMenu name={fileBase}>{fileBlock}</FileMenu>
              <span aria-hidden="true" className="h-5 w-px shrink-0 bg-rule" />
              <PickMenu
                name="Mode"
                value={workMode}
                data={modes.join(' ')}
                onPick={chooseMode}
                mark={detached && workMode !== 'edit' ? editedDot : undefined}
                items={modes.map((m) => ({ id: m, label: MODE_LABEL[m], hint: MODE_HINT[m], mark: m === 'edit' && detached ? editedDot : undefined }))}
              />
              {workMode !== 'clean' && (
                <PickMenu
                  name="View"
                  value={mode}
                  onPick={(v) => {
                    viewChosen.current = true
                    setMode(v)
                  }}
                  items={VIEWS.map(([id, label]) => ({ id, label, hint: COMPARE_HINT[id] }))}
                />
              )}
              {workMode !== 'clean' && (
                <RulerMenu
                  on={rulerPref.on}
                  guidesShown={rulerPref.guides}
                  guides={guides.length}
                  unit={rulerPref.unit}
                  keys={`${SHIFT} R`}
                  onRulers={(on) => setRulerPref({ ...rulerPref, on })}
                  onGuidesShown={(g) => setRulerPref({ ...rulerPref, guides: g })}
                  onClear={() => setGuides([])}
                  onUnit={(unit) => setRulerPref({ ...rulerPref, unit })}
                />
              )}
              {workMode !== 'trace' && (
                <div role="group" aria-label="History" className="flex shrink-0 gap-0.5">
                  <IconButton label="Undo" hint={`Undo (${UNDO_KEYS})`} disabled={history.past.length === 0} onClick={() => historyStep('undo')}>
                    <UndoIcon />
                  </IconButton>
                  <IconButton label="Redo" hint={`Redo (${REDO_KEYS})`} disabled={history.future.length === 0} onClick={() => historyStep('redo')}>
                    <RedoIcon />
                  </IconButton>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 text-[13px]">
          {/* A phone's undo and redo: on a wide screen they are in the mode bar above the canvas. */}
          {docked && workMode !== 'trace' && (
            <div role="group" aria-label="History" className="flex gap-0.5 lg:hidden">
              <IconButton label="Undo" disabled={history.past.length === 0} onClick={() => historyStep('undo')}>
                <UndoIcon />
              </IconButton>
              <IconButton label="Redo" disabled={history.future.length === 0} onClick={() => historyStep('redo')}>
                <RedoIcon />
              </IconButton>
            </div>
          )}
          <span className="hidden lg:contents">
            <IconButton label="Keyboard shortcuts" hint="Keyboard shortcuts (?)" aria-keyshortcuts="?" onClick={() => setShortcutsOpen(true)}>
              <KeyboardIcon />
            </IconButton>
            <IconButton label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={toggle}>
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            </IconButton>
          </span>
          <Support />
          <MoreMenu theme={theme} onTheme={toggle} supportUrl={SUPPORT_URL} />
          {studio &&
            (workMode === 'clean' ? (
              <DownloadSplit label="Download PNG" disabled={false} onDownload={downloadCleanPng} onOptions={() => setExportOpen(true)} data={{ 'data-download-png': '' }} />
            ) : (
              <DownloadSplit label="Download SVG" disabled={!trace || stickerBusy} onDownload={download} onOptions={() => setExportOpen(true)} />
            ))}
        </div>
      </div>
      {/* The context bar belongs to the banner: the tool in hand and its options, on a wide screen with a trace open. */}
      {studio && contextBar}
      </header>

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      {studio && doc && (
        <ExportDialog
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          name={fileBase}
          sticker={stickerSettings ? `sticker${stickerSettings.cutLine ? ' with a cut line' : ''}` : null}
          size={size}
          aspect={doc.width / doc.height}
          onSize={(s) => setExportSize({ width: s.width, unit: s.unit })}
          onReset={() => setExportSize(null)}
          isDefault={exportSize === null}
          disabled={!trace || stickerBusy}
          onSvg={download}
          onCopy={copy}
          copied={copied}
          onPng={downloadPng}
          maxPixels={MAX_PNG_PIXELS}
          pngError={pngError}
          onPdf={downloadPdf}
          onEps={downloadEps}
          onDxf={downloadDxf}
          onCut={downloadCut}
          cutOverlaps={cutOverlaps}
          onLayers={downloadLayers}
          onObjects={downloadObjects}
          objectsError={objectsError}
          onSwatches={downloadSwatches}
          hasSwatches={shown.length > 0 || !!edits.background}
        />
      )}
      {guideOpen && (
        <Guide
          source={source && !source.svg ? source : null}
          name={fileBase}
          loading={!!source && !trace && status.kind !== 'error'}
          error={loadError ?? (status.kind === 'error' ? status.message : null)}
          onChoose={() => fileInput.current?.click()}
          onSample={openSample}
          sampleLook={sampleOpen?.look ?? null}
          settings={settings}
          presetPicked={presetPicked}
          // An image opened in the guide starts on its best guess with the clean-up steps on:
          // AI upscaling for a small image, and Remove blur (which leaves a sharp image alone).
          onGuideStart={(id) => source && !source.svg && choosePreset(id, { ...bestSettings(Math.max(source.bitmap.width, source.bitmap.height), id, sampleOpen?.settings), recogniseText: false, ...useCase?.settings(id) })}
          useCase={useCase}
          smoothed={smoothedNow}
          smallImage={!!source && Math.max(source.bitmap.width, source.bitmap.height) < UPSCALE_BELOW}
          finer={!base || canTraceFiner(base, maxTraceEdge(settings.preset)) ? 'yes' : Math.max(base.bitmap.width, base.bitmap.height) < UPSCALE_BELOW ? 'small' : 'large'}
          // A job's setup follows the look: picking another card keeps its Tidier specks and so on.
          onPreset={(id) => choosePreset(id, useCase?.settings(id))}
          onSettings={changeSettings}
          plainSvg={plainSvg}
          svg={svg}
          working={prepStatus ? STAGE[prepStatus.stage] : status.kind === 'tracing' ? 'Tracing' : null}
          workingLine={!prepStatus && status.kind === 'tracing' ? traceLine : null}
          textFound={wantText && preparedNow ? (preparedNow.text.length ? `Set as type: ${fontsUsed(preparedNow.text)}.` : 'No text matched a font well enough, so it’s traced.') : null}
          prepError={prepError}
          stats={stats}
          found={traced && tracedWith ? { settings: tracedWith, colors: inksOf(traced).length } : null}
          inks={stickerInks}
          sticker={stickerSettings}
          onSticker={(next, key) => commit((e) => ({ ...e, sticker: next }), key ?? null)}
          marginLabel={stickerSettings && doc ? marginLabel(stickerSettings, side, doc.width, size) : ''}
          stickerBusy={stickerBusy}
          stickerError={stickerError}
          onDownload={(kind) => {
            // A finished guided trace: once per image.
            if (source) track('guided', source.name)
            void (kind === 'svg' ? download() : kind === 'png' ? downloadPng(2, 300) : kind === 'pdf' ? downloadPdf() : kind === 'dxf' ? downloadDxf() : downloadLayers())
          }}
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
      )}
      {batch && <BatchDialog key={batch.map((f) => f.name).join('|')} files={batch} settings={settings} onClose={() => setBatch(null)} onSave={(zip) => {
            track('batch')
            save(zip, `inlay-${settings.preset}-${batch.length}.zip`)
          }} />}

      <input
        ref={fileInput}
        type="file"
        accept={ACCEPTED.join(',')}
        multiple
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          if (files.length > 1) setBatch(files)
          else if (files[0]) open(files[0])
          e.target.value = ''
        }}
      />

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row" data-traces={traceCount}>
        {/* ---- Work surface ---- */}
        {/* On a phone with a trace, a fixed share of the screen, the panel scrolling under it; before one, the drop zone. */}
        <div
          ref={canvasColumn}
          className={`relative flex min-w-0 flex-col lg:min-h-0 lg:flex-1 ${docked ? (panelDown ? 'min-h-0 flex-1' : 'h-[46svh] shrink-0 lg:h-auto') : 'min-h-[52vh] flex-1'}`}
        >
          {source && trace ? (
            <>
              <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                {/* Docked down the left edge in every mode, so the canvas keeps its place when the mode changes. */}
                {wide && modeRail}
                <div className="relative min-h-0 flex-1" data-stage="" data-rulers={rulersOn ? '' : undefined} style={{ '--ruler': rulersOn ? `${RULER_PX}px` : '0px', '--panel-room': studio && panelShown ? `${PANEL_W}px` : '0px' } as CSSProperties}>
                  {picking && (
                    <div role="status" className="absolute top-[calc(var(--ruler)+0.75rem)] left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-md border border-rule bg-paper px-3 py-2 text-[13px] shadow-md" data-picking={picking.target}>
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
                    <Suspense fallback={null}>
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
                        mask={cleanMask}
                        focus={cleanFocus}
                      />
                    </Suspense>
                  )}
                  <Canvas
                    imageUrl={(traceSource ?? source).url}
                    paths={sticker ? drawn.filter((p) => artIds.has(p.id)) : drawn}
                    locked={lockedSet}
                    width={doc!.width}
                    height={doc!.height}
                    mode={mode}
                    zoom={zoom}
                    naturalWidth={(base ?? source).originalWidth}
                    onZoom={setZoom}
                    onFitScale={setFitScale}
                    tool={tool}
                    overlays={overlays}
                    background={edits.background}
                    sticker={sticker}
                    selectedIds={selectedIds}
                    selectedNodes={selectedNodes}
                    axis={axis}
                    onSelect={select}
                    onSelectNodes={selectNodes}
                    onMarquee={onMarquee}
                    onEnterNodes={enterNodes}
                    onDragNode={onDragNode}
                    snapping={snapping}
                    onTransform={onTransform}
                    onAddNode={onAddNode}
                    picking={!!picking}
                    onPick={onPick}
                    view={wide && viewMode && viewTool !== 'pick' ? viewTool : null}
                    gradient={{
                      line: gradientLine,
                      radial: selectionGradient?.type === 'radial',
                      onLine: (a, b) => changeGradient((g) => withLine(g, a, b), `gradient-line-${gradientSeq.current}`),
                      onDone: () => gradientSeq.current++,
                    }}
                    onFill={(at) => void fillAt(at)}
                    onAxis={moveAxis}
                    draw={{ shape, colour: fillColour, strokeWidth: drawStroke, onDrawn, eraserWidth, onErase, onKnife, penCommand, onPenNodes: setPenNodes }}
                    rulers={rulersOn ? { guides, onGuides: setGuides, hideGuides: !rulerPref.guides, per: rulerPref.unit === 'px' || !doc ? 1 : convert(size.width, size.unit, rulerPref.unit) / doc.width } : null}
                  />
                  {busy && (
                    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
                      <div key={busy} role="status" className="busy flex items-center gap-2.5 rounded-full border border-rule bg-paper px-4 py-2 text-[13.5px] font-medium shadow-md" data-busy={busy}>
                        <span className="spinner" aria-hidden="true" />
                        {/* A trace says what the tracer is up to, lightly; a screen reader hears "Tracing" once, not every line. */}
                        {busy === 'Tracing' && traceLine ? (
                          <>
                            <span className="sr-only">Tracing…</span>
                            <span aria-hidden="true" data-trace-line="">
                              {traceLine}…
                            </span>
                          </>
                        ) : (
                          `${busy}…`
                        )}
                      </div>
                    </div>
                  )}
                  {/* A phone's Edit tool settings, along the foot of the canvas so they show with the panel tucked away. */}
                  {docked && !wide && workMode === 'edit' && (
                    <ToolBar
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
                      onMore={() => reveal('#panel-edit')}
                      nodes={{ shape: !!editing, selected: selectedNodes.length, onDelete: deleteSelection, onOp: (op) => nodeOp(op) }}
                    />
                  )}
                </div>
              </div>
              {/* One row, the same height as the sidebar's footer beside it (lg): the overlays and zoom on the left (a wide screen has
                  Split, Difference and Vector above, beside the modes). The hint shows where there's room for it, at the right
                  (each view's button carries it as a tooltip too), and shortens rather than wrapping. */}
              {/* A phone's panel starts here, under the canvas: its grip, then this row. */}
              <PanelHandle down={panelDown} onDown={setPanelDown} column={canvasColumn} aside={aside} keepBar={workMode === 'clean'} />
              <div className={`${workMode === 'clean' ? 'hidden lg:flex' : 'flex'} flex-wrap items-center justify-between gap-x-3 gap-y-2 border-rule px-4 py-2 lg:border-t lg:h-13 lg:flex-nowrap lg:justify-start lg:gap-x-5 lg:py-0`} data-status-strip="">
                {!wide && (
                  <div className="flex items-center gap-1.5">
                    {compare}
                    {rulerToggle}
                  </div>
                )}
                {/* A wide screen's status strip: what was made, the overlays and zoom, and the links out. */}
                {wide && (
                  <div className="num flex min-w-0 shrink items-baseline gap-x-3 whitespace-nowrap" aria-live="polite">
                    <span data-stat="paths">{stats ? `${stats.paths.toLocaleString()} paths` : '—'}</span>
                    <span data-stat="nodes">{stats ? `${stats.nodes.toLocaleString()} nodes` : '—'}</span>
                    <span data-stat="size">{stats ? formatBytes(stats.bytes) : '—'}</span>
                    <span className="min-w-0 truncate text-ink-faint">{statusLine}</span>
                  </div>
                )}
                {/* A phone keeps Download up here, beside the views, and the overlays in the bar below with the stats. */}
                {wide ? workMode !== 'clean' && overlayToggles : downloadButton}
                {workMode !== 'clean' && (
                  <span className="hidden sm:contents">
                    <ZoomControl zoom={zoom} fit={fitScale} onZoom={setZoom} />
                  </span>
                )}
                {wide && (
                  <nav aria-label="About Inlay" className="ml-auto flex shrink-0 items-center gap-4 text-[12px] text-ink-muted">
                    {/* New tabs, so a trace in progress stays open. */}
                    <a href="/docs/overview/" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
                      Docs
                    </a>
                    <a href="/privacy/" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
                      Privacy
                    </a>
                    <a href="https://github.com/mtblck/inlaytrace" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
                      Source
                    </a>
                  </nav>
                )}
              </div>
            </>
          ) : (
            <Empty
              editFirst={editEntry}
              loading={!!source && !trace && status.kind !== 'error'}
              line={traceLine}
              error={loadError ?? (status.kind === 'error' ? status.message : null)}
              onChoose={() => fileInput.current?.click()}
              onSample={openSample}
              onGuide={() => setGuideOpen(true)}
            />
          )}
          {dragOver && (
            <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-lg border-2 border-dashed border-accent bg-paper/80 text-[15px] font-medium text-accent">
              Drop to trace
            </div>
          )}
        </div>

        {/* ---- Controls ---- */}
        <aside
          ref={aside}
          className={`flex w-full shrink-0 flex-col border-rule lg:pb-0 ${studio ? 'lg:relative lg:w-12' : 'lg:w-[340px] lg:border-l'} ${docked ? (panelDown ? 'pb-(--dock-h) lg:flex-none lg:overflow-visible' : 'min-h-0 flex-1 overflow-y-auto pb-[calc(var(--dock-h)+24px)] lg:flex-none lg:overflow-visible') : ''}`}
          data-panel={docked && panelDown ? (workMode === 'clean' ? 'down' : 'gone') : undefined}
          data-phone-show={docked && workMode === 'trace' && !source?.svg ? phoneView : undefined}
        >
          {studio && <PanelRail items={panelItems} open={openRows[workMode] ?? null} shown={panelShown} onPick={pickPanel} onToggle={() => setPanel({ open: !panelShown })} panelId="studio-panel" />}
          {/* On a wide screen with a trace open, the panel: it opens over the canvas, to the left of the icon rail, and stops above the status strip. A phone's panel is the column itself. */}
          <div
            id="studio-panel"
            hidden={studio && !panelShown}
            className={studio ? 'max-lg:contents lg:absolute lg:top-0 lg:right-full lg:bottom-13 lg:z-20 lg:flex lg:w-(--panel-w) lg:flex-col lg:border-b lg:border-l lg:border-rule lg:bg-paper lg:shadow-[-8px_0_24px_rgb(0_0_0/0.18)]' : 'contents'}
            style={{ '--panel-w': `${PANEL_W}px` } as CSSProperties}
            data-studio-panel={studio ? (panelShown ? 'open' : 'closed') : undefined}
          >
          {/* A phone's stats bar at the top of the panel, with the overlays (Download is above it, beside the views), or in
              Clean up, which has no views, Download itself. On a wide screen these are in the column's foot. */}
          {docked && !wide && (
            <div className="sticky top-0 z-10 flex min-h-14 items-center gap-3 border-b border-rule bg-paper px-4 py-2" data-export-bar="">
              <span className="num min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" aria-live="polite">
                {dockNote ?? (stats ? `${stats.paths.toLocaleString()} paths · ${formatBytes(stats.bytes)}` : 'Tracing…')}
              </span>
              {workMode === 'clean' ? downloadButton : overlayToggles}
            </div>
          )}
          {/* On a phone the whole aside scrolls (docked), so this must not shrink inside it. */}
          <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            <RowsProvider open={openRows[workMode]} onOpen={(id) => openRow(workMode, id)}>
            {!wide && fileBlock}
            {source?.svg && source.svg.outside > 0 && !source.svg.outsideChoice && !pending && (
              <div role="alertdialog" aria-labelledby="outside-msg" className="border-b border-rule bg-accent-dim px-5 py-4" data-svg-outside={source.svg.outside}>
                <p id="outside-msg" className="text-[13.5px] text-ink">
                  {source.svg.outside === 1 ? 'One shape sits' : `${source.svg.outside} shapes sit`} outside this SVG’s artboard, so the file never shows {source.svg.outside === 1 ? 'it' : 'them'}. Delete {source.svg.outside === 1 ? 'it' : 'them'}, or keep {source.svg.outside === 1 ? 'it' : 'them'} and grow the artboard to show everything?
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {/* With every shape outside, deleting would leave nothing to edit. */}
                  {source.svg.outside < source.svg.trace.paths.length && (
                    <button className="btn btn-primary" autoFocus onClick={() => chooseOutside('delete')}>
                      Delete {source.svg.outside === 1 ? 'it' : 'them'}
                    </button>
                  )}
                  <button className={source.svg.outside < source.svg.trace.paths.length ? 'btn' : 'btn btn-primary'} onClick={() => chooseOutside('keep')}>
                    Keep and grow the artboard
                  </button>
                </div>
              </div>
            )}
            {pending && (
              <div role="alertdialog" aria-labelledby="pending-msg" className="border-b border-rule bg-accent-dim px-5 py-4">
                <p id="pending-msg" className="text-[13.5px] text-ink">
                  {pending.message}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      const run = pending.run
                      setPending(null)
                      run()
                    }}
                  >
                    {pending.confirm}
                  </button>
                  <button className="btn" autoFocus onClick={() => setPending(null)}>
                    Keep editing
                  </button>
                </div>
              </div>
            )}
            {cleanable && (
              <div role="group" id="panel-clean" aria-label="Clean up options" hidden={!doc || workMode !== 'clean'}>
                {workMode === 'clean' && (
                  <Suspense fallback={null}>
                    <CleanPanel
                      source={source}
                      ops={cleanup}
                      onOps={editCleanup}
                      tool={cleanTool}
                      draft={cropDraft}
                      onDraft={setCropDraft}
                      onApplyCrop={applyCrop}
                      showOriginal={showOriginal}
                      onShowOriginal={setShowOriginal}
                      pending={cleanupPending}
                      onSave={save}
                      fileBase={fileBase}
                      brush={brush}
                      onBrush={setBrush}
                      inks={inks}
                      picking={cleanPick}
                      onPicking={setCleanPick}
                      fill={fillSettings}
                      onFill={setFillSettings}
                      wand={wand}
                      onWand={setWand}
                      mask={!settings.removeBackground ? 'off' : cleanMask ? 'ready' : cleanupPixelJson !== tracedPixelJson ? 'stale' : 'working'}
                    />
                  </Suspense>
                )}
              </div>
            )}
            <div role="group" id="panel-edit" aria-label="Edit options" hidden={!doc || workMode !== 'edit'}>
            {doc && axis && (
              <EditPanel
                tool={tool}
                fillFields={<BucketFields colour={fillColour} onColour={setFillColour} inks={shownInks} busy={filling} error={fillError} />}
                gradientFields={<GradientFields {...gradientProps} />}
                draw={{
                  shape,
                  onShape: setShape,
                  strokeWidth: drawStroke,
                  onStrokeWidth: setDrawStroke,
                  colour: fillColour,
                  onColour: setFillColour,
                  inks: shownInks,
                  onPick: () => setPicking((p) => (p?.target === DRAW_COLOUR ? null : { target: DRAW_COLOUR })),
                  picking: picking?.target === DRAW_COLOUR,
                  penNodes,
                  onPenCommand: (kind) => setPenCommand((c) => ({ kind, seq: (c?.seq ?? 0) + 1 })),
                }}
                cut={{ eraserWidth, onEraserWidth: setEraserWidth, error: cutError, note: cutNote, selected: selectedIds.length, busy: cutting }}
                detached={detached}
                selection={
                  selectedPaths.length
                    ? { key: selectedIds.join(' '), shapes: selectedPaths.length, nodes: editingSubs ? nodeCount(editingSubs) : 0, selectedNodes: tool === 'nodes' ? selectedNodes.length : 0, box: selectionBox }
                    : null
                }
                onDeleteSelection={deleteSelection}
                onGroup={groupSelection}
                onUngroup={ungroupSelection}
                onBreakApart={breakable ? breakApartSelection : undefined}
                onGroupObjects={groupObjects}
                onAlign={alignSelection}
                onDistribute={distributeSelection}
                snapping={snapping}
                onSnapping={setSnapping}
                objectsNote={objectsNote}
                onArrange={arrangeSelection}
                onCombine={combineSelection}
                grouped={!!doc && doc.paths.some((p) => p.group && selectedIds.includes(p.id))}
                onBox={setBox}
                onBoxDone={boxDone}
                onNodeOp={nodeOp}
                shareEdges={shareEdges}
                onShareEdges={setShareEdges}
                nodeNote={nodeNote}
                selectionNodes={nodesOfSelection}
                simplifyPreview={simplifyPreview}
                onSimplify={simplifySelection}
                onRotate={rotateSelection}
                onFixInImage={cleanable ? fixInImage : undefined}
                axis={axis}
                width={doc.width}
                height={doc.height}
                onAxis={moveAxis}
                strokes={strokes}
                detected={detected?.axis ?? null}
                mirroring={mirroring}
                mirrorError={mirrorError}
                onMirror={mirror}
              />
            )}
            {doc && tool === 'select' && selectedShown.length > 0 && (
              <StyleFields key={selectedIds.join(' ')} paths={selectedShown} defaultStroke={Math.max(1, Math.round(Math.max(doc.width, doc.height) / 200))} onStyle={styleSelection} />
            )}
            {doc && workMode === 'edit' && (
              <ShapesList paths={shown} hidden={hiddenSet} locked={lockedSet} selected={selectedSet} onSelect={select} onFlag={flagShapes} onGroup={groupSelection} onUngroup={ungroupSelection} groups={doc?.groups} onSelectIds={selectIds} onRename={(what, id, name) => editDoc((d) => (what === 'group' ? renameGroup(d, id, name) : renamePath(d, id, name)))} />
            )}
            {doc && (
              <Inks
                inks={inks}
                edits={edits.inks}
                selectedInk={selectedPaths.length === 1 ? selectedPaths[0].fill : null}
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
              />
            )}
            </div>
            <div role="group" id="panel-trace" aria-label="Trace options" hidden={!!doc && workMode !== 'trace'}>
              {source?.svg ? (
                <SvgOpened svg={source.svg} onTrace={() => traceInstead()} />
              ) : (
              <Controls
                settings={settings}
                onChange={changeSettings}
                onPreset={choosePreset}
                onGuide={() => setGuideOpen(true)}
                suggest={suggest}
                shaded={shadedNow}
                measuredStroke={settings.preset === 'centerline' && settings.strokeWidth === 0 ? (trace?.paths[0]?.stroke ?? null) : null}
                prep={{ smallImage: !!base && Math.max(base.bitmap.width, base.bitmap.height) < UPSCALE_BELOW, finer: !!base && settings.preset !== 'pixel' && canTraceFiner(base, maxTraceEdge(settings.preset)), textPreset: canSetText(settings.preset), smoothable: canSmooth(settings.preset), blurry, smoothed: smoothedNow && canSmooth(settings.preset), text: wantText && preparedNow ? preparedNow.text : null, status: prepStatus, error: prepError }}
                currentBytes={stats?.bytes ?? null}
                sizeRun={sizeRun}
                onFindSize={findSize}
                onApplySize={applySize}
                onCancelSize={cancelSize}
                pickingOwn={picking?.target === OWN_COLORS}
                onPickOwn={() => setPicking((p) => (p?.target === OWN_COLORS ? null : { target: OWN_COLORS }))}
              />
              )}
            </div>
            {/* The finish and the other ways out, rows like the mode's own; on a phone, the dock's Export view. */}
            {source && doc && (!studio || workMode === 'sticker') && (
              <Row
                id="sticker"
                title="Sticker & cut lines"
                phone="export"
                summary={stickerSettings ? `${STICKER_SHAPES.find((t) => t.id === stickerSettings.shape)?.label ?? ''}, ${marginLabel(stickerSettings, side, doc.width, size)}${stickerSettings.cutLine ? ' · cut line' : ''}` : 'Off'}
              >
                <StickerPanel
                  sticker={stickerSettings}
                  onChange={(next, key) => commit((e) => ({ ...e, sticker: next }), key ?? null)}
                  inks={stickerInks}
                  marginLabel={stickerSettings ? marginLabel(stickerSettings, side, doc.width, size) : ''}
                  busy={stickerBusy}
                  error={stickerError}
                />
              </Row>
            )}
            {source && !studio && (
              <Row id="export" title="Export" phone="export" summary={`SVG · ${size.width.toLocaleString()} × ${size.height.toLocaleString()} ${size.unit}`}>
                <div className="grid grid-cols-2 gap-2" id="export">
                  <button className="btn" disabled={!trace || stickerBusy} onClick={copy}>
                    {copied ? 'Copied' : 'Copy SVG'}
                  </button>
                  <button className="btn" disabled={!trace} onClick={downloadLayers} title="One SVG per ink, in a .zip">
                    Layers (.zip)
                  </button>
                  <button className="btn col-span-2" disabled={!trace} onClick={downloadObjects} title="One SVG per object (each icon or sticker), cropped to it, in a .zip" data-objects-zip="">
                    Objects (.zip)
                  </button>
                  {objectsError && (
                    <p role="alert" className="col-span-2 text-[12.5px] text-accent">
                      {objectsError}
                    </p>
                  )}
                </div>
                {doc && (
                  <ExportOptions
                    size={size}
                    aspect={doc.width / doc.height}
                    onSize={(s) => setExportSize({ width: s.width, unit: s.unit })}
                    maxPixels={MAX_PNG_PIXELS}
                    pngError={pngError}
                    onReset={() => setExportSize(null)}
                    isDefault={exportSize === null}
                    disabled={!trace || stickerBusy}
                    onPng={downloadPng}
                    onPdf={downloadPdf}
                    onEps={downloadEps}
                    onDxf={downloadDxf}
                    onCut={downloadCut}
                    cutOverlaps={cutOverlaps}
                    onSwatches={downloadSwatches}
                    hasSwatches={shown.length > 0 || !!edits.background}
                  />
                )}
              </Row>
            )}
            </RowsProvider>
          </div>

          {/* Pinned to the foot of the column on desktop, never folded: what was made, and the way out. On a phone the
              stats show in the Export view, and Download is in the bar above the panel. */}
          {source && !studio && (
            <div className="border-t border-rule bg-paper px-5 py-3" data-phone="export" data-rail-foot="">
              <div className="num flex min-h-[1.25em] items-baseline justify-between gap-3" aria-live="polite">
                <span data-stat="paths">{stats ? `${stats.paths.toLocaleString()} paths` : '—'}</span>
                <span data-stat="nodes">{stats ? `${stats.nodes.toLocaleString()} nodes` : '—'}</span>
                <span data-stat="size">{stats ? formatBytes(stats.bytes) : '—'}</span>
              </div>
              <p className="num mt-1 min-h-[1.25em] text-ink-faint" aria-live="polite">
                {status.kind === 'tracing' && 'Tracing…'}
                {status.kind === 'done' && `Traced in ${status.ms.toLocaleString()} ms${fresh ? '' : ', optimizing…'}`}
                {status.kind === 'opened' && `Opened the SVG${fresh ? '' : ', optimizing…'}`}
                {status.kind === 'error' && <span className="text-accent">{status.message}</span>}
              </p>
            </div>
          )}

          </div>
          {/* Before a trace opens there is no status strip, so one quiet line ends the sidebar. A phone has these in the header's menu. */}
          {!studio && (
            <nav aria-label="About Inlay" className="hidden items-center justify-end gap-4 border-t border-rule px-5 py-2.5 text-[12px] text-ink-muted lg:flex lg:h-13 lg:py-0">
              <a href="/docs/overview/" target="_blank" rel="noopener" className="hover:text-ink">
                Docs
              </a>
              <a href="/privacy/" target="_blank" rel="noopener" className="hover:text-ink">
                Privacy
              </a>
              <a href="https://github.com/mtblck/inlaytrace" target="_blank" rel="noopener" className="hover:text-ink">
                Source
              </a>
            </nav>
          )}
        </aside>
      </main>

      {docked && <Dock modes={cleanable ? ['clean', 'trace', 'edit'] : ['trace', 'edit']} mode={workMode === 'sticker' ? 'trace' : workMode} onMode={chooseMode} edited={detached} slots={dockSlots} />}
    </div>
  )
}

/** The compare views, in a sentence each (the canvas footer). */
const COMPARE_HINT = {
  split: 'Original on the left, SVG on the right. Drag the handle.',
  difference: 'Black means the SVG matches. Bright areas are where it differs.',
  vector: 'The SVG on its own, over a check pattern where it is transparent.',
} as const

function Empty(props: { editFirst: boolean; loading: boolean; line: string | null; error: string | null; onChoose: () => void; onSample: (sample: Sample) => Promise<void>; onGuide: () => void }) {
  const [samples, setSamples] = useState(false)
  // Back from the samples puts focus back on the button that opened them.
  const tryButton = useRef<HTMLButtonElement>(null)
  const back = useRef(false)
  useEffect(() => {
    if (!samples && back.current) tryButton.current?.focus()
    back.current = false
  }, [samples])
  return (
    <div className="mat grid flex-1 place-items-center p-4 sm:p-6">
      <div className={`w-full rounded-2xl border-2 border-dashed border-on-mat/45 bg-mat-panel text-center ${samples ? 'max-w-xl px-4 py-6 sm:px-8 sm:py-8' : 'max-w-lg px-6 py-10 sm:px-10 sm:py-14'}`}>
        {props.loading ? (
          <p className="text-[15px] text-on-mat" aria-live="polite">
            {/* The tracer's step, told lightly (lib/traceLines); a screen reader hears "Tracing" once. */}
            {props.line ? (
              <>
                <span className="sr-only">Tracing…</span>
                <span aria-hidden="true" data-trace-line="">
                  {props.line}…
                </span>
              </>
            ) : (
              'Tracing…'
            )}
          </p>
        ) : samples ? (
          <>
            <SamplePicker
              tone="mat"
              onPick={props.onSample}
              onBack={() => {
                back.current = true
                setSamples(false)
              }}
            />
            {props.error && (
              <p role="alert" className="mt-4 text-[13.5px] text-mark">
                {props.error}
              </p>
            )}
          </>
        ) : (
          <>
            <h2 className="font-display text-[32px] leading-tight text-on-mat-strong sm:text-[42px]">{props.editFirst ? 'Drop an SVG to edit' : 'Drop an image here'}</h2>
            <p className="mx-auto mt-3 max-w-md text-[14.5px] leading-relaxed text-balance text-on-mat">
              {props.editFirst
                ? 'Or paste one, or choose a file. Its shapes open to edit. A PNG, JPG, WebP, GIF or BMP is traced into shapes first. It never leaves this device: everything runs in your browser.'
                : 'Or paste one, or choose a file. PNG, JPG, WebP, GIF or BMP to trace, or an SVG to edit; several at once to trace them all. It never leaves this device: everything runs in your browser.'}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button className="btn btn-primary h-11 px-5 text-[15px]" onClick={props.onChoose}>
                {props.editFirst ? 'Choose a file' : 'Choose an image'}
              </button>
              <button className="btn h-11 border-on-mat/50 bg-transparent px-5 text-[15px] text-on-mat-strong hover:bg-white/5" ref={tryButton} onClick={() => setSamples(true)}>
                Try a sample
              </button>
            </div>
            {!props.editFirst && (
              <p className="mt-6 border-t border-on-mat/25 pt-5 text-[14px] text-on-mat">
                New to tracing?{' '}
                <button className="font-semibold text-on-mat-strong underline underline-offset-2 hover:no-underline" onClick={props.onGuide} data-guide-me="">
                  Guide me through it
                </button>
                : pick a look by eye, tidy it up, and download.
              </p>
            )}
            {props.error && (
              <p role="alert" className="mt-4 text-[13.5px] text-mark">
                {props.error}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * − slider + and a readout, then Fit and 100%. The slider is logarithmic, so
 * each stretch of travel is the same ratio of zoom. Fit follows the window;
 * 100% is one original pixel per screen pixel.
 */
function ZoomControl({ zoom, fit, onZoom }: { zoom: Zoom; fit: number; onZoom: (z: Zoom) => void }) {
  const scale = effective(zoom, fit)
  const { min, max } = bounds(fit)
  const pct = `${Math.round(scale * 100)}%`
  const btn = 'num rounded px-1.5 py-1 hover:text-ink disabled:opacity-40'
  return (
    <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Zoom">
      <button className={`${btn} w-6`} onClick={() => onZoom(step(zoom, fit, -1))} disabled={scale <= min * 1.001} aria-label="Zoom out" title="Zoom out (⌘ −)">
        −
      </button>
      <input
        type="range"
        className="w-24 accent-[var(--c-accent)] sm:w-28 lg:max-xl:hidden"
        min={toSlider(min)}
        max={toSlider(max)}
        step="any"
        value={toSlider(scale)}
        onChange={(e) => onZoom(snap(fromSlider(Number(e.target.value)), fit))}
        aria-label="Zoom"
        aria-valuetext={pct}
      />
      <button className={`${btn} w-6`} onClick={() => onZoom(step(zoom, fit, 1))} disabled={scale >= max * 0.999} aria-label="Zoom in" title="Zoom in (⌘ =)">
        +
      </button>
      <span className="num w-12 text-right tabular-nums" aria-live="polite" data-zoom-readout="">
        {pct}
      </span>
      <button className={`${btn} ${zoom === null ? 'bg-paper-sunk text-ink' : ''}`} onClick={() => onZoom(null)} aria-pressed={zoom === null} title="Fit to window (⌘ 0)">
        Fit
      </button>
      <button className={`${btn} ${zoom === 1 ? 'bg-paper-sunk text-ink' : ''}`} onClick={() => onZoom(snap(1, fit))} aria-pressed={zoom === 1} title="Actual size (⌘ 1)">
        100%
      </button>
    </div>
  )
}

function OverlayToggle(props: { label: string; on: boolean; color: string; onToggle: (on: boolean) => void; onColor: (c: string) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-[13px]">
      <label className="flex cursor-pointer items-center gap-1.5">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={props.on} onChange={(e) => props.onToggle(e.target.checked)} />
        {props.label}
      </label>
      {/* The colour swatch waits for a wider screen, so a phone's compare row stays one line. */}
      <label className="relative hidden h-4 w-4 overflow-hidden rounded-sm border border-rule sm:block" style={{ background: props.color }} title={`${props.label} color`}>
        <input
          type="color"
          value={props.color}
          onChange={(e) => props.onColor(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          aria-label={`${props.label} overlay color`}
        />
      </label>
    </span>
  )
}

const ROWS_KEY = 'inlay:rail-rows'
/** The panel's width on a wide screen, where it opens over the canvas. */
const PANEL_W = 340
/** Align, as the context bar's icons: a line for the edge or center, and two bars against it. */
const BAR_ALIGN: [AlignHow, string, string][] = [
  ['left', 'Align left edges', 'M3 2v14M6 5h8v3H6zM6 10h5v3H6z'],
  ['centre', 'Align centers, side to side', 'M9 2v14M4 5h10v3H4zM6 10h6v3H6z'],
  ['right', 'Align right edges', 'M15 2v14M4 5h8v3H4zM7 10h5v3H7z'],
  ['top', 'Align top edges', 'M2 3h14M5 6h3v8H5zM10 6h3v5h-3z'],
  ['middle', 'Align middles, top to bottom', 'M2 9h14M5 4h3v10H5zM10 6h3v6h-3z'],
  ['bottom', 'Align bottom edges', 'M2 15h14M5 4h3v8H5zM10 7h3v5h-3z'],
]
/** Each tool in a line (the context bar's right end). */
const EDIT_HINT: Record<Tool, string> = {
  select: 'Click a shape to select it, Shift-click to add more. Drag to move.',
  nodes: 'Click a shape to show its nodes, then drag a node or its handles.',
  mirror: 'Drag the axis, then mirror one side onto the other.',
  fill: 'Click a shape, or a gap between shapes, to fill it with the color in hand.',
  gradient: 'Click a shape, then drag across it to set where its gradient starts and stops.',
  pen: 'Click for corners, drag for curves. Click the first node to close the shape.',
  shape: 'Drag to draw. Shift keeps it square, round or at 45°.',
  erase: 'Drag over shapes to rub them out.',
  knife: 'Drag a line across a shape to cut it in two.',
}
const CLEAN_HINT: Record<CleanTool, string> = {
  crop: 'Drag a box on the image, then crop to it.',
  straighten: 'Drag along a line that should be level or upright.',
  brush: 'Paint over gaps, holes and blotches before the trace.',
  eraser: 'Paint the background color over stray marks.',
  despeckle: 'Paint where noise and specks should be evened out.',
  heal: 'Paint over a mark to fill it in from the pixels around it.',
  fill: 'Click an area to fill it with the paint color.',
  wand: 'Click an area of one color to select it. Shift-click adds.',
  keep: 'Paint back in what Remove the background took.',
  remove: 'Paint away what Remove the background left.',
}
const VIEWS = [
  ['split', 'Split'],
  ['difference', 'Difference'],
  ['vector', 'Vector'],
] as const
/** Each mode, in a sentence (the Mode dropdown). */
const MODE_HINT: Record<WorkMode, string> = {
  clean: 'Fix the image before it is traced.',
  trace: 'Pick a look and tune the trace.',
  edit: 'Move, reshape and recolor the shapes.',
  sticker: 'Add a backing and a cut line for cutters and print shops.',
}
/** The row each of Trace's dock views opens on a phone. */
const PHONE_ROW: Record<PhoneView, string> = { image: 'prepare', type: 'type', tune: 'adjust', export: 'export' }

/** Safari's canvas limit, the smallest of the browsers': anything larger fails to draw. */
const MAX_PNG_PIXELS = 16_777_216

let svgoHere: Promise<typeof import('svgo/browser')> | undefined
async function optimizeHere(svg: string) {
  svgoHere ??= import('svgo/browser')
  const { optimize } = await svgoHere
  return optimize(svg, SVGO).data
}

function save(blob: Blob, name: string) {
  track('downloaded')
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** The Trace tab for an opened SVG: what came in, what didn't, and the way to trace it instead. */
function SvgOpened({ svg, onTrace }: { svg: NonNullable<Source['svg']>; onTrace: () => void }) {
  const fills = svg.trace.paths.filter((p) => !p.stroke).length
  const strokes = svg.trace.paths.length - fills
  return (
    <section className="space-y-3 border-b border-rule px-5 py-5" data-svg-opened="">
      <h2 className="text-[13.5px] font-medium">An SVG to edit</h2>
      <p className="text-[13px]">
        Opened {fills ? `${fills} ${fills === 1 ? 'shape' : 'shapes'}` : ''}
        {fills && strokes ? ' and ' : ''}
        {strokes ? `${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}` : ''}, ready in Edit mode. Nothing is traced: the SVG’s own paths are the drawing.
      </p>
      {svg.outsideChoice && (
        <p className="text-[12.5px]">
          {svg.outsideChoice === 'delete'
            ? `Left out ${svg.outside === 1 ? 'the shape' : `${svg.outside} shapes`} outside its artboard.`
            : `Grew the artboard to show ${svg.outside === 1 ? 'the shape' : `${svg.outside} shapes`} outside it.`}
        </p>
      )}
      {svg.notes.length > 0 && (
        <div className="text-[12.5px]" role="status">
          <p className="font-medium">Not kept as it was:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {svg.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
      <button className="btn w-full" onClick={onTrace}>
        Trace it as an image instead
      </button>
    </section>
  )
}

