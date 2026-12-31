import { describe, expect, it } from 'vitest'
import type { CleanupOp } from './cleanup'
import { detailStrokes, withMaskStrokes } from './cleanupRun'
import type { Source } from './image'

// Only the original's size is read: the strokes are carried from it through the list's crops and turns.
const source = (width: number, height: number) => ({ bitmap: { width, height } }) as unknown as Source
const mask = (tool: 'keep' | 'remove' | 'detail' | 'plain', x = 0.5): CleanupOp => ({ kind: 'mask', tool, size: 0.2, hardness: 0.3, points: [x, 0.5, 1] })
const opaque = (w: number) => new Uint8ClampedArray(w * w * 4).fill(255)
const alphaAt = (rgba: Uint8ClampedArray, w: number, x: number, y: number) => rgba[(y * w + x) * 4 + 3]

describe('Detail strokes beside Keep and Remove', () => {
  it('leaves the background mask alone, and draws the tint hard-edged with Less detail taking it back', () => {
    const w = 40
    const ops = [mask('detail'), mask('plain', 0.8)]
    const rgba = opaque(w)
    expect(withMaskStrokes(rgba, w, w, source(w, w), ops)).toBe(rgba)
    const tint = withMaskStrokes(rgba, w, w, source(w, w), [mask('detail'), mask('detail', 0.8), mask('plain', 0.8)], true)
    expect(alphaAt(tint, w, 20, 20)).toBe(0)
    // Hard-edged, as the area traced is, though painted at 30%: a pixel inside the dab's radius (4 px) is as taken as
    // its center, where Remove at the same hardness fades.
    expect(alphaAt(tint, w, 22, 20)).toBe(0)
    expect(alphaAt(withMaskStrokes(rgba, w, w, source(w, w), [mask('remove')]), w, 22, 20)).toBeGreaterThan(0)
    // Less detail took back the second stroke's dab.
    expect(alphaAt(tint, w, 32, 20)).toBe(255)
  })

  it('carries the strokes from the original through a later crop', () => {
    // Painted on a 1000 × 500 image, then cropped to its left half: the brush is twice the size it was, against the crop.
    const [stroke] = detailStrokes(source(1000, 500), [mask('detail', 0.25), { kind: 'crop', x: 0, y: 0, width: 0.5, height: 1 }])
    expect(stroke.points[0]).toBeCloseTo(0.5)
    expect(stroke.size).toBeCloseTo(0.4)
  })
})
