/** The tools that work on a path where you click it: nodes added and taken out, and the Scissors' cuts. Each is one undo step. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { deletePath, replacePath, type Doc, type ShownPath } from '../../lib/doc'
import { addNode, dissolveNodes, nearestOnPath } from '../../lib/nodeops'
import { addNodeShared, nodeHit, showing, type NodeEdit, type NodeHit } from '../../lib/pathNodes'
import { parsePath, serializePath, type NodeRef, type Pt } from '../../lib/pathdata'
import type { CutMark } from '../../lib/scissors'
import { dissolveShared } from '../../lib/shared'
import type { Tool } from '../../components/Canvas'
import type { Selection } from './useSelection'

// Loaded with the tool, ahead of the first cut.
const loadScissors = () => import('../../lib/scissors')

type Input = { doc: Doc | null; tool: Tool; selection: Selection; editDoc: (f: (doc: Doc) => Doc) => void; shareEdges: boolean }

export function usePathNodes({ doc, tool, selection, editDoc, shareEdges }: Input) {
  const { lockedSet, docRef, editing, editingSubs, selectedIds, setSelectedNodes, nodeNote, setNodeNote, selectIds } = selection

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
  /** The Scissors' first cut on a filled shape, waiting for its second; any edit or another tool drops it. */
  const [mark, showMark] = useState<CutMark | null>(null)
  // Kept beside the state too: a quick second click comes before the first one's mark has rendered.
  const markRef = useRef<CutMark | null>(null)
  const setMark = (m: CutMark | null) => showMark((markRef.current = m))
  /** The drawing the last cut was made in, until the new one renders: clicks that waited for the Scissors to load all run at once. */
  const spent = useRef<Doc | null>(null)
  const toolRef = useRef(tool)
  toolRef.current = tool
  useEffect(() => {
    // Undo, say: the first cut is gone, and so is what to do next.
    if (markRef.current) setNodeNote(null)
    setMark(null)
    spent.current = null
  }, [doc, tool]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void (tool === 'scissors' && loadScissors().catch(() => {})), [tool])
  const dropCut = () => {
    setMark(null)
    setNodeNote(null)
  }
  const cut = async (hit: NodeHit, reach: number) => {
    const before = docRef.current
    try {
      const { scissorCut } = await loadScissors()
      // Edited or put down while the Scissors loaded: the click was for the drawing as it was.
      if (!before || docRef.current !== before || spent.current === before || toolRef.current !== tool) return
      const mark = markRef.current
      // On the first cut again: a change of mind, and the way out without an Esc key.
      if (mark?.id === hit.id && Math.hypot(mark.at.x - hit.at.x, mark.at.y - hit.at.y) <= reach) {
        setMark(null)
        return say('First cut dropped.')
      }
      const r = scissorCut(before, hit, mark, { share: shareEdges, frozen: lockedSet })
      if ('error' in r) return say(r.error)
      if ('mark' in r) setMark(r.mark)
      else {
        setMark(null)
        spent.current = before
        editDoc(() => r.doc)
      }
      say(r.note)
    } catch {
      say('The Scissors didn’t load. Check your connection and try again.')
    }
  }
  /**
   * A click of the Pen ('either'), Add node, Delete node or the Scissors ('cut') at `at`, on `shapes` (those on the canvas): whether
   * it was for a path. The selected shapes come first. The Pen leaves the others alone, as it draws over them;
   * the others work on any outline that shows and pick its shape, and elsewhere on a shape pick it so its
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
    if (!hit && !nodeHit(mine, at, reach, edit === 'remove' ? 'add' : 'remove')) {
      const view = showing(shapes, reach / 8)
      hit = nodeHit(shapes, at, reach, edit, view.seen)
      id = hit?.id ?? view.top(at)?.id
    }
    if (id && !ids.has(id)) selectIds([id])
    if (!hit) say(id ? 'Shape selected: its nodes show.' : edit === 'cut' ? 'No outline to cut there.' : edit === 'add' ? 'No outline to add a node to there, or it has one already.' : 'No node there.')
    else if (edit === 'cut') void cut(hit, reach)
    else if (hit.kind === 'add') {
      putNode(hit.id, hit)
      say('Node added.')
    } else if (!removeNodes(hit.id, [hit.ref]).length) say('Node removed.')
    return !!id
  }

  return { onAddNode, onEditNode, removeNodes, cutFrom: mark?.at ?? null, dropCut }
}
