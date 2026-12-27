// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { installRadioGroups } from './radioGroups'

const settle = () => new Promise((r) => setTimeout(r, 0))

describe('radio groups', () => {
  let stop = () => {}
  afterEach(() => {
    stop()
    document.body.innerHTML = ''
  })
  it('has one Tab stop, on the chosen option, and the arrows choose the next', async () => {
    document.body.innerHTML = `<div role="radiogroup">
      <button role="radio" aria-checked="false">A</button>
      <button role="radio" aria-checked="true">B</button>
      <button role="radio" aria-checked="false" disabled>C</button>
      <button role="radio" aria-checked="false">D</button></div>`
    const [a, b, , d] = [...document.querySelectorAll('button')]
    const picked: string[] = []
    for (const r of [a, b, d])
      r.addEventListener('click', () => {
        picked.push(r.textContent!)
        document.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === r)))
      })
    stop = installRadioGroups()
    expect([a, b, d].map((r) => r.tabIndex)).toEqual([-1, 0, -1])
    b.focus()
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(document.activeElement).toBe(d)
    expect(picked).toEqual(['D'])
    await settle()
    expect([a, b, d].map((r) => r.tabIndex)).toEqual([-1, -1, 0])
    d.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(document.activeElement).toBe(a)
    a.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(document.activeElement).toBe(d)
  })
})
