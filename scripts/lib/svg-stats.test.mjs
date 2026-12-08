import { describe, expect, it } from 'vitest'
import { pathStats, svgStats } from './svg-stats.mjs'

describe('pathStats', () => {
  it('counts one anchor per segment end, and the start of an open path', () => {
    expect(pathStats('M0 0L10 0L10 10')).toEqual({ anchors: 3, segments: { L: 2 } })
  })
  it('counts a closing line the Z draws, and not a last point already on the start', () => {
    expect(pathStats('M0 0L10 0L10 10Z').anchors).toBe(3)
    expect(pathStats('M0 0L10 0L10 10L0 0Z').anchors).toBe(3)
  })
  it('reads the pairs after a moveto as linetos, relative ones too', () => {
    expect(pathStats('M0 0 10 0 10 10').anchors).toBe(3)
    expect(pathStats('m5 5 10 0 0 10z')).toEqual({ anchors: 3, segments: { L: 2 } })
  })
  it('follows relative commands back to the start', () => {
    expect(pathStats('M0 0h10v10h-10v-10z').anchors).toBe(4)
  })
  it('names each kind of segment, with H and V as lines and S and T as their curves', () => {
    expect(pathStats('M0 0H5V5C6 6 7 7 8 8S9 9 10 10Q1 1 2 2T3 3A4 4 0 0 1 9 9').segments).toEqual({ L: 2, C: 2, Q: 2, A: 1 })
  })
  it('counts each subpath by itself', () => {
    expect(pathStats('M0 0L1 0L1 1ZM5 5L6 5L6 6Z').anchors).toBe(6)
  })
  it('reads numbers run together', () => {
    expect(pathStats('M1.5.5L-2-3l1e1.5').anchors).toBe(3)
  })
})

describe('svgStats', () => {
  it('counts shapes as an editor shows them', () => {
    const svg = '<svg><circle r="2" fill="#f00"/><ellipse rx="2" ry="1" fill="#f00"/><rect width="4" height="4" fill="#00f"/><rect width="4" height="4" rx="1" fill="#00f"/><rect width="4" height="4" rx="0" fill="#00F"/></svg>'
    const s = svgStats(svg)
    expect(s.anchors).toBe(4 + 4 + 4 + 8 + 4)
    expect(s.fillColors).toBe(2)
    expect(s.segments).toEqual({ circle: 1, ellipse: 1, rect: 3 })
  })
  it('counts a gradient as one fill, and the gradients', () => {
    const svg = '<svg><defs><linearGradient id="g"><stop stop-color="#fff"/></linearGradient></defs><path d="M0 0L1 0L1 1Z" fill="url(#g)"/><path d="M0 0L1 0L1 1Z" fill="#000"/></svg>'
    expect(svgStats(svg)).toMatchObject({ anchors: 6, fillColors: 2, gradients: 1 })
  })
  it('counts black for a file that writes no fill at all, and only then', () => {
    expect(svgStats('<svg><path d="M0 0L1 0L1 1Z"/></svg>').fillColors).toBe(1)
    expect(svgStats('<svg><path d="M0 0L1 0L1 1Z"/><path d="M0 0L1 0L1 1Z" fill="#123456"/></svg>').fillColors).toBe(1)
  })
  it('gives the size in bytes, not characters', () => {
    expect(svgStats('<svg>é</svg>').bytes).toBe(13)
  })
})
