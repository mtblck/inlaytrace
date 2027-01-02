/** Edits to the drawing's shapes and nodes, each one undo step. The first one detaches the drawing from its trace. */
import { useCallback, useMemo, useRef, useState } from 'react'
import { ancestry, arrange, deletePath, docOf, flagIds, groupPaths, replacePath, ungroupPaths, type Arrange, type Doc, type DocPath, type Edits, type ShownPath } from '../../lib/doc'
import { boxOfShapes, isMask, pruneMasks } from '../../lib/mask'
import { stylePath, type StylePatch } from '../../lib/shapeStyle'
import { breaksApart } from '../../lib/apart'
import type { ShapeFlag } from '../../components/Shapes'
import { dissolveShared, followShared, simplifyShared } from '../../lib/shared'
import { addNodeShared, nodeHit, showing, type NodeEdit, type NodeHit } from '../../lib/pathNodes'
import { groupByObject } from '../../lib/objects'
import { simplifyDoc } from '../../lib/simplify'
import { alignMoves, distributeMoves, type AlignHow, type DistributeHow } from '../../lib/align'
import { moveHandle, moveNode, moveNodes, nodeCount, parsePath, serializePath, type NodePart, type NodeRef, type Pt } from '../../lib/pathdata'
import { addNode, dissolveNodes, nearestOnPath, roundNode, sharpenNode, simplifySubpaths, smoothNode } from '../../lib/nodeops'
import { boxToBox, geometryOf, hasRef, rotateAbout, transformShape, translate, type Affine, type Box, type ShapeGeometry } from '../../lib/transform'
import type { Tool } from '../../components/Canvas'
import { editsNodes, picksShapes } from '../../components/canvas/types'
import type { Selection } from './useSelection'
import type { Session } from '../useSession'

type Input = {
  doc: Doc | null
  /** The trace the drawing starts from. */
  traced: Doc | null
  edits: Edits
  commit: Session['commit']
  tool: Tool
  selection: Selection
}

export function useShapeEdits({ doc, traced, edits, commit, tool, selection }: Input) {
  const { lockedSet, docRef, editing, editingSubs, selectedPaths, selectionBox, selectedIds, setSelectedIds, selectedNodes, setSelectedNodes, nodeNote, setNodeNote, selectIds } = selection
  const dragSeq = useRef(0)
  const editInks = (f: (inks: Edits['inks']) => Edits['inks'], key: string | null = null) => commit((e) => ({ ...e, inks: f(e.inks) }), key)
  /** A geometry edit, applied to the latest document (detaching it from the trace). */
  const editDoc = useCallback(
    (f: (doc: Doc) => Doc, key: string | null = null) => {
      if (!traced) return
      commit((e) => ({ ...e, doc: pruneMasks(f(docOf(e, traced))) }), key)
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
  const transformBase = useRef<Map<string, ShapeGeometry> | null>(null)
  const onTransform = (m: Affine, phase: 'move' | 'end') => {
    if (!traced || !doc || !selectedIds.length) {
      transformBase.current = null
      return
    }
    const ids = new Set(selectedIds)
    // Captured here, not in the updater: React may run the updater after this
    // handler has already cleared the ref at the end of the drag.
    transformBase.current ??= new Map(doc.paths.filter((p) => ids.has(p.id)).map((p) => [p.id, geometryOf(p)]))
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
  const boxBase = useRef<{ box: Box; paths: Map<string, ShapeGeometry> } | null>(null)
  const setBox = (field: keyof Box, value: number, lock: boolean) => {
    if (!traced || !doc || !selectionBox) return
    const ids = new Set(selectedIds)
    boxBase.current ??= { box: selectionBox, paths: new Map(doc.paths.filter((p) => ids.has(p.id)).map((p) => [p.id, geometryOf(p)])) }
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

  // ---- Node and shape operations (Nodes: add, smooth, sharpen, round; Select: simplify, rotate) ----

  /** Double-click on the edited shape's outline: a node there, selected. */
  const onAddNode = (at: Pt) => {
    if (!editing || !editingSubs) return
    const hit = nearestOnPath(editingSubs, at)
    if (!hit) return
    // Ends of a segment are nodes already.
    if (hit.t < 0.01 || hit.t > 0.99) return
    putNode(editing.id, hit)
    setSelectedNodes([{ sub: hit.sub, index: hit.seg + 1 }])
  }
  /** A node put on shape `id`'s outline, and on its neighbor's where they share that edge. */
  const putNode = (id: string, at: { sub: number; seg: number; t: number }) =>
    editDoc((d) => {
      const p = d.paths.find((x) => x.id === id)
      if (!p) return d
      return shareEdges ? addNodeShared(d, id, at, lockedSet) : replacePath(d, id, serializePath(addNode(parsePath(p.d), at.sub, at.seg, at.t).subs))
    })
  /**
   * Like Illustrator's Delete Anchor Point: the curve between the neighbors is re-fitted, so the outline
   * stays closed and close to where it ran. On a shared edge the neighbor loses the same node; one where
   * shapes meet stays, and the note says why. Returns the nodes kept.
   */
  const removeNodes = useCallback(
    (id: string, refs: NodeRef[]): NodeRef[] => {
      // Worked out now, on the document on screen: the edit itself runs later,
      // when React applies it, too late to keep those nodes selected and say why
      // (they were dropped, and the next Delete took the whole shape).
      const current = docRef.current
      const kept = shareEdges && current ? dissolveShared(current, id, refs, lockedSet).kept : []
      if (kept.length < refs.length)
        editDoc((d) => {
          const p = d.paths.find((x) => x.id === id)
          if (!p) return d
          if (shareEdges) return dissolveShared(d, id, refs, lockedSet).doc
          const subs = dissolveNodes(parsePath(p.d), refs, undefined, !!p.stroke)
          return subs.length ? replacePath(d, id, serializePath(subs)) : deletePath(d, id)
        })
      const them = kept.length === 1 ? 'it' : 'them'
      setNodeNote(
        kept.length
          ? `${kept.length === 1 ? 'That node is' : `${kept.length} nodes are`} where shapes meet, so deleting ${them} would open a gap. Turn off “Move shared edges with neighbors” to delete ${them} anyway.`
          : null,
      )
      return kept
    },
    [editDoc, docRef, shareEdges, lockedSet, setNodeNote],
  )
  /** What a node tool did, for the panel and a screen reader. The same words twice running are told apart, or they'd be read once. */
  const say = (text: string) => setNodeNote(nodeNote === text ? `${text}\u00a0` : text)
  /**
   * A click of the Pen ('either'), Add node or Delete node at `at`, on `shapes` (those on the canvas): whether
   * it was for a path. The selected shapes come first. The Pen leaves the others alone, as it draws over them;
   * the two node tools work on any outline that shows and pick its shape, and elsewhere on a shape pick it so its
   * nodes show.
   */
  const onEditNode = (at: Pt, reach: number, edit: NodeEdit, shapes: readonly ShownPath[]): boolean => {
    const ids = new Set(selectedIds)
    const mine = shapes.filter((p) => ids.has(p.id))
    let hit: NodeHit | null = nodeHit(mine, at, reach, edit)
    let id = hit?.id
    if (!hit && edit === 'either') {
      setNodeNote(null)
      return false
    }
    // On the selected shape's outline with nothing to do there (Delete node between two nodes): not a click on another.
    if (!hit && !nodeHit(mine, at, reach, edit === 'add' ? 'remove' : 'add')) {
      const view = showing(shapes, reach / 8)
      hit = nodeHit(shapes, at, reach, edit, view.seen)
      id = hit?.id ?? view.top(at)?.id
    }
    if (id && !ids.has(id)) selectIds([id])
    if (!hit) say(id ? 'Shape selected: its nodes show.' : edit === 'add' ? 'No outline to add a node to there, or it has one already.' : 'No node there.')
    else if (hit.kind === 'add') {
      putNode(hit.id, hit)
      say('Node added.')
    } else if (!removeNodes(hit.id, [hit.ref]).length) say('Node removed.')
    return !!id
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
    const ids = selectedPaths.map((p) => p.id)
    // The same as its preview (lib/commands): edge by edge with shared edges on (#212).
    editDoc((d) => simplifyDoc(d, ids, tolerance, shareEdges, lockedSet))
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
        // A mask isn't hidden itself: it follows what it crops (hiddenWith), and released it shows.
        const masks = new Set(flag === 'hidden' ? d.paths.filter(isMask).map((p) => p.id) : [])
        const next = flagIds(d, e[flag] ?? [], ids, on).filter((id) => !masks.has(id))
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
  /** Group, ungroup and paint order: shape edits on the selection, each one undo step. */
  const groupSelection = () => selectedIds.length > 1 && editDoc((d) => groupPaths(d, selectedIds))
  const ungroupSelection = () => selectedIds.length && editDoc((d) => ungroupPaths(d, selectedIds))
  /** Whether a selected shape draws separate areas that Break apart would make shapes of their own. */
  const breakable = useMemo(() => selectedPaths.some(breaksApart), [selectedPaths])
  const arrangeSelection = (how: Arrange) => selectedIds.length && editDoc((d) => arrange(d, selectedIds, how))
  /** Align and distribute (#213): each shape or whole group is one item, moved as one undo step. */
  const moveItems = (moves: (boxes: Box[]) => { dx: number; dy: number }[]) => {
    if (!doc || !selectedIds.length) return
    const sel = new Set(selectedIds)
    const items = new Map<string, string[]>()
    // A masked group moves as one, whatever groups are inside it.
    const tree = ancestry(doc)
    const masked = new Set(doc.paths.filter(isMask).map((p) => p.group))
    const itemOf = (p: DocPath) => tree.chain(p.group).find((g) => masked.has(g)) ?? p.group ?? p.id
    for (const p of doc.paths) if (sel.has(p.id)) items.set(itemOf(p), [...(items.get(itemOf(p)) ?? []), p.id])
    const ids = [...items.values()]
    const byId = new Map(doc.paths.map((p) => [p.id, p]))
    const boxes = ids.map((m) => boxOfShapes(doc, m.map((id) => byId.get(id)!)))
    if (boxes.some((b) => !b)) return
    const by = new Map<string, { dx: number; dy: number }>()
    moves(boxes as Box[]).forEach((m, i) => ids[i].forEach((id) => by.set(id, m)))
    if ([...by.values()].every((m) => Math.abs(m.dx) < 1e-9 && Math.abs(m.dy) < 1e-9)) return
    editDoc((d) => ({ ...d, paths: d.paths.map((p) => (by.has(p.id) ? { ...p, ...transformShape(p, translate(by.get(p.id)!.dx, by.get(p.id)!.dy)) } : p)) }))
  }
  const alignSelection = (how: AlignHow) => doc && moveItems((boxes) => alignMoves(boxes, how, { x: 0, y: 0, w: doc.width, h: doc.height }))
  const distributeSelection = (how: DistributeHow) => moveItems((boxes) => distributeMoves(boxes, how))
  /** Group by object (#195): each set of touching shapes in one group, one undo step; says how many it found. */
  const [objectsNote, setObjectsNote] = useState<string | null>(null)
  const groupObjects = () => {
    if (!doc) return
    const { doc: next, objects } = groupByObject(doc, edits.inks)
    if (next !== doc) editDoc((d) => (d === doc ? next : groupByObject(d, edits.inks).doc))
    setObjectsNote(!objects ? 'No separate objects found.' : `${objects === 1 ? '1 object' : `${objects} objects`}${next === doc ? ', already grouped.' : ', each now a group.'}`)
    setTimeout(() => setObjectsNote(null), 6000)
  }
  const deleteSelection = useCallback(() => {
    if (!selectedPaths.length) return
    if (editsNodes(tool) && selectedNodes.length && editing) {
      setSelectedNodes(removeNodes(editing.id, selectedNodes))
    } else {
      const ids = new Set(selectedPaths.map((p) => p.id))
      editDoc((d) => ({ ...d, paths: d.paths.filter((p) => !ids.has(p.id)) }))
      setSelectedIds([])
      setSelectedNodes([])
    }
  }, [editDoc, removeNodes, selectedPaths, selectedNodes, tool, editing, setSelectedIds, setSelectedNodes])

  /** Arrow-key nudges in trace pixels: the selected nodes with Direct select, else the selected shapes. */
  // A held arrow key repeats; the repeats undo with the press that started them.
  const nudgeSeq = useRef(0)
  const nudge = (dx: number, dy: number, repeat: boolean) => {
    if (!repeat) nudgeSeq.current++
    const key = `nudge-${nudgeSeq.current}`
    if (editsNodes(tool) && editing && selectedNodes.length) {
      const refs = selectedNodes
      editPath(editing.id, (subs) => moveNodes(subs, refs, dx, dy), key)
    } else if (picksShapes(tool)) transformSelection(translate(dx, dy), key)
  }

  return {
    editInks,
    editDoc,
    onDragNode,
    onTransform,
    setBox,
    boxDone,
    onAddNode,
    onEditNode,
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
    arrangeSelection,
    alignSelection,
    distributeSelection,
    groupObjects,
    deleteSelection,
    nudge,
    shareEdges,
    setShareEdges: (on: boolean) => {
      setShareEdges(on)
      setNodeNote(null)
    },
    objectsNote,
  }
}

export type ShapeEdits = ReturnType<typeof useShapeEdits>
