/**
 * Everything the page's parts share: the open image and its session, the trace
 * pipeline, the edits and the tools, each from its own module, and the state
 * that ties them together (the mode, the view, the panel, what is waiting for
 * an answer). components/layout/ draws it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { settingsFor, type PresetId, type Settings } from '../engine/presets'
import { addColors, OWN_COLORS } from '../lib/colors'
import type { OutsideChoice } from '../lib/svgImport'
import { colourAt, manyColored, type Source } from '../lib/image'
import { normalizeHex, statsOf } from '../lib/svg'
import { buildSvg, docFromTrace, docOf, hasStrokes, inksOf, recolorInk, visiblePaths } from '../lib/doc'
import { centreAxis, type Axis } from '../lib/mirror'
import { SNAP_DEFAULT, type SnapSettings } from '../lib/snap'
import { addOp, BRUSH_DEFAULT, FILL_DEFAULT, MAX_OPS, type BrushSettings, type CleanupOp, type FillSettings } from '../lib/cleanup'
import type { CleanFocus, CleanTool, CropDraft } from '../components/CleanUp'
import { loadPaper } from '../lib/paper'
import type { Pt } from '../lib/pathdata'
import { usePersisted } from '../lib/persisted'
import type { Guide as RulerGuide } from '../lib/rulers'
import type { Zoom } from '../lib/zoom'
import { sampleFile, sampleNamed, type Sample } from '../lib/sample'
import { track } from '../lib/track'
import type { Overlays, Tool, ViewMode } from '../components/Canvas'
import { CLEAN_TOOLS, EDIT_TOOLS, useWide, type ViewTool, type WorkMode } from '../components/Workspace'
import type { RulerUnit } from '../components/Studio'
import type { ExportSize } from '../lib/vectorExport'
import { guideSkipped, kindOf, lookFor, openingSettings, withLook } from '../lib/guide'
import { useTraceLine } from '../lib/traceLines'
import { findUse } from '../lib/uses'
import { STAGE } from '../components/Controls'
import { save } from '../lib/save'
import { useTheme } from '../lib/theme'
import { useOptimized, usePipeline, useSticker } from './pipeline'
import { useGradientEdits } from './editing/useGradientEdits'
import { usePaperTools } from './editing/usePaperTools'
import { useSelection } from './editing/useSelection'
import { useShapeEdits } from './editing/useShapeEdits'
import { useExports } from './useExports'
import { useSavedSession, useSession, type OnOpened } from './useSession'
import { useSizeSearch } from './useSizeSearch'

import { DRAW_COLOUR } from '../lib/colors'

/** The parts of Trace's panel a phone shows one at a time (the dock's buttons). */
export type PhoneView = 'image' | 'type' | 'tune' | 'export'

const NO_CLEANUP: CleanupOp[] = []

/** Just these keys of `o`. */
const keysOf = <T extends object, K extends keyof T>(o: T, keys: K[]) => Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>

/** Logo's defaults, keeping your own colours: they're about what you can print, not this image. */
const keepOwnColors = (s: Settings): Settings => ({ ...settingsFor('logo'), ownColors: s.ownColors, useOwnColors: s.useOwnColors })
const ROWS_KEY = 'inlay:rail-rows'
/** The row each of Trace's dock views opens on a phone. */
const PHONE_ROW: Record<PhoneView, string> = { image: 'prepare', type: 'type', tune: 'adjust', export: 'export' }

export function useWorkspace() {
  const sizeSearch = useSizeSearch()
  const cancelSize = sizeSearch.cancel
  /** Several images dropped or chosen at once, waiting to be batch traced. */
  const [batch, setBatch] = useState<File[] | null>(null)

  const [settings, setSettings] = useState<Settings>(() => settingsFor('logo'))
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  /** Whether a preset was chosen for the image on screen; until one is, the guide starts it on its best guess. */
  const [presetPicked, setPresetPicked] = useState(false)
  /** The look the app opened the image on screen in, guessed from the image; null once you pick one, or when it wasn't guessed. */
  const [guessed, setGuessed] = useState<PresetId | null>(null)
  /** Whether you last picked a look other than the app's guess: later images then open in yours, with the guess only suggested. */
  const ownLook = useRef(false)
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
  // The note goes after a while, or once there is a selection or another mode (below).
  useEffect(() => {
    if (!dockNote) return
    const t = setTimeout(() => setDockNote(null), 5000)
    return () => clearTimeout(t)
  }, [dockNote])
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
  /** Whether the user has moved the axis since this image opened; until then a detected one replaces it. */
  const axisTouched = useRef(false)
  /** An action that would throw away shape edits, waiting for the user to confirm. */
  const [pending, setPending] = useState<{ message: string; confirm: string; run: () => void } | null>(null)
  const [overlays, setOverlays] = usePersisted<Overlays>('img-to-svg:overlays', { // key predates the rename; kept so settings survive
    paths: false,
    pathColor: '#c4451f',
    nodes: false,
    nodeColor: '#2f6fd6',
  })
  const [mode, setMode] = useState<ViewMode>('split')
  /** Screen px per original px, or null to fit; see lib/zoom. */
  const [zoom, setZoom] = useState<Zoom>(null)
  const [fitScale, setFitScale] = useState(1)
  const [dragOver, setDragOver] = useState(false)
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
  const fileInput = useRef<HTMLInputElement>(null)

  /** A new image on screen: its look, its settings and a fresh workspace. */
  const onOpened: OnOpened = (next, { restore, start }, previous) => {
    // A sample's own settings (the pumpkin poster's Recognize text and Trace at 2×) don't follow it to the next image.
    const after = sampleNamed(previous)?.settings
    resetTrace()
    setPresetPicked(!!restore || !!start?.picked)
    const guess = restore || start || next.svg || ownLook.current ? null : lookFor(next)
    setGuessed(guess)
    if (restore) {
      setSettings({ ...restore.settings, merge: restore.settings.merge ?? {} })
    } else if (start) {
      setSettings(start.settings)
    } else {
      // Merges name this image's colours; another image starts without them.
      // Smoothing turned off by hand was about that image's noise, and gradients about its shading: this one is measured afresh.
      setSettings((s) => {
        const kept = after ? { ...s, ...keysOf(settingsFor(s.preset), Object.keys(after) as (keyof Settings)[]) } : s
        const plain = kept.autoSmooth && kept.autoGradients ? kept : { ...kept, autoSmooth: true, autoGradients: true }
        const fresh = Object.keys(plain.merge).length ? { ...plain, merge: {} } : plain
        return guess ? openingSettings(fresh, guess, kindOf(next)) : fresh
      })
    }
    // An SVG sized in inches or mm exports at that size, as it was.
    setExportSize(next.svg?.size ?? null)
    setPicking(null)
    setSelectedIds([])
    setSelectedNodes([])
    setAxis(null)
    cancelSize()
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
  }
  // The SVG editor link starts empty, waiting for a file, rather than bringing back the last image;
  // so does a use-case page's link, which came to set up a new image for its job.
  const session = useSession({ restoreFirst: !editEntry && !useCase, onOpened })
  const { source, edits, commit, name: fileBase, setError: setLoadError } = session
  // A new image starts with the panel out.
  useEffect(() => setPanelDown(false), [source?.name])
  /** Rulers on the canvas (remembered in this browser), and the guides dragged out of them (for the open image only). */
  const [rulerPref, setRulerPref] = usePersisted<{ on: boolean; guides: boolean; unit: RulerUnit }>('inlay:rulers', { on: false, guides: true, unit: 'px' })
  const [guides, setGuides] = useState<RulerGuide[]>([])
  useEffect(() => setGuides([]), [source?.url])
  /** Undo or redo. A node selection is indices into a shape whose nodes may change, so it is cleared. */
  const historyStep = (dir: 'undo' | 'redo') => {
    session.step(dir)
    setSelectedNodes([])
  }

  // ---- From the image to its trace (state/pipeline) -------------------------------
  // Clean up (#199) edits the image before tracing, as a list of ops in the
  // edits (so Undo and the session carry it). The trace follows the list
  // outside the mode; inside it, the list it was traced from is held while the
  // canvas previews the new one, so leaving the mode re-traces once.
  const cleanup = edits.cleanup ?? NO_CLEANUP
  const [heldCleanup, setHeldCleanup] = useState<CleanupOp[] | null>(null)
  const tracedCleanup = workMode === 'clean' && heldCleanup ? heldCleanup : cleanup
  const pipeline = usePipeline(source, tracedCleanup, cleanup, settings, {
    onError: setLoadError,
    // Once per image, not per retrace as the settings change; never the sample or a restored session.
    onTraced: (s) => session.counted.current && track('traced', s.name),
    onSymmetry: (found) => {
      if (axisTouched.current) return
      // An untouched axis follows the image: the detected one, or (none
      // found) back to the center, since these pixels may be another size.
      if (!found) return setAxis(null)
      const { score: _, ...axis } = found
      setAxis(axis as Axis)
    },
  })
  const { client, base, trace, traceSource, traceText, status, prep, reset: resetTrace } = pipeline
  useSavedSession(session, settings, trace)

  // ---- Opening, and starting over ---------------------------------------------
  // A batch isn't the first file: whatever opens after it opens as usual.
  useEffect(() => {
    if (batch && editFirst.current) consumeEditEntry()
  }, [batch])
  /** Forget everything: the saved session and what's on screen. Always asks. */
  const startOver = () =>
    setPending({
      message: 'Start over? This clears the image and all your edits, here and from this browser’s storage. It can’t be undone.',
      confirm: 'Start over',
      run: () =>
        void session.clear(() => {
          resetTrace()
          setSelectedIds([])
          setSelectedNodes([])
          setSettings(keepOwnColors)
          ownLook.current = false
          setExportSize(null)
          setPicking(null)
        }),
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
  const chooseOutside = (choice: OutsideChoice) => {
    const run = () => void session.reopen(choice)
    const edited = edits.doc !== null || edits.background !== null || edits.inks.removed.length > 0 || Object.keys(edits.inks.recolor).length > 0
    if (edited) setPending({ message: 'Opening the SVG again discards your edits. This can’t be undone.', confirm: choice === 'delete' ? 'Discard and delete them' : 'Discard and keep them', run })
    else run()
  }

  const { open: openNow, fetchFile } = session
  const open = useCallback(
    (file: Blob, name?: string) => guard('Opening another image discards your edits. This can’t be undone.', 'Discard and open', () => void openNow(file, name)),
    [guard, openNow],
  )

  /**
   * A sample opens on its own look, with your own colors kept. In the guide
   * the look is its best guess instead (Guide's sampleLook), so it gets the guide's
   * settings as any image opened there does.
   */
  const openSample = async (sample: Sample) => {
    const file = await fetchFile(() => sampleFile(sample), 'The sample could not be loaded.')
    if (!file) return
    const settings = (s: Settings): Settings => ({ ...settingsFor(sample.look), ...(guideOpen ? {} : sample.settings), ownColors: s.ownColors, useOwnColors: s.useOwnColors })
    guard('Opening another image discards your edits. This can’t be undone.', 'Discard and open', () => void openNow(file, sample.name, { start: { settings, picked: !guideOpen } }))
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
  const cleanable = !!source && !source.svg
  /** The list differs from the one traced: leaving Clean up re-traces. Compared by content, so undoing back to it counts as no change. */
  const cleanupPending = pipeline.cleanupStale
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
  const { sticker, art, side, busy: stickerBusy, error: stickerError } = useSticker(client, doc, traced, shown, stickerSettings, size)
  const artIds = useMemo(() => new Set(art.map((p) => p.id)), [art])
  const svg = useMemo(() => (doc ? buildSvg(doc, edits.inks, undefined, edits.background, sticker) : ''), [doc, edits.inks, edits.background, sticker])
  /** The drawing's colours, commonest first, offered for the backing. */
  const stickerInks = useMemo(() => [...new Set(shown.filter((p) => !p.stroke).map((p) => p.fill))], [shown])
  const inks = useMemo(() => (doc ? inksOf(doc) : []), [doc])
  const strokes = useMemo(() => !!doc && hasStrokes(doc), [doc])
  // Fill needs the trace's lines filled (not Centerline). A shape given a stroke later just doesn't bound a fill.
  const lineTrace = useMemo(() => !!traced && hasStrokes(traced), [traced])
  // Strokes can't be mirrored or bound a fill: leave those tools if a trace turns into them.
  useEffect(() => {
    if ((strokes && tool === 'mirror') || (lineTrace && (tool === 'fill' || tool === 'gradient' || tool === 'erase' || tool === 'knife'))) setTool('select')
  }, [strokes, lineTrace, tool])

  useEffect(() => {
    if (doc && !axis) setAxis(centreAxis(doc))
  }, [doc, axis])

  // ---- Editing (state/editing) ------------------------------------------------
  const enterEdit = useCallback(() => {
    setWorkMode('edit')
    startEditing()
  }, [startEditing])
  const selection = useSelection({ doc, shown, edits, tool, onEdit: enterEdit })
  const { hiddenSet, lockedSet, drawn, selectable, editing, editingSubs, selectIds, selectNodes, selectedPaths, selectedSet, selectedShown, selectionBox, onMarquee, selectedIds, setSelectedIds, selectedNodes, setSelectedNodes, nodeNote, select } = selection
  useEffect(() => setDockNote(null), [selectedIds, workMode])
  const shapes = useShapeEdits({ doc, traced, edits, commit, tool, selection })
  const { editInks, editDoc, onDragNode, onTransform, setBox, boxDone, onAddNode, nodeOp, simplifySelection, rotateSelection, nodesOfSelection, simplifyPreview, flagShapes, styleSelection, groupSelection, ungroupSelection, breakable, breakApartSelection, arrangeSelection, alignSelection, distributeSelection, groupObjects, deleteSelection, nudge, shareEdges, setShareEdges, objectsNote } = shapes
  const { selectionGradient, changeGradient, gradientProps, gradientSeq, gradientLine } = useGradientEdits(edits, selection, editDoc)
  const { combineSelection, onDrawn, onErase, onKnife, shownInks, fillAt, mirror, fillColour, setFillColour, shape, setShape, drawStroke, setDrawStroke, penCommand, setPenCommand, penNodes, setPenNodes, eraserWidth, setEraserWidth, cutError, setCutError, cutNote, cutting, fillError, setFillError, filling, mirroring, mirrorError } = usePaperTools({ doc, edits, inks, axis, setTool, onEdit: enterEdit, selection, editDoc })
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

  /** Snapping (#213), remembered on this device. */
  const [snapping, setSnapping] = usePersisted<SnapSettings>('inlay:snap', SNAP_DEFAULT)
  const moveAxis = (a: Axis) => {
    axisTouched.current = true
    setAxis(a)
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
  const { fresh, once: optimizedOnce } = useOptimized(client, svg, trace)
  const traceLine = useTraceLine(status.kind === 'tracing', pipeline.stage)
  /** What the canvas is waiting on, if anything. Optimising counts once per trace, not after every edit. */
  const busy = prep.status
    ? STAGE[prep.status.stage]
    : status.kind === 'tracing'
      ? 'Tracing'
      : (status.kind === 'done' || status.kind === 'opened') && !fresh && !optimizedOnce
        ? 'Optimizing'
        : null
  /** What an image's first trace is waiting on, while there is nothing traced to show; null once there is, or it failed. */
  const firstTrace = source && !trace && status.kind !== 'error' ? (prep.status ? STAGE[prep.status.stage] : 'Tracing') : null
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
  /** What every export is made from (lib/exports.ts). */
  const exports = useExports(doc ? { name: fileBase, doc, edits, sticker, size, svg, optimized: fresh } : null)
  /** Clean up's own download: the cleaned image as a PNG (cleanupRun loads with Clean up). */
  const downloadCleanPng = async () => {
    if (!source) return
    const { cleanedPixels, pngOf } = await import('../lib/cleanupRun')
    save(await pngOf(cleanedPixels(source, cleanup)), `${fileBase}-cleaned.png`)
  }
  /** Stacked shapes run on under one another, and a cut file has every outline whole, the hidden stretches too. */
  const cutOverlaps = !source?.svg && (pipeline.tracedWith ?? settings).shapes === 'stacked'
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
      cancelSize()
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
  /** An opened SVG, traced as an image instead (the drawing of it), after asking if shapes are edited. */
  const traceInstead = () =>
    guard('Tracing the SVG as an image replaces its shapes and your edits to them.', 'Trace it as an image', () => {
      if (detached) commit((e) => ({ ...e, doc: null }))
      setSelectedIds([])
      setSelectedNodes([])
      session.dropShapes()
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
  // Only for an image that opened in a look you had picked for another: a photo is pointed to Poster from any other look, a drawing in many colors to Illustration from Logo.
  const suggest = presetPicked ? null : many === 'photo' && settings.preset !== 'photo' ? ('photo' as const) : many === 'drawing' && settings.preset === 'logo' ? ('illustration' as const) : null

  /** `extra`: settings to set with it, over what a preset keeps (the guided trace's defaults). */
  const choosePreset = (id: PresetId, extra: Partial<Settings> = {}) => {
    setPresetPicked(true)
    changeSettings({ ...withLook(settings, id, source ? kindOf(source) : null), ...extra })
  }
  /** A look you picked yourself, in the panel or the guide, rather than the app's guess. */
  const pickLook = (id: PresetId, extra?: Partial<Settings>) => {
    ownLook.current = !!source && !source.svg && id !== lookFor(source)
    setGuessed(null)
    choosePreset(id, extra)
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
  /** Rulers and guides: at the far right of the mode bar on a wide screen, beside the views on a phone. Not in Clean up, which has a canvas of its own. */
  const rulersOn = rulerPref.on && workMode !== 'clean'
  /** The studio shell: a wide screen with a trace open (components/Studio.tsx). */
  const studio = docked && wide
  const modes: WorkMode[] = [...(cleanable ? (['clean'] as const) : []), 'trace', 'edit', ...(wide ? (['sticker'] as const) : [])]
  /** The panel shows whenever something in it is waiting for an answer, open or not. */
  const outsidePrompt = !!(source?.svg && source.svg.outside > 0 && !source.svg.outsideChoice)
  const panelShown = panel.open || !!pending || outsidePrompt
  const pickPanel = (id: string) => {
    if (panelShown && openRows[workMode] === id) return setPanel({ open: false })
    openRow(workMode, id)
    setPanel({ open: true })
  }

  return {
    sizeSearch,
    cancelSize,
    recolorSeq,
    backgroundSeq,
    viewChosen,
    startEditing,
    openRow,
    aside,
    canvasColumn,
    fileInput,
    session,
    historyStep,
    cleanup,
    tracedCleanup,
    pipeline,
    startOver,
    detached,
    chooseOutside,
    open,
    openSample,
    sampleOpen,
    cleanable,
    cleanupPending,
    chooseCleanTool,
    editCleanup,
    applyCrop,
    traced,
    doc,
    shown,
    size,
    stickerSettings,
    artIds,
    svg,
    stickerInks,
    inks,
    strokes,
    lineTrace,
    selection,
    shapes,
    enterNodes,
    moveAxis,
    fixInImage,
    chooseMode,
    chooseTool,
    wide,
    viewMode,
    viewPicking,
    chooseViewTool,
    traceLine,
    busy,
    firstTrace,
    stats,
    plainSvg,
    exports,
    downloadCleanPng,
    cutOverlaps,
    changeSettings,
    findSize,
    applySize,
    traceInstead,
    mergeInk,
    unmergeInk,
    onPick,
    screenDropper,
    pickFromScreen,
    suggest,
    choosePreset,
    pickLook,
    docked,
    showPhone,
    reveal,
    editTools,
    cleanTools,
    rulersOn,
    studio,
    modes,
    panelShown,
    pickPanel,
    batch,
    setBatch,
    settings,
    presetPicked,
    guessed,
    tool,
    setTool,
    editEntry,
    useCase,
    setUseCase,
    guideOpen,
    setGuideOpen,
    skipGuide,
    setSkipGuide,
    workMode,
    setWorkMode,
    openRows,
    panel,
    setPanel,
    exportOpen,
    setExportOpen,
    viewTool,
    phoneView,
    dockNote,
    setDockNote,
    panelDown,
    setPanelDown,
    shortcutsOpen,
    setShortcutsOpen,
    picking,
    setPicking,
    axis,
    pending,
    setPending,
    overlays,
    setOverlays,
    mode,
    setMode,
    zoom,
    setZoom,
    fitScale,
    setFitScale,
    dragOver,
    setDragOver,
    exportSize,
    setExportSize,
    rulerPref,
    setRulerPref,
    guides,
    setGuides,
    cleanTool,
    cropDraft,
    setCropDraft,
    showOriginal,
    setShowOriginal,
    brush,
    setBrush,
    cleanPick,
    setCleanPick,
    fillSettings,
    setFillSettings,
    wand,
    setWand,
    cleanFocus,
    snapping,
    setSnapping,
    source,
    edits,
    commit,
    fileBase,
    base,
    trace,
    traceSource,
    status,
    prep,
    sticker,
    side,
    stickerBusy,
    stickerError,
    hiddenSet,
    lockedSet,
    drawn,
    selectable,
    editing,
    editingSubs,
    selectIds,
    selectNodes,
    selectedPaths,
    selectedSet,
    selectedShown,
    selectionBox,
    onMarquee,
    selectedIds,
    setSelectedIds,
    selectedNodes,
    setSelectedNodes,
    nodeNote,
    select,
    editInks,
    editDoc,
    onDragNode,
    onTransform,
    setBox,
    boxDone,
    onAddNode,
    nodeOp,
    simplifySelection,
    rotateSelection,
    nodesOfSelection,
    simplifyPreview,
    flagShapes,
    styleSelection,
    groupSelection,
    ungroupSelection,
    breakable,
    breakApartSelection,
    arrangeSelection,
    alignSelection,
    distributeSelection,
    groupObjects,
    deleteSelection,
    nudge,
    shareEdges,
    setShareEdges,
    objectsNote,
    selectionGradient,
    changeGradient,
    gradientProps,
    gradientSeq,
    gradientLine,
    combineSelection,
    onDrawn,
    onErase,
    onKnife,
    shownInks,
    fillAt,
    mirror,
    fillColour,
    setFillColour,
    shape,
    setShape,
    drawStroke,
    setDrawStroke,
    penCommand,
    setPenCommand,
    penNodes,
    setPenNodes,
    eraserWidth,
    setEraserWidth,
    cutError,
    cutNote,
    cutting,
    fillError,
    filling,
    mirroring,
    mirrorError,
    fresh,
    theme,
    toggle,
  }
}

export type Workspace = ReturnType<typeof useWorkspace>
