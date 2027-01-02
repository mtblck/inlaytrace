/**
 * Everything the page's parts share: the open image and its session, the trace
 * pipeline, the edits and the tools, each from its own module, and the state
 * that ties them together (the mode, the view, the panel, what is waiting for
 * an answer). components/layout/ draws it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { settingsFor, type PresetId, type Settings } from '../engine/presets'
import { bandsReady, onBandsReady } from '../lib/alongGradient'
import { buildSvg, docFromTrace, docOf, inksOf, isLineTrace, strokeCount, visiblePaths } from '../lib/doc'
import { centreAxis, type Axis } from '../lib/mirror'
import type { CleanupOp } from '../lib/cleanup'
import { loadPaper } from '../lib/paper'
import { sampleNamed } from '../lib/sample'
import { track } from '../lib/track'
import { editsNodes, type Tool } from '../components/canvas/types'
import { CLEAN_TOOLS, EDIT_TOOLS, useWide, type ViewTool, type WorkMode } from '../components/Workspace'
import { useSteps } from './useSteps'
import { useMake } from './useMake'
import type { ExportSize } from '../lib/exportSize'
import { arrivalSettings, forJob, kindOf, lookFor, openingSettings, setImageSettings } from '../lib/guide'
import { save } from '../lib/save'
import { useTheme } from '../lib/theme'
import { usePipeline, useSticker } from './pipeline'
import { useGradientEdits } from './editing/useGradientEdits'
import { usePaperTools } from './editing/usePaperTools'
import { useSelection } from './editing/useSelection'
import { useShapeEdits } from './editing/useShapeEdits'
import { useCommands } from './editing/useCommands'
import { useExports } from './useExports'
import { useMakeJobs } from './useMakeJobs'
import { useSavedSession, useSession, type OnOpened } from './useSession'
import { useSizeSearch } from './useSizeSearch'
import { DRAW_COLOUR } from '../lib/colors'
import { loadParts } from '../components/onDemand'
import { useCleanUp } from './useCleanUp'
import { useDragOver } from './useDragOver'
import { useEntry } from './useEntry'
import { useEyedropper, usePicking } from './useEyedropper'
import { useOpening } from './useOpening'
import { useImageSet } from './useImageSet'
import { THIN_CARDS, useThinParts } from './useThinParts'
import { tracesTiled } from '../make/options'
import { withCard } from '../make/cards'
import { usePanels } from './usePanels'
import { useTraceSettings } from './useTraceSettings'
import { useStatus } from './useStatus'
import { useGuidesFollow, useView } from './useView'

const NO_CLEANUP: CleanupOp[] = []

/** Just these keys of `o`. */
const keysOf = <T extends object, K extends keyof T>(o: T, keys: K[]) => Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>

/** Logo's defaults, keeping your own colours: they're about what you can print, not this image. */
const keepOwnColors = (s: Settings): Settings => ({ ...settingsFor('logo'), ownColors: s.ownColors, useOwnColors: s.useOwnColors })

export function useWorkspace() {
  const sizeSearch = useSizeSearch()
  const cancelSize = sizeSearch.cancel
  const [settings, setSettings] = useState<Settings>(() => settingsFor('logo'))
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  /** Whether a preset was chosen for the image on screen; until one is, Look may suggest another. */
  const [presetPicked, setPresetPicked] = useState(false)
  /** The look the app opened the image on screen in, guessed from the image; null once you pick one, or when it wasn't guessed. */
  const [guessed, setGuessed] = useState<PresetId | null>(null)
  /** Whether you last picked a look other than the app's guess: later images then open in yours, with the guess only suggested. */
  const ownLook = useRef(false)
  /** Bumped when a colour picker closes, so the next sweep is its own undo step. */
  const recolorSeq = useRef(0)
  const backgroundSeq = useRef(0)
  const view = useView()
  const { setMode, setZoom, viewChosen, startEditing, rulerPref, setGuides } = view
  const [tool, setTool] = useState<Tool>('select')
  const entry = useEntry()
  const { editEntry, editFirst, consumeEditEntry, guided, useCase } = entry
  /** The workspace's mode (components/Workspace.tsx): Trace sets up the trace, Edit fixes its shapes. */
  const [workMode, setWorkMode] = useState<WorkMode>('trace')
  /** The tool in hand where the mode has none of its own (Trace, Sticker & Cut): move around, zoom, or pick a color from the image. */
  const [viewTool, setViewTool] = useState<ViewTool>('move')
  const panels = usePanels(workMode)
  const { setOpenRows, openRow, setDockNote, setPanelDown } = panels
  const [picking, setPicking] = usePicking()
  const [axis, setAxis] = useState<Axis | null>(null)
  /** Whether the user has moved the axis since this image opened; until then a detected one replaces it. */
  const axisTouched = useRef(false)
  const [dragOver, setDragOver] = useDragOver()
  /**
   * The export width and unit, or null for the drawing's own size. The height
   * always follows the drawing's current proportions, so a re-trace at a
   * slightly different shape (Pixel art keeps every source pixel) can't leave
   * a stale height that stretches the PDF.
   */
  const [exportSize, setExportSize] = useState<{ width: number; unit: ExportSize['unit'] } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  /** A new image on screen: its look, its settings and a fresh workspace. */
  const onOpened: OnOpened = (next, { restore, start, inSet }, previous) => {
    const keep = !!inSet?.keep
    // A sample's own settings (the pumpkin poster's Recognize text and Trace at 2×) don't follow it to the next image.
    const after = sampleNamed(previous)?.settings
    resetTrace()
    setPresetPicked(!!restore || !!start?.picked)
    const own = restore || start || next.svg || ownLook.current ? null : lookFor(next)
    // Arrived from the site or a use-case page: the job's look, with the settings that make the best artwork (lib/guide arrivalSettings).
    const guess = own && useCase ? useCase.look(own) : own
    setGuessed(guess)
    entry.setJobOn(!!useCase && !restore && !next.svg && (!!start || !!own))
    if (restore) {
      setSettings({ ...restore.settings, merge: restore.settings.merge ?? {} })
    } else if (start) {
      // A sample opened from a use-case page keeps its own tuning, set up for the job on top.
      setSettings(useCase ? (s: Settings) => forJob(start.settings(s), useCase, kindOf(next)) : start.settings)
    } else {
      // Merges name this image's colours; another image starts without them.
      // Smoothing turned off by hand was about that image's noise, and gradients about its shading: this one is measured afresh.
      setSettings((s) => {
        const kept = after ? { ...s, ...keysOf(settingsFor(s.preset), Object.keys(after) as (keyof Settings)[]) } : s
        const plain = kept.autoSmooth && kept.autoGradients ? kept : { ...kept, autoSmooth: true, autoGradients: true }
        const fresh = Object.keys(plain.merge).length ? { ...plain, merge: {} } : plain
        const opening = guess ? openingSettings(fresh, guess, kindOf(next)) : fresh
        const mine = guess && guided ? arrivalSettings(opening, guess, next, useCase) : opening
        return inSet && imageSet.makeWith.current ? withCard(mine, imageSet.makeWith.current.card) : mine // a set's image takes the set's card (ADR 0019)
      })
    }
    // An SVG sized in inches or mm exports at that size, as it was.
    setExportSize(next.svg?.size ?? null)
    setPicking(null)
    selection.clear()
    setAxis(null)
    cancelSize()
    axisTouched.current = false
    setTool('select')
    // Opened from the SVG editor page (/app/?mode=edit): the first file opens in Edit, traced first if it's an image.
    const toEdit = !restore && editFirst.current
    if (editFirst.current) consumeEditEntry()
    // Another image of the set keeps the step, but Clean up, whose list was the last image's, goes back to Look.
    if (!keep || workMode === 'clean') setWorkMode(restore?.edits.doc || next.svg || toEdit ? 'edit' : 'trace')
    // An SVG is its own drawing: there's no original to compare it with, so it opens in Vector.
    if (!keep) setMode(restore || toEdit || next.svg ? 'vector' : 'split')
    viewChosen.current = !!restore || toEdit || !!next.svg || keep
    setZoom(null)
  }
  // The SVG editor link starts empty, waiting for a file, rather than bringing back the last image;
  // so does a use-case page's link, which came to set up a new image for its job; an image dropped on the site opens instead.
  const session = useSession({ restoreFirst: !editEntry && !useCase, dropped: entry.dropped, onOpened })
  const { source, edits, commit, name: fileBase, setError: setLoadError } = session
  // With an image open, the parts it will need are fetched while it traces.
  useEffect(() => {
    if (source) loadParts()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when an image opens, not on each new one
  }, [!!source])
  // A new image starts with the panel out.
  useEffect(() => setPanelDown(false), [source?.name, setPanelDown])
  useEffect(() => setGuides([]), [source?.url, setGuides])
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
    hold: edits.doc !== null || edits.inks.removed.length > 0 || Object.keys(edits.inks.recolor).length > 0,
    detached: edits.doc !== null,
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
  const detached = edits.doc !== null
  const { pending, setPending, startOver, closeImage, guard, chooseOutside, open, openSample, outside } = useOpening(session, () => {
    resetTrace()
    selection.clear()
    setSettings(keepOwnColors)
    ownLook.current = false
    setExportSize(null)
    setPicking(null)
  })
  /** The sample on screen, if it is one: Look marks its own look as the best guess. */
  const sampleOpen = source ? sampleNamed(source.name) : undefined

  // ---- Clean up -----------------------------------------------------------------
  const cleanable = !!source && !source.svg
  /** The list differs from the one traced: leaving Clean up re-traces. Compared by content, so undoing back to it counts as no change. */
  const cleanupPending = pipeline.cleanupStale
  const cleanUp = useCleanUp({ session, cleanup, settings, guard, clearSelection: () => selection.clear(), onTool: () => openRow('clean', 'tool') })
  const { setCropDraft, setShowOriginal, setCleanFocus } = cleanUp

  // The trace as a document. New ids per trace, so a selection never points
  // into a stale trace.
  const traced = useMemo(() => (trace ? docFromTrace(trace) : null), [trace])
  const doc = traced ? docOf(edits, traced) : null
  const shown = useMemo(() => (doc ? visiblePaths(doc, edits.inks) : []), [doc, edits.inks])
  useGuidesFollow(setGuides, doc, base?.originalWidth ?? 0, base?.originalHeight ?? 0)
  /** The size every export uses, for the drawing itself (a sticker's page grows round it). */
  const size: ExportSize = useMemo(
    () => (exportSize && doc ? { ...exportSize, height: (exportSize.width * doc.height) / doc.width } : { width: doc?.width ?? 0, height: doc?.height ?? 0, unit: 'px' }),
    [exportSize, doc?.width, doc?.height], // eslint-disable-line react-hooks/exhaustive-deps
  )

  // ---- Sticker: a backing behind the drawing, worked out in the worker ------
  const stickerSettings = edits.sticker ?? null
  const { sticker, art, side, busy: stickerBusy, error: stickerError } = useSticker(client, doc, traced, shown, edits.inks, stickerSettings, size)
  const artIds = useMemo(() => new Set(art.map((p) => p.id)), [art])
  const bands = useSyncExternalStore(onBandsReady, bandsReady) // a gradient along a line is written again once its band code has come
  const svg = useMemo(() => (doc ? buildSvg(doc, edits.inks, undefined, edits.background, sticker) : ''), [doc, edits.inks, edits.background, sticker, bands]) // eslint-disable-line react-hooks/exhaustive-deps
  /** The drawing's colours, commonest first, offered for the backing. */
  const stickerInks = useMemo(() => [...new Set(shown.filter((p) => !p.stroke).map((p) => p.fill))], [shown])
  const inks = useMemo(() => (doc ? inksOf(doc) : []), [doc])
  const lineCount = useMemo(() => (doc ? strokeCount(doc) : 0), [doc])
  const strokes = lineCount > 0
  // Fill needs the trace's lines filled (not Centerline). A shape given a stroke later just doesn't bound a fill.
  const lineTrace = useMemo(() => !!traced && isLineTrace(traced), [traced])
  /** Edit mode's tools, each saying why it can't be used on this drawing: the rail, the keys and the line below all go by it. */
  const editTools = useMemo(() => EDIT_TOOLS(lineCount, lineTrace), [lineCount, lineTrace])
  // A tool this drawing has no use for (lines can't be mirrored or bound a fill) is left when a trace turns into them.
  useEffect(() => {
    if (editTools.find((t) => t.id === tool)?.disabled) setTool('select')
  }, [editTools, tool])

  useEffect(() => {
    if (doc && !axis) setAxis(centreAxis(doc))
  }, [doc, axis])

  // ---- Editing (state/editing) ------------------------------------------------
  const enterEdit = useCallback(() => {
    setWorkMode('edit')
    startEditing()
  }, [startEditing])
  const selection = useSelection({ doc, shown, edits, tool, onEdit: enterEdit })
  const { selectionBox, selectedIds, setSelectedIds, setSelectedNodes } = selection
  useEffect(() => setDockNote(null), [selectedIds, workMode, setDockNote])
  const shapes = useShapeEdits({ doc, traced, edits, commit, tool, selection })
  const { editInks, editDoc,  } = shapes
  const gradients = useGradientEdits(edits, selection, editDoc)
  const paper = usePaperTools({ doc, edits, inks, axis, tool: workMode === 'edit' ? tool : null, image: source?.url ?? null, setTool, onEdit: enterEdit, showFields: panels.showTool, selection, editDoc })
  const { setFillColour, setCutError, setFillError,  } = paper
  const enterNodes = useCallback(
    (id: string) => {
      setSelectedIds([id])
      setSelectedNodes([])
      setTool('nodes')
      setWorkMode('edit')
      startEditing()
    },
    [startEditing, setSelectedIds, setSelectedNodes],
  )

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
    // A phone shows the new step's panel from its top, from the dock, its Steps or Back and Next.
    if (!wide) panels.panelTop()
    setCleanFocus(null)
    // Clean up holds the trace's list while you work; leaving lets it follow the edited one, which re-traces.
    setHeldCleanup(m === 'clean' ? cleanup : null)
    setCropDraft(null)
    setShowOriginal(false)
    if (m === 'edit') return startEditing()
    // Leaving Edit puts its tools away: no hidden selection for Delete or the
    // arrows to act on, and no Nodes or Mirror on a canvas without a rail.
    setTool('select')
    selection.clear()
    setPicking(null)
  }
  const chooseTool = useCallback((t: Tool) => {
    setTool(t)
    setOpenRows((r) => (r.edit === 'tool' ? r : { ...r, edit: 'tool' }))
    setPicking(null)
    if (!editsNodes(t)) setSelectedNodes([])
    // Nodes edits one shape and Mirror shows none, so neither keeps a
    // multi-selection that Delete could act on unseen.
    if (editsNodes(t)) setSelectedIds((ids) => ids.slice(0, 1))
    else if (t === 'mirror' || t === 'fill') setSelectedIds([])
    if (t === 'mirror' || t === 'fill' || t === 'erase' || t === 'knife' || t === 'text') void loadPaper().catch(() => {}) // warm it up while the user picks a side, a colour or a place
    setFillError(null)
    setCutError(null)
  }, [setOpenRows, setSelectedIds, setSelectedNodes, setPicking, setFillError, setCutError])

  /** Edit mode's tool rail: floating over the canvas on a wide screen, in the mode bar on a phone (one or the other, never both). */
  const wide = useWide()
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
  const { fresh, traceLine, busy, firstTrace, stats } = useStatus(pipeline, svg, source)

  // ---- Export -------------------------------------------------------------
  /** What every export is made from (lib/exports.ts). */
  const jobs = useMakeJobs(source, doc ? { doc, inks: edits.inks, name: fileBase, size, tiled: tracesTiled(!source?.svg && !detached, pipeline.tracedWith ?? settings) } : null)
  const imageSet = useImageSet({ session, settings, svg, trace, setPending, outside, ready: !!svg && status.kind !== 'tracing' && !cleanupPending && (detached || JSON.stringify(pipeline.tracedWith) === JSON.stringify(settings)), broken: status.kind === 'error', pick: (s) => setImageSettings(keepOwnColors(settingsRef.current), s, useCase, guided) })
  const commands = useCommands({ doc, selection, editDoc, shareEdges: shapes.shareEdges, inks: edits.inks, editing: workMode === 'edit' && !(imageSet.active && imageSet.grid), onError: setLoadError })
  const drawing = doc ? { name: fileBase, doc, edits, sticker, size, svg, optimized: fresh } : null
  const exports = { ...useExports(drawing, jobs.cut.kerf), ...jobs.files }
  /** Clean up's own download: the cleaned image as a PNG (cleanupRun loads with Clean up). */
  const downloadCleanPng = async () => {
    if (!source) return
    const { cleanedPixels, pngOf } = await import('../lib/cleanupRun')
    save(await pngOf(cleanedPixels(source, cleanup)), `${fileBase}-cleaned.png`)
  }
  /** Stacked shapes run on under one another, and a cut file has every outline whole, the hidden stretches too. */
  const cutOverlaps = !source?.svg && (pipeline.tracedWith ?? settings).shapes === 'stacked'

  /** An opened SVG, traced as an image instead (the drawing of it), after asking if shapes are edited. */
  const traceInstead = () =>
    guard('Tracing the SVG as an image replaces its shapes and your edits to them.', 'Trace it as an image', () => {
      if (detached) commit((e) => ({ ...e, doc: null }))
      selection.clear()
      session.dropShapes()
      setWorkMode('trace')
    })
  const traceSettings = useTraceSettings({ settings, setSettings, source, traceSource, traceText, sizeSearch, guard, detached, commit, clearSelection: () => selection.clear(), setPicking, presetPicked, setPresetPicked, ownLook, setGuessed, jobLook: useCase?.look, sharper: prep.sharper })
  const { changeSettings } = traceSettings

  const eyedropper = useEyedropper({ session, doc, inks, image: traceSource ?? base ?? source, picking, setPicking, keep: viewPicking, settingsRef, changeSettings, setFillColour, editInks })

  const { theme, toggle } = useTheme()

  /** A phone with a trace open: the layout fits the screen, with the canvas above, the panel scrolling below it and the dock at the foot (on a short screen the page scrolls instead: index.css `short`). */
  const docked = !!(source && trace)
  const cleanTools = CLEAN_TOOLS(settings.removeBackground)
  /** Rulers and guides: at the far right of the mode bar on a wide screen, beside the views on a phone. Not in Clean up, which has a canvas of its own. */
  const rulersOn = rulerPref.on && workMode !== 'clean'
  /** The studio shell: a wide screen with a trace open (components/Studio.tsx). */
  const studio = docked && wide
  const stepState = useSteps(workMode, cleanable, source?.url ?? null)
  const make = useMake({ settings, stickerSettings, useCase: entry.jobOn ? useCase : null, guided, name: source?.name ?? null, image: source?.url ?? null, traced: !source?.svg, changeSettings, pickLook: traceSettings.pickLook, setSticker: (next) => commit((e) => ({ ...e, sticker: next }), null), settleSticker: (next) => session.settle((e) => ({ ...e, sticker: next })), inSet: !!session.setKey.current, onCard: imageSet.cardForAll })
  const thin = useThinParts({ doc, inks: edits.inks, size, mm: jobs.cut.thin, on: docked && workMode === 'sticker' && THIN_CARDS.has(make.card.id) })
  imageSet.makeWith.current = { card: make.card, options: { exportSize, sticker: stickerSettings, engrave: jobs.engrave, shade: jobs.shade, wrap: jobs.wrap, print: jobs.print, stencil: jobs.stencil, kerf: jobs.cut.kerf, thin: jobs.cut.thin }, drawing: !!trace && !stickerBusy && status.kind !== 'tracing' ? drawing : null, thin }
  const doneEditing = () => chooseMode(stepState.doneStep)

  return {
    ...entry,
    ...cleanUp,
    ...selection,
    ...shapes,
    ...gradients,
    ...paper,
    ...commands,
    ...eyedropper,
    ...panels,
    ...view,
    ...traceSettings,
    sizeSearch, cancelSize, recolorSeq, backgroundSeq, fileInput, session, historyStep, cleanup,
    tracedCleanup, pipeline, startOver, closeImage, detached, chooseOutside, open, openSample, sampleOpen, cleanable, cleanupPending, traced, doc, shown, size,
    stickerSettings, artIds, svg, stickerInks, inks, strokes, lineCount, lineTrace, selection, shapes, enterNodes, moveAxis, fixInImage, chooseMode, chooseTool,
    wide, viewMode, viewPicking, chooseViewTool, traceLine, busy, firstTrace, stats, exports, downloadCleanPng, cutOverlaps, traceInstead, docked, editTools, cleanTools,
    rulersOn, studio, jobs, thin, ...stepState, doneEditing, ...make, imageSet, settings, presetPicked, guessed, tool, setTool, workMode, setWorkMode, viewTool, picking, setPicking, axis, pending, setPending, dragOver, setDragOver,
    exportSize, setExportSize, source, edits, commit, fileBase, base, trace,
    traceSource, status, prep, sticker, side, stickerBusy, stickerError, fresh, theme, toggle,
    // What downloads is the drawing on screen: not during a re-trace, nor while the sticker is worked out.
    exportable: !!trace && !stickerBusy && status.kind !== 'tracing',
    /** The Engrave card's Download: made from the photo, so it doesn't wait for a trace. */
    engravable: !!source && !source.svg,
  }
}

export type Workspace = ReturnType<typeof useWorkspace>
