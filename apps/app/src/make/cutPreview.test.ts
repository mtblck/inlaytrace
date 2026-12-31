import { afterEach, describe, expect, it, vi } from 'vitest'
import { cutPreviewSize, drawCut, forgetCutPreview, KERF_MM, pageOfDrawing, sheetMm } from './cutPreview'
import type { Drawable } from '../lib/vectorExport'

// Two squares side by side on a 200 × 100 drawing, sharing the edge at x = 100, and a stroke.
const drawing: Drawable = {
  width: 200,
  height: 100,
  background: null,
  paths: [
    { d: 'M20 20L100 20L100 80L20 80Z', fill: '#000000' },
    { d: 'M100 20L180 20L180 80L100 80Z', fill: '#ff0000' },
    { d: 'M30 50L90 50', fill: '#000000', stroke: 2 },
  ],
}

/** A 2D context that keeps what was asked of it. */
function fakeContext() {
  const strokes: { width: number; alpha: number; color: string }[] = []
  const ctx = {
    lineWidth: 1,
    globalAlpha: 1,
    strokeStyle: '',
    lineJoin: '',
    lineCap: '',
    transform: [] as number[],
    putImageData: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setTransform(...m: number[]) {
      ctx.transform = m
    },
    stroke() {
      strokes.push({ width: ctx.lineWidth, alpha: ctx.globalAlpha, color: ctx.strokeStyle })
    },
  }
  return { ctx, strokes }
}

afterEach(() => vi.unstubAllGlobals())

describe('the Laser cut material preview', () => {
  it('keeps the page’s proportions, its long side at most the size asked', () => {
    expect(cutPreviewSize({ x: 0, y: 0, width: 200, height: 100 }, 1600)).toEqual({ width: 1600, height: 800 })
    expect(cutPreviewSize({ x: 0, y: 0, width: 50, height: 400 }, 1000)).toEqual({ width: 125, height: 1000 })
    expect(pageOfDrawing(drawing)).toEqual({ x: 0, y: 0, width: 200, height: 100 })
    // Fitted to the stage it shows in: no more pixels than it has.
    expect(cutPreviewSize({ x: 0, y: 0, width: 200, height: 100 }, 1600, { width: 600, height: 600 })).toEqual({ width: 600, height: 300 })
    expect(cutPreviewSize({ x: 0, y: 0, width: 200, height: 100 }, 1600, { width: 4000, height: 100 })).toEqual({ width: 200, height: 100 })
  })

  it('draws the sheet once for a material and size: an edit to the drawing redraws only the lines', () => {
    vi.stubGlobal('Path2D', class {})
    vi.stubGlobal('ImageData', class {})
    forgetCutPreview()
    const { ctx } = fakeContext()
    const sheet = { width: 200, height: 100, unit: 'mm' as const }
    drawCut(ctx as unknown as CanvasRenderingContext2D, drawing, sheet, 'birch', 400, 200)
    drawCut(ctx as unknown as CanvasRenderingContext2D, { ...drawing, paths: drawing.paths.slice(0, 1) }, sheet, 'birch', 400, 200)
    drawCut(ctx as unknown as CanvasRenderingContext2D, drawing, sheet, 'walnut', 400, 200)
    const [a, b, c] = ctx.putImageData.mock.calls.map((call) => call[0])
    expect(a).toBe(b)
    expect(c).not.toBe(a)
  })

  it('measures the sheet in mm at the export size', () => {
    expect(sheetMm({ width: 4, height: 2, unit: 'in' })).toBeCloseTo(101.6)
    expect(sheetMm({ width: 96, height: 48, unit: 'px' })).toBeCloseTo(25.4)
  })

  it('draws the material, then score lines lighter than the cuts, a kerf wide', () => {
    vi.stubGlobal('Path2D', class {})
    vi.stubGlobal('ImageData', class {})
    const { ctx, strokes } = fakeContext()
    // 200 mm across on a 1000 px canvas: 5 px per mm, 5 px per drawing px.
    const n = drawCut(ctx as unknown as CanvasRenderingContext2D, drawing, { width: 200, height: 100, unit: 'mm' }, 'birch', 1000, 500)
    expect(ctx.putImageData).toHaveBeenCalledOnce()
    expect(n.cuts).toBeGreaterThan(0)
    expect(n.scores).toBe(1)
    expect(ctx.transform).toEqual([5, 0, 0, 5, -0, -0])
    // Score, then the char round the cuts, then the cuts: all in the burn's color.
    expect(strokes.map((s) => s.alpha)).toEqual([0.55, 0.25, 1])
    expect(new Set(strokes.map((s) => s.color))).toEqual(new Set(['#4a2a12']))
    // The cut is 0.2 mm, 1 px at 5 px per mm, so never under 1.5 px: in drawing px that is 0.3.
    expect(strokes[2].width).toBeCloseTo(Math.max(1.5, KERF_MM * 5) / 5)
    expect(strokes[0].width).toBeLessThan(strokes[2].width)
  })
})
