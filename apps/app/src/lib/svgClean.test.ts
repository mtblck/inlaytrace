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
  it('gives nothing back for what isn’t an SVG', () => {
    expect(cleanSvg('<html><script>steal()</script></html>')).toBe('')
    expect(cleanSvg('not xml')).toBe('')
  })
})
