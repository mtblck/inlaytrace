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
import type { Tool } from './Canvas'
import { usePersisted } from '../lib/persisted'

/** Sticker & Cut is a mode of its own on a wide screen; a phone keeps the sticker in Trace's Export view. */
export type WorkMode = 'clean' | 'trace' | 'edit' | 'sticker'

export const MODE_LABEL: Record<WorkMode, string> = { clean: 'Clean up', trace: 'Trace', edit: 'Edit', sticker: 'Sticker & Cut' }

/** The mode tabs, above the canvas, the active one in the primary buttons' mustard. `edited` marks Edit when the drawing has shape edits. */
export function ModeSwitch({ modes, mode, onMode, edited }: { modes: WorkMode[]; mode: WorkMode; onMode: (m: WorkMode) => void; edited: boolean }) {
  return (
    <div role="tablist" aria-label="Mode" className="flex shrink-0 items-center gap-px overflow-hidden rounded-md border border-rule bg-rule" data-modes={modes.join(' ')}>
      {modes.map((m) => (
        <button
          key={m}
          role="tab"
          id={`tab-${m}`}
          aria-selected={mode === m}
          aria-controls={`panel-${m}`}
          onClick={() => onMode(m)}
          className={`flex items-center px-2.5 py-1 text-[13px] sm:px-3.5 ${mode === m ? 'bg-mark font-medium text-mark-ink' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
        >
          {MODE_LABEL[m]}
          {m === 'edit' && edited && (
            <span className={`ml-1.5 inline-block h-1.5 w-1.5 rounded-full ${mode === m ? 'bg-mark-ink' : 'bg-accent'}`} data-edited="">
              <span className="sr-only">(edited)</span>
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

/** `groupEnd` draws a divider after the tool, closing a group (Select and Node select). */
export type RailTool<T extends string> = { id: T; label: string; key: string; icon: ReactNode; disabled?: string; groupEnd?: boolean }

const icon = (d: string) => (
  <svg aria-hidden="true" className="shrink-0" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
    <path d={d} />
  </svg>
)

/** Select's solid arrow, or Node select's hollow one with a node at its tip. */
const arrow = (solid: boolean) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill={solid ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
    <path d="M5 3.5l10 6-4.5 1.2L8.2 15z" />
    {!solid && <path d="M2 1.5h3v3H2z" fill="currentColor" strokeWidth="1" />}
  </svg>
)

/** Edit mode's tools by name: the rail's buttons and the panel's heading. */
export const TOOL_LABEL: Record<Tool, string> = { select: 'Select', nodes: 'Node select', mirror: 'Mirror', fill: 'Fill', pen: 'Pen', shape: 'Shape', erase: 'Eraser', knife: 'Knife' }

/** Edit mode's tools, as the rail shows them. */
export const EDIT_TOOLS = (strokes: boolean, lineTrace = strokes): RailTool<Tool>[] => [
  // Select and Node select are a pair, as in Illustrator: the solid arrow moves whole shapes, the hollow one their nodes.
  { id: 'select', label: TOOL_LABEL.select, key: 'V', icon: arrow(true) },
  { id: 'nodes', label: TOOL_LABEL.nodes, key: 'A', icon: arrow(false), groupEnd: true },
  {
    id: 'mirror',
    label: TOOL_LABEL.mirror,
    key: 'M',
    icon: icon('M9 2v14M7 4L3 14h4zM11 4l4 10h-4z'),
    ...(strokes ? { disabled: 'Mirror works on filled shapes, and this trace has lines' } : {}),
  },
  {
    id: 'fill',
    label: TOOL_LABEL.fill,
    key: 'K',
    icon: icon('M3.5 9.5L9 4l5.5 5.5L9 15zM9 4L7 2M14.5 9.5c.8 1.4 1.5 2.4 1.5 3.2a1.5 1.5 0 01-3 0c0-.8.7-1.8 1.5-3.2z'),
    ...(lineTrace ? { disabled: 'Fill needs filled outlines, and this trace has lines (try Line art)' } : {}),
  },
  { id: 'pen', label: TOOL_LABEL.pen, key: 'P', icon: icon('M9 2l5 9-5 5-5-5zM9 2v7M9 11.5a1 1 0 100-2 1 1 0 000 2z') },
  { id: 'shape', label: TOOL_LABEL.shape, key: 'U', icon: icon('M2 9.5h6.5V16H2zM12.5 8a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM11 10l5 6h-6z') },
  {
    id: 'erase',
    label: TOOL_LABEL.erase,
    key: 'E',
    icon: icon('M10.5 3l4.5 4.5-7 7H4.5L2 12zM6 7.5L10.5 12M8 14.5h8'),
    ...(lineTrace ? { disabled: 'The Eraser works on filled shapes, and this trace has lines' } : {}),
  },
  {
    id: 'knife',
    label: TOOL_LABEL.knife,
    key: 'C',
    icon: icon('M2 16L13 5l2.5 2.5L6 16zM13 5l2-2.5'),
    ...(lineTrace ? { disabled: 'The Knife works on filled shapes, and this trace has lines' } : {}),
  },
]

/** Clean up's tools by name (#199, #200, #202, #205, #206, #204). */
export const CLEAN_TOOL_LABEL = { crop: 'Crop', straighten: 'Straighten', brush: 'Brush', eraser: 'Eraser', despeckle: 'Despeckle', heal: 'Heal', fill: 'Fill', wand: 'Magic wand', keep: 'Keep', remove: 'Remove' } as const
/** Keep and Remove paint over Remove background's mask, so they wait for it to be on. */
export const CLEAN_TOOLS = (removeBackground: boolean): RailTool<keyof typeof CLEAN_TOOL_LABEL>[] => [
  { id: 'crop', label: CLEAN_TOOL_LABEL.crop, key: 'C', icon: icon('M5 1.5V13h11.5M1.5 5H13v11.5') },
  { id: 'straighten', label: CLEAN_TOOL_LABEL.straighten, key: 'L', icon: icon('M2 12.5L16 5.5M2 15.5h14') },
  { id: 'brush', label: CLEAN_TOOL_LABEL.brush, key: 'B', icon: icon('M15.5 2.5L8 10M8 10c-2-.5-4 .5-4.5 3S2 16 2 16s2.5.5 5-.5 3-3 1-5.5') },
  { id: 'eraser', label: CLEAN_TOOL_LABEL.eraser, key: 'E', icon: icon('M10.5 3l4.5 4.5-7 7H4.5L2 12zM6 7.5L10.5 12M8 14.5h8') },
  { id: 'despeckle', label: CLEAN_TOOL_LABEL.despeckle, key: 'D', icon: icon('M3 3h1v1H3zM8 2h1v1H8zM14 4h1v1h-1zM5 8h1v1H5zM11 8h1v1h-1zM2 13h1v1H2zM8 13h1v1H8zM14 12h1v1h-1z') },
  { id: 'heal', label: CLEAN_TOOL_LABEL.heal, key: 'J', icon: icon('M4.5 11.5l7-7a2.1 2.1 0 013 3l-7 7a2.1 2.1 0 01-3-3zM7.5 8.5l3 3M8 6l.01.01M10 8l.01.01M6 10l.01.01M8 12l.01.01') },
  { id: 'fill', label: CLEAN_TOOL_LABEL.fill, key: 'G', icon: icon('M3.5 9.5L9 4l5.5 5.5L9 15zM9 4L7 2M14.5 9.5c.8 1.4 1.5 2.4 1.5 3.2a1.5 1.5 0 01-3 0c0-.8.7-1.8 1.5-3.2z') },
  { id: 'wand', label: CLEAN_TOOL_LABEL.wand, key: 'W', icon: icon('M2.5 15.5l8-8M9 6l2 2M12.5 1.5v3M15.5 4.5h-3M14.5 2.5l-1 1M15.5 8l-1-.5M8 2.5l.5 1') },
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
]

/**
 * The tool rail: the mode's tools, on a wide screen a box floating over the
 * canvas's top left corner, so the canvas keeps its size when the mode changes.
 * Its last button folds it to icons only (remembered in this browser, for every
 * mode). Undo and Redo sit in the mode bar above it.
 */
export function ToolRail<T extends string>(p: { tools: RailTool<T>[]; tool: T; onTool: (t: T) => void; swatch?: (slim: boolean) => ReactNode }) {
  const [box, setBox] = usePersisted('inlay:tool-box', { slim: false })
  const slim = box.slim
  const btn = `flex size-8 items-center justify-center rounded-md disabled:cursor-not-allowed disabled:text-ink-faint lg:h-9 ${slim ? 'lg:w-9' : 'lg:w-full lg:justify-start lg:gap-2.5 lg:px-2.5'}`
  return (
    <div
      className={`flex shrink-0 items-center gap-1 lg:absolute lg:top-[calc(var(--ruler,0px)+0.75rem)] lg:left-[calc(var(--ruler,0px)+0.75rem)] lg:z-20 lg:max-h-[calc(100%-1.5rem-var(--ruler,0px))] ${slim ? '' : 'lg:w-[168px]'} lg:flex-col lg:items-stretch lg:overflow-y-auto lg:rounded-lg lg:border lg:border-rule lg:bg-paper lg:p-1.5 lg:shadow-md`}
      data-rail=""
      data-slim={slim ? '' : undefined}
    >
      <div role="radiogroup" aria-label="Tool" className="flex gap-1 lg:flex-col">
        {p.tools.map((t) => (
          <Fragment key={t.id}>
            <button
              role="radio"
              aria-checked={p.tool === t.id}
              aria-keyshortcuts={t.key}
              title={t.disabled ?? `${t.label} (${t.key})`}
              disabled={!!t.disabled}
              onClick={() => p.onTool(t.id)}
              className={`${btn} ${p.tool === t.id ? 'bg-accent-dim text-accent' : 'text-ink-muted hover:bg-paper-sunk hover:text-ink'}`}
            >
              {t.icon}
              {/* Named by text, not aria-label, so it stays apart from the canvas's "Nodes" overlay checkbox for label lookups.
                  On a wide screen the name shows beside the icon, with the tool's key at the right, unless the box is folded. */}
              <span className={slim ? 'sr-only' : 'sr-only lg:not-sr-only lg:flex-1 lg:translate-y-[1.5px] lg:truncate lg:text-left lg:text-[13px] lg:font-medium'}>{t.label}</span>
              {/* The key as generated content, so it stays out of the button's name and text. */}
              {!slim && <span aria-hidden="true" data-key={t.key} className="hidden translate-y-px font-mono text-[11px] text-ink-faint after:content-[attr(data-key)] lg:inline" />}
            </button>
            {t.groupEnd && <span aria-hidden="true" className="w-px self-stretch bg-rule lg:my-0.5 lg:h-px lg:w-auto" data-rail-divider="" />}
          </Fragment>
        ))}
      </div>
      {/* The color in hand, under the tools as in most drawing programs (a wide screen only). */}
      {p.swatch && (
        <>
          <span aria-hidden="true" className="hidden bg-rule lg:my-0.5 lg:block lg:h-px" />
          <div className="hidden lg:block">{p.swatch(slim)}</div>
        </>
      )}
      <span aria-hidden="true" className="hidden bg-rule lg:my-0.5 lg:block lg:h-px" />
      <button
        type="button"
        aria-expanded={!slim}
        title={slim ? 'Show tool names' : 'Icons only'}
        onClick={() => setBox({ slim: !slim })}
        className={`${btn} hidden text-ink-faint hover:bg-paper-sunk hover:text-ink lg:flex`}
        data-rail-fold=""
      >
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
 * image: past the floating tool box (12 px in, 168 wide) and a gap, on both
 * sides so the image stays centered. Every mode leaves it, with a box or not,
 * so the image doesn't move or resize when the mode changes.
 */
export const RAIL_ROOM = 196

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
