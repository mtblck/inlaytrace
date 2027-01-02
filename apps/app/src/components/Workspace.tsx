/**
 * The workspace shell (#198): one canvas, a mode switcher above it, a tool
 * rail beside it and a properties panel in the sidebar, filled per mode.
 * Clean up fixes the image before tracing (#199); Trace sets up the trace;
 * Edit fixes its shapes. See docs/adr/0005-editor-scope.md.
 *
 * The modes are tabs: each controls its panel in the sidebar
 * (`panel-<mode>`), so the panel is announced with the mode it belongs to.
 */
import { Fragment, useSyncExternalStore, type ReactNode } from 'react'
import { RailButton, type RailTool } from './RailButton'
import { ToolGroup } from './ToolGroup'
import type { Tool } from './Canvas'
import { usePersisted } from '../lib/persisted'
import { useSingleKeys } from '../lib/singleKeys'

/** The modes under the steps (lib/steps.ts): Image is clean, Look trace, Make sticker; Edit shapes is edit. */
export type WorkMode = 'clean' | 'trace' | 'edit' | 'sticker'

const icon = (d: string) => (
  <svg aria-hidden="true" className="shrink-0" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
    <path d={d} />
  </svg>
)

/** Select's solid arrow, or Direct select's hollow one with a node at its tip. */
const arrow = (solid: boolean) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill={solid ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
    <path d="M5 3.5l10 6-4.5 1.2L8.2 15z" />
    {!solid && <path d="M2 1.5h3v3H2z" fill="currentColor" strokeWidth="1" />}
  </svg>
)

/** The Lasso's loop with its tail, or the Node lasso's with a node on it. */
const lasso = (shapes: boolean) => (
  <svg aria-hidden="true" className="shrink-0" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
    <path d="M6 12.5C3.5 11.8 2 10.3 2 8.5 2 5.5 5.6 3 10 3s7 2.2 7 5-3 5-7 5c-1.2 0-2.3-.2-3.2-.5M6.8 12.5c-.6 1-.4 2.2.7 2.8" strokeDasharray={shapes ? undefined : '2 1.6'} />
    {!shapes && <path d="M8.5 7h3v3h-3z" fill="currentColor" strokeWidth="1" />}
  </svg>
)

/** Edit mode's tools by name: the rail's buttons and the panel's heading. */
export const TOOL_LABEL: Record<Tool, string> = { select: 'Select', nodes: 'Direct select', lasso: 'Lasso', nodeLasso: 'Node lasso', wand: 'Magic wand', builder: 'Shape builder', mirror: 'Mirror', fill: 'Fill', gradient: 'Gradient', pen: 'Pen', addNode: 'Add node', deleteNode: 'Delete node', pencil: 'Pencil', smooth: 'Smooth', width: 'Width', shape: 'Shape', text: 'Text', textPath: 'Type on a path', erase: 'Eraser', scissors: 'Scissors', knife: 'Knife' }

/** A wand throwing sparks: Edit mode's picks shapes by color, Clean up's an area of the image. */
const WAND = 'M2.5 15.5l8-8M9 6l2 2M12.5 1.5v3M15.5 4.5h-3M14.5 2.5l-1 1M15.5 8l-1-.5M8 2.5l.5 1'

/** The Pen's nib, smaller and to the left, leaving room for a plus or a minus. */
const NIB = 'M7 3.5l4.5 8L7 16l-4.5-4.5zM7 3.5v6'

/** Edit mode's tools, as the rail shows them, with Illustrator's key where it has the tool (ADR 0020). */
/** `lines`: how many of the drawing's paths are lines (strokes); `lineTrace`: the trace is mostly lines. */
export const EDIT_TOOLS = (lines: number, lineTrace = lines > 0): RailTool<Tool>[] => [
  // The selection tools share a slot: the solid arrow moves whole shapes and groups, the hollow one a single shape inside a group, and its nodes,
  // as in Illustrator; the Lasso picks every shape a loop holds a node of, the Node lasso just those nodes, and the
  // Magic wand every shape in a similar color.
  { id: 'select', label: TOOL_LABEL.select, key: 'V', icon: arrow(true), group: 'select' },
  { id: 'nodes', label: TOOL_LABEL.nodes, key: 'A', icon: arrow(false), group: 'select' },
  { id: 'lasso', label: TOOL_LABEL.lasso, key: 'Q', icon: lasso(true), group: 'select' },
  { id: 'nodeLasso', label: TOOL_LABEL.nodeLasso, key: '⇧Q', ariaKey: 'Shift+Q', icon: lasso(false), group: 'select' },
  { id: 'wand', label: TOOL_LABEL.wand, key: 'Y', icon: icon(WAND), group: 'select', groupEnd: true },
  {
    id: 'builder',
    // Short in the rail, where “Shape builder” is cut to “Shape…” beside the Shape tool's name.
    label: 'Builder',
    // The symbol on every system: the rail's key column is too narrow for “Shift”.
    key: '⇧M',
    ariaKey: 'Shift+M',
    // Two overlapping circles with a plus where they meet.
    icon: icon('M7 12.5a4.5 4.5 0 110-9 4.5 4.5 0 010 9zM11 14.5a4.5 4.5 0 110-9 4.5 4.5 0 010 9zM9 8v2M8 9h2'),
    ...(lineTrace ? { disabled: 'The Shape builder merges filled shapes, and this trace has lines' } : {}),
  },
  {
    id: 'mirror',
    label: TOOL_LABEL.mirror,
    key: 'O',
    icon: icon('M9 2v14M7 4L3 14h4zM11 4l4 10h-4z'),
    ...(lines ? { disabled: lines === 1 ? 'Mirror works on filled shapes, and this drawing has a line: delete it to mirror' : `Mirror works on filled shapes, and this drawing has ${lines.toLocaleString()} lines` } : {}),
  },
  {
    id: 'fill',
    label: TOOL_LABEL.fill,
    key: 'K',
    icon: icon('M3.5 9.5L9 4l5.5 5.5L9 15zM9 4L7 2M14.5 9.5c.8 1.4 1.5 2.4 1.5 3.2a1.5 1.5 0 01-3 0c0-.8.7-1.8 1.5-3.2z'),
    ...(lineTrace ? { disabled: 'Fill needs filled outlines, and this trace has lines (try Line art)' } : {}),
  },
  {
    id: 'gradient',
    label: TOOL_LABEL.gradient,
    key: 'G',
    // A square shading from one corner to the other: a line of dots thinning out.
    icon: icon('M2.5 2.5h13v13h-13zM2.5 15.5l13-13M2.5 9.5l7-7M8.5 15.5l7-7'),
    ...(lineTrace ? { disabled: 'A gradient fills a shape, and this trace has lines' } : {}),
  },
  // The Pen's slot, as in Illustrator: it draws, and adds or removes nodes on the selected shape; the other two do just that, on any.
  { id: 'pen', label: TOOL_LABEL.pen, key: 'P', icon: icon('M9 2l5 9-5 5-5-5zM9 2v7M9 11.5a1 1 0 100-2 1 1 0 000 2z'), group: 'pen' },
  { id: 'addNode', label: TOOL_LABEL.addNode, key: '+', ariaKey: 'Plus', icon: icon(`${NIB}M12 4.5h5M14.5 2v5`), group: 'pen' },
  { id: 'deleteNode', label: TOOL_LABEL.deleteNode, key: '−', ariaKey: '-', icon: icon(`${NIB}M12 4.5h5`), group: 'pen' },
  { id: 'pencil', label: TOOL_LABEL.pencil, key: 'N', icon: icon('M11.5 3l3.5 3.5-8 8-4.5 1 1-4.5zM9.5 5l3.5 3.5'), group: 'pencil' },
  // No key in Illustrator either: it shares the Pencil's slot, and ⌥ with the Pencil is it.
  { id: 'smooth', label: TOOL_LABEL.smooth, key: '', icon: icon('M2 8c1-3 2-3 3 0s2 3 3 0 2-3 3 0 2 3 5-1M2 14c4-3 9-3 14-1'), group: 'pencil' },
  { id: 'width', label: TOOL_LABEL.width, key: '⇧W', ariaKey: 'Shift+W', icon: icon('M1.5 9c4-.5 5-4 7.5-4s3.5 3.5 7.5 4c-4 .5-5 4-7.5 4s-3.5-3.5-7.5-4zM9 2v14') },
  { id: 'shape', label: TOOL_LABEL.shape, key: 'M', icon: icon('M2 9.5h6.5V16H2zM12.5 8a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM11 10l5 6h-6z') },
  { id: 'text', label: TOOL_LABEL.text, key: 'T', icon: icon('M3.5 5.5v-2h11v2M9 3.5v11M6.5 14.5h5'), group: 'text' },
  // No key in Illustrator either. A T standing on a curve.
  { id: 'textPath', label: TOOL_LABEL.textPath, key: '', icon: icon('M5.5 4V2.5h7V4M9 2.5V9M7.5 9h3M1.5 15.5c3-4.5 12-4.5 15 0'), group: 'text' },
  // Illustrator's slot for what rubs out and cuts.
  {
    id: 'erase',
    label: TOOL_LABEL.erase,
    key: '⇧E',
    ariaKey: 'Shift+E',
    icon: icon('M10.5 3l4.5 4.5-7 7H4.5L2 12zM6 7.5L10.5 12M8 14.5h8'),
    group: 'cut',
    ...(lineTrace ? { disabled: 'The Eraser works on filled shapes, and this trace has lines' } : {}),
  },
  { id: 'scissors', label: TOOL_LABEL.scissors, key: 'C', icon: icon('M4.5 7a2 2 0 100-4 2 2 0 000 4zM4.5 15a2 2 0 100-4 2 2 0 000 4zM6.2 6L15.5 13.5M6.2 12L15.5 4.5'), group: 'cut' },
  {
    id: 'knife',
    label: TOOL_LABEL.knife,
    // None in Illustrator either.
    key: '',
    group: 'cut',
    icon: icon('M2 16L13 5l2.5 2.5L6 16zM13 5l2-2.5'),
    ...(lineTrace ? { disabled: 'The Knife works on filled shapes, and this trace has lines' } : {}),
  },
]

/** Clean up's tools by name (#199, #200, #202, #205, #206, #204). */
export const CLEAN_TOOL_LABEL = { crop: 'Crop', straighten: 'Straighten', brush: 'Brush', eraser: 'Eraser', despeckle: 'Despeckle', heal: 'Heal', fill: 'Fill', wand: 'Magic wand', keep: 'Keep', remove: 'Remove', detail: 'Detail', plain: 'Less detail' } as const
/** Keep and Remove paint over Remove background's mask, so they wait for it to be on. */
export const CLEAN_TOOLS = (removeBackground: boolean): RailTool<keyof typeof CLEAN_TOOL_LABEL>[] => [
  { id: 'crop', label: CLEAN_TOOL_LABEL.crop, key: 'C', icon: icon('M5 1.5V13h11.5M1.5 5H13v11.5') },
  { id: 'straighten', label: CLEAN_TOOL_LABEL.straighten, key: 'L', icon: icon('M2 12.5L16 5.5M2 15.5h14') },
  { id: 'brush', label: CLEAN_TOOL_LABEL.brush, key: 'B', icon: icon('M15.5 2.5L8 10M8 10c-2-.5-4 .5-4.5 3S2 16 2 16s2.5.5 5-.5 3-3 1-5.5') },
  { id: 'eraser', label: CLEAN_TOOL_LABEL.eraser, key: 'E', icon: icon('M10.5 3l4.5 4.5-7 7H4.5L2 12zM6 7.5L10.5 12M8 14.5h8') },
  { id: 'despeckle', label: CLEAN_TOOL_LABEL.despeckle, key: 'D', icon: icon('M3 3h1v1H3zM8 2h1v1H8zM14 4h1v1h-1zM5 8h1v1H5zM11 8h1v1h-1zM2 13h1v1H2zM8 13h1v1H8zM14 12h1v1h-1z') },
  { id: 'heal', label: CLEAN_TOOL_LABEL.heal, key: 'J', icon: icon('M4.5 11.5l7-7a2.1 2.1 0 013 3l-7 7a2.1 2.1 0 01-3-3zM7.5 8.5l3 3M8 6l.01.01M10 8l.01.01M6 10l.01.01M8 12l.01.01') },
  { id: 'fill', label: CLEAN_TOOL_LABEL.fill, key: 'G', icon: icon('M3.5 9.5L9 4l5.5 5.5L9 15zM9 4L7 2M14.5 9.5c.8 1.4 1.5 2.4 1.5 3.2a1.5 1.5 0 01-3 0c0-.8.7-1.8 1.5-3.2z') },
  { id: 'wand', label: CLEAN_TOOL_LABEL.wand, key: 'W', icon: icon(WAND) },
  {
    id: 'keep',
    label: CLEAN_TOOL_LABEL.keep,
    key: 'K',
    icon: icon('M9 2.5l1.9 4 4.4.5-3.3 3 .9 4.3L9 12.2l-3.9 2.1.9-4.3-3.3-3 4.4-.5z'),
    ...(removeBackground ? {} : { disabled: 'Keep paints over Remove the background’s mask: turn that on in Trace first' }),
  },
  {
    id: 'remove',
    label: CLEAN_TOOL_LABEL.remove,
    key: 'R',
    icon: icon('M9 2.5l1.9 4 4.4.5-3.3 3 .9 4.3L9 12.2l-3.9 2.1.9-4.3-3.3-3 4.4-.5zM2 16L16 2'),
    ...(removeBackground ? {} : { disabled: 'Remove paints over Remove the background’s mask: turn that on in Trace first' }),
  },
  { id: 'detail', label: CLEAN_TOOL_LABEL.detail, key: 'T', icon: icon('M7.5 2.5a5 5 0 100 10 5 5 0 000-10zM11 11l4.5 4.5M7.5 5.5v4M5.5 7.5h4') },
  { id: 'plain', label: CLEAN_TOOL_LABEL.plain, key: 'Y', icon: icon('M7.5 2.5a5 5 0 100 10 5 5 0 000-10zM11 11l4.5 4.5M5.5 7.5h4') },
]

/** The rail's slots: a tool on its own, or the tools side by side that share a `group`. */
export function railSlots<T extends string>(tools: RailTool<T>[]): RailTool<T>[][] {
  const out: RailTool<T>[][] = []
  for (const t of tools) {
    const prev = out[out.length - 1]
    if (t.group && prev?.[0].group === t.group) prev.push(t)
    else out.push([t])
  }
  return out
}

/** The Hand, Zoom and Eyedropper, picked from the keyboard (H, Z, I) in every mode but Clean up (state/useViewTools.ts). */
export type ViewTool = 'move' | 'zoom' | 'pick'

/**
 * The tool rail, a wide screen's only: docked down the left edge in every mode,
 * so the canvas keeps its place when the mode changes. Icons, or icons with
 * their names and keys (its last button; remembered in this browser). Under
 * the tools, the color in hand. Undo and Redo sit in the header.
 */
export function ToolRail<T extends string>(p: { tools: RailTool<T>[]; tool: T | null; onTool: (t: T) => void; swatch?: (slim: boolean) => ReactNode }) {
  const [box, setBox] = usePersisted('inlay:tool-box', { slim: false })
  const slim = box.slim
  // With one-letter shortcuts off, their keys aren't offered.
  const keys = useSingleKeys()
  const btn = `flex h-9 shrink-0 items-center rounded-md disabled:cursor-not-allowed disabled:text-ink-faint ${slim ? 'w-9 justify-center' : 'w-full justify-start gap-2.5 px-2.5'}`
  return (
    <div className={`z-10 hidden shrink-0 flex-col items-stretch gap-1 overflow-y-auto border-r border-rule bg-paper p-1.5 lg:flex ${slim ? 'w-12' : 'w-[168px]'}`} data-rail="" data-slim={slim ? '' : undefined}>
      <div role="radiogroup" aria-label="Tool" className="flex flex-col gap-1">
        {railSlots(p.tools).map((slot) => (
          <Fragment key={slot[0].id}>
            {slot.length > 1 ? (
              <ToolGroup tools={slot} tool={p.tool} onTool={p.onTool} slim={slim} keys={keys} btn={btn} />
            ) : (
              <RailButton t={slot[0]} on={p.tool === slot[0].id} slim={slim} keys={keys} btn={btn} onClick={() => p.onTool(slot[0].id)} />
            )}
            {slot[slot.length - 1].groupEnd && <span aria-hidden="true" className="my-0.5 h-px shrink-0 bg-rule" data-rail-divider="" />}
          </Fragment>
        ))}
      </div>
      {/* The color in hand, under the tools as in most drawing programs. */}
      {p.swatch && (
        <>
          <span aria-hidden="true" className="my-0.5 h-px shrink-0 bg-rule" />
          <div className="shrink-0">{p.swatch(slim)}</div>
        </>
      )}
      <span className="grow" />
      <button type="button" aria-expanded={!slim} title={slim ? 'Show tool names' : 'Icons only'} onClick={() => setBox({ slim: !slim })} className={`${btn} text-ink-faint hover:bg-paper-sunk hover:text-ink`} data-rail-fold="">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${slim ? 'rotate-180' : ''}`}>
          <path d="M8 4L4 8l4 4M12 4L8 8l4 4" />
        </svg>
        <span className={slim ? 'sr-only' : 'flex-1 translate-y-[1.5px] text-left text-[13px]'}>{slim ? 'Show tool names' : 'Icons only'}</span>
      </button>
    </div>
  )
}

/**
 * The room the canvas leaves at each side on a wide screen when it fits the
 * image, on both sides so the image stays centered. The panel is a column
 * beside the canvas, so this is only a margin round the art.
 */
export const RAIL_ROOM = 40

const WIDE = '(min-width: 1024px)'
let wideQuery: MediaQueryList | null = null
const wideQ = () => (wideQuery ??= window.matchMedia(WIDE))
/** Whether the screen is wide enough for the desktop layout (Tailwind's lg), following resizes. */
export function useWide(): boolean {
  return useSyncExternalStore(
    (on) => {
      wideQ().addEventListener('change', on)
      return () => wideQ().removeEventListener('change', on)
    },
    () => wideQ().matches,
    () => true,
  )
}
