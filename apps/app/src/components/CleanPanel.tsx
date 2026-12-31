/**
 * Clean up mode's panel (#199, #202): quarter turns, an angle, flips, the brush, levels,
 * threshold, before and after, and the cleaned PNG. The canvas is CleanUp.tsx; both load
 * only when the mode is first opened.
 */
import { useMemo, useRef, useState } from 'react'
import {
  addOp,
  adjustmentOf, isDetailTool,
  LEVELS_DEFAULT,
  MIN_CROP_PX,
  setAdjustment,
  THRESHOLD_DEFAULT,
  type BrushSettings,
  type CleanupOp,
  type FillSettings,
  type Img,
} from '../lib/cleanup'
import { backgroundOf } from '../lib/cleanupPixels'
import { cleanedPixels, pngOf } from '../lib/cleanupRun'
import type { Ink } from '../lib/doc'
import type { Source } from '../lib/image'
import { Section, Slider } from './controls/fields'
import { fillOp, hex2, isMaskTool, isPaintTool, selectionOf, sizeToSlider, sliderToSize, type BrushTool, type CleanTool, type CropDraft, type MaskState } from './CleanUp'

/** The crop fields before a box is drawn: the whole image. */
const WHOLE: CropDraft = { x: 0, y: 0, width: 1, height: 1 }

export function CleanPanel(p: {
  source: Source
  ops: CleanupOp[]
  /** Change the list; edits sharing a key (one slider's drag) undo together. */
  onOps: (ops: CleanupOp[], key?: string) => void
  tool: CleanTool
  draft: CropDraft | null
  onDraft: (d: CropDraft | null) => void
  onApplyCrop: () => void
  showOriginal: boolean
  onShowOriginal: (on: boolean) => void
  /** The list differs from what was traced: leaving the mode re-traces. */
  pending: boolean
  onSave: (blob: Blob, name: string) => void
  /** What downloads are named after: the image's name, or the one you gave it. */
  fileBase: string
  brush: BrushSettings
  onBrush: (b: BrushSettings) => void
  /** The trace's inks, most used first: a stroke in one of them lands in that ink. */
  inks: Ink[]
  picking: boolean
  onPicking: (on: boolean) => void
  fill: FillSettings
  onFill: (f: FillSettings) => void
  wand: number[] | null
  onWand: (seeds: number[] | null) => void
  mask: MaskState
}) {
  const size = useMemo(() => cleanedPixels(p.source, p.ops), [p.source, p.ops])
  const [angle, setAngle] = useState('')
  const seq = useRef(0)
  const levels = adjustmentOf(p.ops, 'levels')
  const threshold = adjustmentOf(p.ops, 'threshold')
  // One slider drag, one undo step: the key changes when the pointer lets go.
  const sliderKey = (name: string) => `${name}-${seq.current}`
  const endSlide = () => seq.current++
  const px = (f: number, n: number) => Math.round(f * n)

  return (
    <>
      <Section row="tool" tool title={{ crop: 'Crop', straighten: 'Straighten', brush: 'Brush', eraser: 'Eraser', despeckle: 'Despeckle', heal: 'Heal', fill: 'Fill', wand: 'Magic wand', keep: 'Keep', remove: 'Remove', detail: 'Detail', plain: 'Less detail' }[p.tool]}>
        {isPaintTool(p.tool) ? (
          <BrushFields {...p} tool={p.tool} background={backgroundOf(size)} />
        ) : p.tool === 'fill' || p.tool === 'wand' ? (
          <FillFields {...p} tool={p.tool} img={size} background={backgroundOf(size)} />
        ) : p.tool === 'crop' ? (
          <div className="space-y-2">
            <p className="field-hint">Drag a box on the image, or type its edges below; drag its edges or corners to adjust. Cutting away borders and watermarks also makes the trace quicker.</p>
            {/* Always shown, so a crop can be made without a pointer: until there's a box, they show the whole image. */}
            <>
                <div className="grid grid-cols-2 gap-2" data-crop-fields="">
                  {(
                    [
                      ['X', 'x', size.width],
                      ['Y', 'y', size.height],
                      ['W', 'width', size.width],
                      ['H', 'height', size.height],
                    ] as const
                  ).map(([label, k, n]) => (
                    <label key={k} className="flex items-center gap-2">
                      <span className="field-label w-3 shrink-0">{label}</span>
                      <input
                        type="number"
                        aria-label={`Crop ${{ x: 'left', y: 'top', width: 'width', height: 'height' }[k]}`}
                        className="w-full min-w-0 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
                        value={px((p.draft ?? WHOLE)[k], n)}
                        onChange={(e) => {
                          const v = Number(e.target.value)
                          if (!Number.isFinite(v)) return
                          const d = { ...(p.draft ?? WHOLE) }
                          const f = Math.max(0, v) / n
                          // With no box yet the draft is the whole image: Left and Top then shrink it to fit, rather than snapping back to 0.
                          if (k === 'x') {
                            d.x = Math.min(f, p.draft ? 1 - d.width : 1 - MIN_CROP_PX / n)
                            if (!p.draft) d.width = 1 - d.x
                          } else if (k === 'y') {
                            d.y = Math.min(f, p.draft ? 1 - d.height : 1 - MIN_CROP_PX / n)
                            if (!p.draft) d.height = 1 - d.y
                          }
                          else if (k === 'width') d.width = Math.min(Math.max(f, MIN_CROP_PX / n), 1 - d.x)
                          else d.height = Math.min(Math.max(f, MIN_CROP_PX / n), 1 - d.y)
                          p.onDraft(d)
                        }}
                      />
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn btn-primary" onClick={p.onApplyCrop} disabled={!p.draft}>
                    Crop
                  </button>
                  <button className="btn" onClick={() => p.onDraft(null)} disabled={!p.draft}>
                    Cancel
                  </button>
                </div>
              </>
          </div>
        ) : (
          <p className="field-hint">Drag along a line in the image that should be level or upright, such as a horizon, a border or a column of text. The image turns to match.</p>
        )}
      </Section>

      <Section title="Rotate and flip" row="rotate" summary={turnsSummary(p.ops)}>
        <div className="space-y-2">
          <div className="grid grid-cols-4 gap-1" role="group" aria-label="Rotate and flip">
            <button className="btn h-8 px-1 text-[12px]" onClick={() => p.onOps(addOp(p.ops, { kind: 'rotate', degrees: -90 }))} title="Rotate a quarter turn counterclockwise">
              ⟲ 90°
            </button>
            <button className="btn h-8 px-1 text-[12px]" onClick={() => p.onOps(addOp(p.ops, { kind: 'rotate', degrees: 90 }))} title="Rotate a quarter turn clockwise">
              ⟳ 90°
            </button>
            <button className="btn h-8 px-1 text-[12px]" onClick={() => p.onOps(addOp(p.ops, { kind: 'flip', axis: 'horizontal' }))} title="Flip left to right">
              Flip ↔
            </button>
            <button className="btn h-8 px-1 text-[12px]" onClick={() => p.onOps(addOp(p.ops, { kind: 'flip', axis: 'vertical' }))} title="Flip top to bottom">
              Flip ↕
            </button>
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const v = Number(angle)
              if (angle.trim() && Number.isFinite(v) && Math.abs(v) <= 360) p.onOps(addOp(p.ops, { kind: 'rotate', degrees: v }))
              setAngle('')
            }}
          >
            <input
              type="number"
              step="any"
              aria-label="Rotate by degrees, clockwise"
              placeholder="Angle, °"
              className="w-full min-w-0 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
              value={angle}
              onChange={(e) => setAngle(e.target.value)}
            />
            <button className="btn h-8 shrink-0 px-3 text-[12.5px]" type="submit">
              Rotate
            </button>
          </form>
        </div>
      </Section>

      <Section
        title="Levels"
        row="levels"
        summary={[levels ? `${levels.black} / ${levels.gamma.toFixed(2)} / ${levels.white}` : 'Off', threshold && 'black and white'].filter(Boolean).join(' · ')}
        action={
          levels && (
            <button className="text-[12.5px] text-ink-muted hover:text-ink" onClick={() => p.onOps(setAdjustment(p.ops, 'levels', null))}>
              Reset
            </button>
          )
        }
      >
        <div className="space-y-3" onPointerUp={endSlide} onKeyUp={endSlide}>
          {(
            [
              ['black', 'Black point', 0, 254, 'Everything this dark or darker becomes black: faded ink comes back.'],
              ['white', 'White point', 1, 255, 'Everything this light or lighter becomes white: gray paper turns clean white.'],
            ] as const
          ).map(([k, label, min, max, hint]) => {
            const l = levels ?? LEVELS_DEFAULT
            return (
              <Slider
                key={k}
                label={label}
                value={l[k]}
                min={min}
                max={max}
                step={1}
                hint={hint}
                format={String}
                onChange={(v) => {
                  const next = { ...l, [k]: v }
                  if (next.black >= next.white) return
                  p.onOps(setAdjustment(p.ops, 'levels', next), sliderKey(k))
                }}
              />
            )
          })}
          <Slider
            label="Midtones"
            value={Math.log2((levels ?? LEVELS_DEFAULT).gamma)}
            min={-2}
            max={2}
            step={0.05}
            hint="Brighten or darken the middle grays without moving black or white."
            format={(v) => (2 ** v).toFixed(2)}
            onChange={(v) => p.onOps(setAdjustment(p.ops, 'levels', { ...(levels ?? LEVELS_DEFAULT), gamma: Math.round(2 ** v * 100) / 100 }), sliderKey('gamma'))}
          />
        </div>
      </Section>

      <Section title="Threshold" sub="levels">
        <div className="space-y-3" onPointerUp={endSlide} onKeyUp={endSlide}>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={!!threshold} onChange={(e) => p.onOps(setAdjustment(p.ops, 'threshold', e.target.checked ? THRESHOLD_DEFAULT : null))} />
            Black and white only
          </label>
          {threshold && (
            <Slider
              label="Level"
              value={threshold.level}
              min={1}
              max={255}
              step={1}
              hint="Lighter than this turns white, darker turns black. The one-click fix for line art."
              format={String}
              onChange={(v) => p.onOps(setAdjustment(p.ops, 'threshold', { kind: 'threshold', level: v }), sliderKey('threshold'))}
            />
          )}
        </div>
      </Section>

      <Section title="Cleaned image" row="cleaned" summary={`${size.width} × ${size.height} px${p.ops.length ? '' : ', no changes'}`}>
        <div className="space-y-2">
          <p className="field-hint" data-clean-size="">
            {size.width} × {size.height} px.{' '}
            {p.pending ? 'Leaving Clean up traces the cleaned image.' : p.ops.length ? 'This is what’s traced.' : 'No changes yet: the original is traced.'}
          </p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            <button className="btn" aria-pressed={p.showOriginal} onClick={() => p.onShowOriginal(!p.showOriginal)} title="Compare with the image as you opened it">
              {p.showOriginal ? 'Show cleaned' : 'Show original'}
            </button>
            {/* On a desktop Download PNG is pinned at the foot of the panel. */}
            <button className="btn lg:hidden" onClick={async () => p.onSave(await pngOf(cleanedPixels(p.source, p.ops)), `${p.fileBase}-cleaned.png`)}>
              Download PNG
            </button>
          </div>
          {p.ops.length > 0 && (
            <button className="btn w-full" onClick={() => p.onOps([])}>
              Undo all clean-up
            </button>
          )}
        </div>
      </Section>
    </>
  )
}

/** Rotate and flip, folded: how many turns and flips, or None. */
function turnsSummary(ops: CleanupOp[]): string {
  const n = ops.filter((o) => o.kind === 'rotate' || o.kind === 'flip').length
  return n ? `${n} ${n === 1 ? 'change' : 'changes'}` : 'None'
}

function BrushFields(p: {
  tool: BrushTool
  mask: MaskState
  brush: BrushSettings
  onBrush: (b: BrushSettings) => void
  inks: Ink[]
  picking: boolean
  onPicking: (on: boolean) => void
  background: [number, number, number, number]
}) {
  const b = p.brush
  const bg = p.background[3] ? `#${p.background.slice(0, 3).map(hex2).join('')}` : null
  return (
    <div className="space-y-3" data-brush-fields={p.tool}>
      <p className="field-hint">
        {p.tool === 'brush'
          ? 'Paint over gaps in an outline, holes in a fill or a broken letter. Alt-click the image to pick its color. A pen’s pressure sets the width.'
          : p.tool === 'despeckle'
            ? 'Paint over JPEG noise and specks: they even out and merge into the color around them, only where you paint. Shapes more than a quarter of the brush’s size stay.'
            : p.tool === 'heal'
              ? 'Paint over a mark (a stain, a watermark, a stray line) to fill it in from the pixels around it, keeping edges that run through it sharp.'
              : isMaskTool(p.tool)
                ? isDetailTool(p.tool) ? `${p.tool === 'detail' ? 'Paint over a face, small text or anything else that needs more detail: when you leave Clean up, that area is traced again at 2× and set into the trace, the rest as before.' : 'Paint over the tinted area to take it out of the area traced at 2×.'} The tint shows the area. It keeps the trace’s colors, and is slower the bigger it is.` : `${p.tool === 'keep' ? 'Paint over what Remove the background took but should have kept, such as a pale edge or a thin part.' : 'Paint over what Remove the background left but should have taken, such as a shadow or a gap between shapes.'} The tint shows what’s removed. Your strokes apply each time it runs, so changing the image doesn’t lose them.`
                : bg
            ? `Paints the background color, ${bg}, so stray marks, dust and signatures trace as nothing.`
            : 'Paints the background, which is transparent here, so stray marks trace as nothing.'}
      </p>
      {isMaskTool(p.tool) && !isDetailTool(p.tool) && p.mask !== 'ready' && (
        <p className="field-hint" data-mask-state={p.mask}>
          {p.mask === 'working' ? 'Removing the background…' : p.mask === 'stale' ? 'The image has changed since the background was removed: leave Clean up to remove it again, then come back to paint its mask.' : 'Turn on Remove the background (in Trace) first.'}
        </p>
      )}
      <Slider label="Size" value={sizeToSlider(b.size)} min={0} max={1} step={0.005} hint="[ and ] make it smaller and bigger." format={() => `${b.size} px`} onChange={(v) => p.onBrush({ ...b, size: sliderToSize(v) })} />
      {!isDetailTool(p.tool) && <Slider
        label="Hardness"
        value={Math.round(b.hardness * 100)}
        min={0}
        max={100}
        step={5}
        hint="Hard for a crisp edge that joins an outline; soft to even out a blotchy fill. Shift + [ and ] change it."
        format={(v) => `${v}%`}
        onChange={(v) => p.onBrush({ ...b, hardness: v / 100 })}
      />}
      {p.tool === 'brush' && <ColourFields {...p} />}
    </div>
  )
}

/** The brush colour, which Fill and the wand use too: the picker, the image, or the trace's own colours. */
function ColourFields(p: { brush: BrushSettings; onBrush: (b: BrushSettings) => void; inks: Ink[]; picking: boolean; onPicking: (on: boolean) => void }) {
  const b = p.brush
  const swatches = [...new Set(p.inks.map((i) => i.hex.toLowerCase()))].slice(0, 16)
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input type="color" className="size-8 shrink-0 cursor-pointer rounded border border-rule" value={b.color} onChange={(e) => p.onBrush({ ...b, color: e.target.value })} aria-label="Brush color" />
        <span className="num grow text-[13px]" data-brush-colour="">
          {b.color}
        </span>
        <button className="btn h-8 px-3 text-[12.5px]" aria-pressed={p.picking} onClick={() => p.onPicking(!p.picking)}>
          {p.picking ? 'Click the image…' : 'Pick from image'}
        </button>
      </div>
      {swatches.length > 0 && (
        <div>
          <p className="field-label mb-1">The trace’s colors</p>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Brush color from the trace">
            {swatches.map((hex) => (
              <button
                key={hex}
                className={`size-6 rounded border ${hex === b.color.toLowerCase() ? 'border-ink ring-1 ring-ink' : 'border-rule'}`}
                style={{ background: hex }}
                title={hex}
                aria-label={`Paint in ${hex}`}
                aria-pressed={hex === b.color.toLowerCase()}
                onClick={() => p.onBrush({ ...b, color: hex })}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Fill and the magic wand: tolerance, touching only, the colour, and for the wand what to do with what it took. */
function FillFields(p: {
  tool: 'fill' | 'wand'
  img: Img
  fill: FillSettings
  onFill: (f: FillSettings) => void
  wand: number[] | null
  onWand: (seeds: number[] | null) => void
  ops: CleanupOp[]
  onOps: (ops: CleanupOp[], key?: string) => void
  brush: BrushSettings
  onBrush: (b: BrushSettings) => void
  inks: Ink[]
  picking: boolean
  onPicking: (on: boolean) => void
  background: [number, number, number, number]
}) {
  const f = p.fill
  const sel = p.tool === 'wand' && p.wand ? selectionOf(p.img, p.wand, f) : null
  const bg = p.background[3] ? `the background color, #${p.background.slice(0, 3).map(hex2).join('')}` : 'transparent'
  const apply = (color?: string) => {
    if (!p.wand) return
    p.onOps(addOp(p.ops, fillOp(p.wand, f, color)))
    p.onWand(null)
  }
  return (
    <div className="space-y-3" data-fill-fields={p.tool}>
      <p className="field-hint">
        {p.tool === 'fill'
          ? 'Click the image to fill the area you click in the brush color: a blotchy background, a speckled fill, a letter’s inside. Alt-click picks the color.'
          : 'Click the image to select an area of one color; Shift-click to add another. Then fill it in the brush color, or clear it to the background.'}
      </p>
      <Slider
        label="Tolerance"
        value={f.tolerance}
        min={0}
        max={128}
        step={1}
        hint="How far a color may stray from the one you clicked and still count. Raise it to take in a JPEG’s noise or an edge’s soft pixels."
        format={String}
        onChange={(v) => p.onFill({ ...f, tolerance: v })}
      />
      <div>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={f.contiguous} onChange={(e) => p.onFill({ ...f, contiguous: e.target.checked })} />
          Touching only
        </label>
        <p className="field-hint">Off, it takes that color everywhere in the image.</p>
      </div>
      {p.tool === 'wand' && (
        <div className="space-y-2" data-wand-actions="">
          <p className="field-hint" data-wand-count="">
            {sel ? `${sel.count.toLocaleString()} px selected.` : 'Nothing selected.'}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button className="btn px-1" disabled={!sel?.count} onClick={() => apply(p.brush.color)} title={`Fill the selection with ${p.brush.color}`}>
              Fill
            </button>
            <button className="btn px-1" disabled={!sel?.count} onClick={() => apply()} title={`Clear the selection to ${bg}`}>
              Clear
            </button>
            <button className="btn px-1" disabled={!p.wand} onClick={() => p.onWand(null)}>
              Deselect
            </button>
          </div>
          <p className="field-hint">Clear paints {bg}, so what it takes traces as nothing. Delete clears; Esc deselects.</p>
        </div>
      )}
      <ColourFields {...p} />
    </div>
  )
}
