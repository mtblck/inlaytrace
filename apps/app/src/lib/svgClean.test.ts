import { describe, expect, it } from 'vitest'
import { cleanSvg } from './svgClean'

const EVIL = `<?xml version="1.0"?>
<?xml-stylesheet href="https://evil.example/s.css"?>
<!DOCTYPE svg [<!ENTITY x "boo">]>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" onload="steal()">
  <script>steal()</script>
  <style>@import url(https://evil.example/a.css); rect { fill: url(https://evil.example/b.png) } .k { fill: url(#sky) }</style>
  <defs><linearGradient id="sky"><stop offset="0" stop-color="#36c"/></linearGradient></defs>
  <rect width="50" height="50" fill="url(#sky)" onclick="steal()" style="stroke: url(https://evil.example/c.png)"/>
  <a href="javascript:steal()" target="_blank"><circle r="20" fill="#00f"/></a>
  <a xlink:href="javascript:steal()"><circle r="10" fill="#0f0"/></a>
  <image href="https://evil.example/t.png" width="9" height="9"/>
  <image href="data:image/png;base64,iVBORw0KGgo=" width="9" height="9"/>
  <image href="data:image/svg+xml;base64,PHN2Zy8+" width="9" height="9"/>
  <use href="https://evil.example/u.svg#a"/><use href="#sky"/>
  <foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="steal()"/></div></foreignObject>
  <iframe xmlns="http://www.w3.org/1999/xhtml" src="https://evil.example"/>
  <animate attributeName="href" to="javascript:steal()"/>
  <set attributeName="onmouseover" to="steal()"/>
  <animate attributeName="opacity" from="0" to="1" dur="1s"/>
  <text>&x;</text>
</svg>`

describe('cleanSvg', () => {
  const out = cleanSvg(EVIL)
  it('leaves nothing that runs', () => {
    expect(out).not.toMatch(/steal|<script|foreignObject|iframe|javascript:|onload|onclick|onerror|<set/i)
  })
  it('leaves nothing that loads from outside the file', () => {
    expect(out).not.toMatch(/evil\.example|@import|xml-stylesheet|DOCTYPE/)
    expect(out).not.toMatch(/data:image\/svg/)
  })
  it('keeps what draws', () => {
    const doc = new DOMParser().parseFromString(out, 'image/svg+xml')
    expect(doc.querySelectorAll('rect, circle, linearGradient').length).toBe(4)
    expect(doc.querySelector('rect')!.getAttribute('fill')).toBe('url(#sky)')
    expect(out).toContain('url(#sky) }')
    expect(out).toContain('data:image/png;base64')
    expect(out).toContain('href="#sky"')
    expect(out).toContain('attributeName="opacity"')
    expect(doc.querySelector('text')!.textContent).toBe('boo')
  })
  it('leaves nothing outside however the CSS is spelled', () => {
    const tricks = [
      String.raw`<style>svg{background:u\72l(http://evil.example/1)}</style>`,
      String.raw`<style>svg{background:u\\\\72l(http://evil.example/1b)}</style>`,
      String.raw`<style>@\69mport "http://evil.example/2";</style>`,
      String.raw`<style>@font-face{font-family:f;src:u\72l(http://evil.example/3)}</style>`,
      '<style>svg{background:url("http://ev\\\nil.example/4")}</style>',
      String.raw`<style>svg{background:url(http://evil.example/5;x)}</style>`,
      `<style>svg{background:image-set("http://evil.example/6" 1x)}</style>`,
      String.raw`<rect width="9" height="9" style="background-image:\75rl(http://evil.example/7)"/>`,
      String.raw`<rect width="9" height="9" fill="u\72l(http://evil.example/8#a)" filter="\75rl(http://evil.example/9#f)"/>`,
      String.raw`<rect width="9" height="9"><animate attributeName="fill" to="u\72l(http://evil.example/10#a)"/></rect>`,
    ]
    for (const t of tricks) {
      const out = cleanSvg(`<svg xmlns="http://www.w3.org/2000/svg">${t}<rect width="5" height="5"/></svg>`)
      const doc = new DOMParser().parseFromString(out, 'image/svg+xml')
      const css = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('') + [...doc.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.value)).join(' ')
      const decoded = css.replace(/\\(?:\n|([0-9a-f]{1,6})\s?|(.))/gi, (_, h, c) => (h ? String.fromCodePoint(parseInt(h, 16)) : (c ?? '')))
      expect(decoded, t).not.toMatch(/url\(\s*['"]?http|@import|image-set/i)
      expect(doc.querySelectorAll('rect').length).toBeGreaterThan(0)
    }
  })
  it('keeps fonts and images written into the file, and animation names with spaces still count', () => {
    const out = cleanSvg(`<svg xmlns="http://www.w3.org/2000/svg"><style>@font-face{font-family:f;src:url(data:font/woff2;base64,d09GMg==)}</style><image href="data:image/png,abc"/><a><set attributeName=" href " to="javascript:steal()"/></a></svg>`)
    expect(out).toContain('data:font/woff2;base64')
    expect(out).toContain('href="data:image/png,abc"')
    expect(out).not.toMatch(/steal/)
  })
  it('gives nothing back for what isn’t an SVG', () => {
    expect(cleanSvg('<html><script>steal()</script></html>')).toBe('')
    expect(cleanSvg('not xml')).toBe('')
  })
})
