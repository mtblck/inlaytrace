/** What's selected on the canvas: shapes, and with Direct select, nodes of the first one. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { withGroups, type Doc, type Edits, type ShownPath } from '../../lib/doc'
import { boxOfShapes, clipChain, hiddenWith, withMasks, type Clip } from '../../lib/mask'
import { parsePath, type NodeRef, type Pt } from '../../lib/pathdata'
import { hasRef, nodesInRect, pathsInRect, type Box, type MarqueeHow } from '../../lib/transform'
import type { SelectMode, Tool } from '../../components/Canvas'
import { editsNodes, picksAlone } from '../../components/canvas/types'
import { lassoNodes, pathsInLasso } from '../../lib/lasso'

/** `ids` worked into the current selection: in place of it, taken out, or added at the end (a toggle adds or takes out by `on`, whether they count as selected). */
function combineIds(cur: string[], ids: string[], how: SelectMode, on = false): string[] {
  if (how === 'set') return ids
  if (how === 'subtract' || (how === 'toggle' && on)) return cur.filter((x) => !ids.includes(x))
  return [...cur, ...ids.filter((x) => !cur.includes(x))]
}

type Input = {
  doc: Doc | null
  /** The drawing's shapes as drawn, removed inks left out. */
  shown: ShownPath[]
  edits: Edits
  tool: Tool
  /** Something was selected: the selection's tools live in Edit mode. Keep it stable. */
  onEdit: () => void
}

export function useSelection({ doc, shown, edits, tool, onEdit }: Input) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  /** Nodes selected in the shape Direct select is editing (the first selected shape). */
  const [selectedNodes, setSelectedNodes] = useState<NodeRef[]>([])
  /** Why Delete kept some nodes (where shapes meet), or what a node tool did; cleared when you pick nodes again or change tool. */
  const [nodeNote, setNodeNote] = useState<string | null>(null)
  useEffect(() => setNodeNote(null), [tool])
  // Hidden shapes aren't drawn and locked ones can't be picked (#209); both still export.
  const hiddenSet = useMemo(() => hiddenWith(doc, edits.hidden ?? []), [doc, edits.hidden])
  const lockedSet = useMemo(() => new Set(edits.locked ?? []), [edits.locked])
  const drawn = useMemo(() => (hiddenSet.size ? shown.filter((p) => !hiddenSet.has(p.id)) : shown), [shown, hiddenSet])
  /** With the clip masks, which are picked and edited like any shape but never painted. */
  const listed = useMemo(() => (doc ? withMasks(doc, shown) : shown), [doc, shown])
  const onCanvas = useMemo(() => (hiddenSet.size ? listed.filter((p) => !hiddenSet.has(p.id)) : listed), [listed, hiddenSet])
  const selectable = useMemo(() => (lockedSet.size ? onCanvas.filter((p) => !lockedSet.has(p.id)) : onCanvas), [onCanvas, lockedSet])
  const selectableIds = useMemo(() => new Set(selectable.map((p) => p.id)), [selectable])
  const selectableRef = useRef(selectableIds)
  selectableRef.current = selectableIds
  // The latest document, for callbacks that shouldn't re-create on every edit.
  const docRef = useRef(doc)
  docRef.current = doc
  const toolRef = useRef(tool)
  toolRef.current = tool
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
  const editing = listed.find((p) => p.id === selectedIds[0]) ?? null
  const editingSubs = useMemo(() => (editing ? parsePath(editing.d) : null), [editing])
  useEffect(() => {
    if (!editingSubs) return
    const ok = (r: NodeRef) => r.sub < editingSubs.length && r.index < editingSubs[r.sub].nodes.length
    if (selectedNodes.some((r) => !ok(r))) setSelectedNodes((n) => n.filter(ok))
  }, [editingSubs, selectedNodes])
  // The selection now, for `select` to tell whether the shape being edited (the first) stays.
  const idsRef = useRef(selectedIds)
  idsRef.current = selectedIds
  const select = useCallback(
    (id: string | null, how: SelectMode = 'set') => {
      const next = (cur: string[]) => {
        if (id === null) return how === 'set' ? [] : cur
        // With Select a shape in a group stands for its whole group (but for any of it hidden or locked);
        // Direct select, the Lasso tools and the Magic wand pick the shape itself, as Illustrator's do.
        const single = editsNodes(toolRef.current) || picksAlone(toolRef.current) || !docRef.current
        const ids = (single ? [id] : withGroups(docRef.current!, [id])).filter((x) => selectableRef.current.has(x))
        return ids.length ? combineIds(cur, ids, how, cur.includes(id)) : cur
      }
      setSelectedIds(next)
      // Another shape added or taken out leaves the edited shape's picked nodes alone.
      if (how === 'set' || next(idsRef.current)[0] !== idsRef.current[0]) setSelectedNodes([])
      if (id) onEdit()
    },
    [onEdit],
  )
  /** Select exactly these shapes, whatever groups they're in: a group's row in the Layers list, or one shape inside a group. */
  const selectIds = useCallback(
    (picked: string[], how: SelectMode = 'set') => {
      const ids = picked.filter((x) => selectableRef.current.has(x))
      if (!ids.length) return
      setSelectedIds((cur) => combineIds(cur, ids, how, ids.every((x) => cur.includes(x))))
      setSelectedNodes([])
      onEdit()
    },
    [onEdit],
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

  const selectedPaths = useMemo(() => {
    if (!doc) return []
    const ids = new Set(selectedIds)
    return doc.paths.filter((p) => ids.has(p.id))
  }, [doc, selectedIds])
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  /** The selection as drawn (colours resolved), for Fill and stroke. */
  const selectedShown = useMemo(() => shown.filter((p) => selectedSet.has(p.id)), [shown, selectedSet])
  const selectionBox = useMemo(() => (doc ? boxOfShapes(doc, selectedPaths) : null), [doc, selectedPaths])

  /** The shapes a marquee or a lasso holds, worked into the selection. */
  const pickShapes = (hits: string[], how: SelectMode) => {
    setSelectedIds((cur) => combineIds(cur, hits, how))
    setSelectedNodes([])
    if (hits.length) onEdit()
  }

  const onMarquee = (rect: Box, how: SelectMode, pick: MarqueeHow) => {
    if (editsNodes(tool)) {
      if (editingSubs) selectNodes(nodesInRect(editingSubs, rect), how)
      return
    }
    // What a clip mask crops away isn't there to touch; a mask held whole brings its group.
    const touched = new Map<Clip | undefined, boolean>([[undefined, true]])
    const touches = (clip: Clip | undefined): boolean => touched.get(clip) ?? (touched.set(clip, clipChain(clip).every((c) => pathsInRect(c.masks, rect).length)), touched.get(clip)!)
    const there = pick === 'contain' ? selectable : selectable.filter((p) => !p.mask && touches(p.clip))
    const inRect = pathsInRect(there, rect, pick)
    const hits = (doc && !picksAlone(tool) ? withGroups(doc, inRect) : inRect).filter((id) => selectableIds.has(id))
    pickShapes(hits, how)
  }

  /** A finished lasso loop: the Lasso picks each shape with a node inside (not its group), the Node lasso one shape's nodes. */
  const onLasso = (loop: Pt[], how: SelectMode) => {
    if (tool === 'nodeLasso') {
      // Adding or taking out keeps to the shape being edited: its nodes aren't dropped for another shape's.
      const among = how !== 'set' && editing ? selectable.filter((p) => p.id === editing.id) : selectable
      const hit = lassoNodes(among, loop, selectedIds[0] ?? null)
      if (!hit) {
        if (how === 'set') setSelectedNodes([])
        return
      }
      if (hit.id !== selectedIds[0]) {
        if (how === 'subtract') return
        // Another shape: edit that one, with just these nodes picked.
        setSelectedIds([hit.id])
        setSelectedNodes(hit.refs)
        setNodeNote(null)
        onEdit()
      } else selectNodes(hit.refs, how)
      return
    }
    pickShapes(pathsInLasso(selectable, loop), how)
  }

  /** Select nothing. */
  const clear = useCallback(() => {
    setSelectedIds([])
    setSelectedNodes([])
  }, [])

  /** The drawing's shapes a click can't select now: hidden, locked, or in a removed color. */
  const unpicked = useCallback(() => new Set((docRef.current?.paths ?? []).filter((p) => !selectableRef.current.has(p.id)).map((p) => p.id)), [])

  return {
    unpicked,
    hiddenSet,
    lockedSet,
    drawn,
    listed,
    onCanvas,
    selectable,
    selectableIds,
    docRef,
    editing,
    editingSubs,
    selectIds,
    selectNodes,
    selectedPaths,
    selectedSet,
    selectedShown,
    selectionBox,
    onMarquee,
    onLasso,
    selectedIds,
    setSelectedIds,
    selectedNodes,
    setSelectedNodes,
    nodeNote,
    setNodeNote,
    select,
    clear,
  }
}

export type Selection = ReturnType<typeof useSelection>
