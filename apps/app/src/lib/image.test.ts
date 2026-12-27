import { describe, expect, it, vi } from 'vitest'
import { canTraceFiner, cannotOpen, fileTitle, loadSource, traceScale, typed, type Source } from './image'

describe('traceScale', () => {
  it('enlarges a mid-size image a full 2× for fine detail, up to 3200 px', () => {
    // A 1073 × 1600 poster: its own size without fine detail, 2× with it (not the 1.28× a 2048 px cap gave).
    expect(traceScale(1600, 2048)).toBe(1)
    expect(traceScale(1600, 2048, true, true)).toBe(2)
    expect(traceScale(2000, 2048, true, true)).toBe(1.6)
    // Pixel art (no upscaling) is never enlarged.
    expect(traceScale(1600, 4096, false, true)).toBe(1)
    // Small images are enlarged to 1024 px either way.
    expect(traceScale(256, 2048, true, true)).toBe(4)
  })
  it('has no jump at 2048 px, and treats 511 and 512 px as before', () => {
    expect(traceScale(511, 2048, true, true)).toBeCloseTo(1024 / 511)
    expect(traceScale(512, 2048)).toBe(1)
    expect(traceScale(512, 2048, true, true)).toBe(2)
    expect(traceScale(2047, 2048, true, true)).toBeCloseTo(3200 / 2047)
    expect(traceScale(2048, 2048, true, true)).toBe(1.5625)
    expect(traceScale(2048, 2048)).toBe(1)
  })
  it('raises the cap to 3200 px for fine detail: shrinks from there, not 2048', () => {
    expect(traceScale(3200, 2048, true, true)).toBe(1)
    expect(traceScale(4000, 2048, true, true)).toBe(0.8)
    expect(traceScale(8000, 2048, true, true)).toBe(0.4)
    expect(traceScale(4000, 2048)).toBe(0.512)
    // Pixel art's 4096 px cap stays where it is.
    expect(traceScale(4096, 4096, true, true)).toBe(1)
    expect(traceScale(5000, 4096, true, true)).toBe(0.8192)
  })
})

describe('canTraceFiner', () => {
  const sized = (long: number) => ({ bitmap: { width: long, height: Math.round(long * 0.75) } }) as unknown as Source

  it('offers fine detail wherever it changes the trace', () => {
    expect(canTraceFiner(sized(511), 2048)).toBe(false) // enlarged anyway
    expect(canTraceFiner(sized(512), 2048)).toBe(true)
    expect(canTraceFiner(sized(2048), 2048)).toBe(true)
    // Past the raised cap it still matters: 3200 px with it, 2048 without.
    expect(canTraceFiner(sized(3200), 2048)).toBe(true)
    expect(canTraceFiner(sized(4000), 2048)).toBe(true)
    expect(traceScale(4000, 2048, true, true)).not.toBe(traceScale(4000, 2048, true, false))
  })

  it('not past a cap fine detail doesn’t raise (pixel art’s 4096 px)', () => {
    expect(canTraceFiner(sized(3000), 4096)).toBe(true)
    expect(canTraceFiner(sized(4096), 4096)).toBe(false)
    expect(canTraceFiner(sized(5000), 4096)).toBe(false)
  })
})

describe('fileTitle', () => {
  it('makes a typed name safe for downloads, as an opened file’s is', () => {
    expect(fileTitle('My logo')).toBe('My-logo')
    expect(fileTitle('  shop sign.png ')).toBe('shop-sign')
    expect(fileTitle('final.v2')).toBe('final.v2')
    expect(fileTitle('a/b\\c:d*?"<>|')).toBe('a-b-c-d')
    expect(fileTitle('..hidden')).toBe('hidden')
    expect(fileTitle('x'.repeat(100))).toHaveLength(60)
  })
  it('is null when nothing is left, so the image keeps its own name', () => {
    expect(fileTitle('')).toBeNull()
    expect(fileTitle('   ')).toBeNull()
    expect(fileTitle('***')).toBeNull()
    expect(fileTitle('.svg')).toBeNull()
  })
})

describe('typed', () => {
  it('gives a file the type its name says when the system gave none, and leaves the rest', () => {
    expect(typed(new Blob(['x']), 'IMG_0001.HEIC').type).toBe('image/heic')
    expect(typed(new Blob(['x']), 'scan.page.tif').type).toBe('image/tiff')
    expect(typed(new Blob(['x']), 'notes').type).toBe('')
    const png = new Blob(['x'], { type: 'image/png' })
    expect(typed(png, 'odd.tiff')).toBe(png)
  })
})

describe('loadSource', () => {
  it('says which files it takes when given another kind', async () => {
    await expect(loadSource(new Blob(['x'], { type: 'text/plain' }), 'notes.txt')).rejects.toThrow('That’s a text file. Open a PNG')
    expect(cannotOpen(new Blob(['x'], { type: 'application/pdf' }), 'a.pdf')).toMatch(/^That’s a PDF./)
    expect(cannotOpen(new Blob(['x'], { type: 'application/postscript' }), 'logo.ai')).toMatch(/^That’s an .ai file\./)
    expect(cannotOpen(new Blob(['x']), 'logo.svg')).toBeNull()
    expect(cannotOpen(new Blob(['x'], { type: 'image/png' }), 'a.png')).toBeNull()
    await expect(loadSource(new Blob(['x']), 'constructor')).rejects.toThrow('an unknown kind')
  })
  it('says what to do with a HEIC the browser can’t read', async () => {
    await expect(loadSource(new Blob(['x']), 'IMG_0001.HEIC')).rejects.toThrow(/Safari.*JPG/)
  })
  it('says a PNG or JPEG the browser can’t decode may be damaged', async () => {
    const refuse = vi.fn(() => Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')))
    vi.stubGlobal('createImageBitmap', refuse)
    try {
      for (const [type, name] of [['image/png', 'cut-short.png'], ['image/jpeg', 'scrambled.jpg']]) {
        await expect(loadSource(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type }), name)).rejects.toThrow('That image could not be read. It may be damaged or in an unsupported format.')
      }
      expect(refuse).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
