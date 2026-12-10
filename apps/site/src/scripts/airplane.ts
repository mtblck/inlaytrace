/**
 * The airplane-mode demo in the privacy section (components/Private.astro).
 * The switch only plays the demo: it never touches the connection. Turning it
 * on replays Inlay's real trace of the sample badge, its 12 shapes settling
 * over the 64 px pixels largest first, while the meter counts shapes and nodes
 * and "Your image sent" stays at 0 B. It flips itself on the first time the
 * section comes into view. Under reduced motion the trace shows finished.
 * The page renders it finished too, so without this script nothing is missing.
 */
const sw = document.getElementById('air')
const stage = document.getElementById('air-stage')
const mode = document.getElementById('air-mode')
const shapesOut = document.getElementById('air-shapes')
const nodesOut = document.getElementById('air-nodes')
const still = matchMedia('(prefers-reduced-motion: reduce)')

if (sw && stage && mode && shapesOut && nodesOut) {
  const paths = [...stage.querySelectorAll<SVGPathElement>('svg path')]
  const nodes = paths.map((p) => (p.getAttribute('d')?.match(/[MLCQ]/g) ?? []).length)
  // Largest shapes first: the paper, then the sky and the mountains, then the details.
  const order = [0, 3, 1, 2, 4, 8, 6, 9, 5, 11, 7, 10].filter((i) => i < paths.length)
  let timers: number[] = []

  const show = (count: number) => {
    shapesOut.textContent = String(count)
    nodesOut.textContent = String(order.slice(0, count).reduce((n, i) => n + nodes[i], 0))
  }
  const finish = () => {
    paths.forEach((p) => p.classList.add('in'))
    stage.classList.add('done')
    show(order.length)
  }
  const trace = () => {
    timers.forEach(clearTimeout)
    timers = []
    stage.classList.add('tracing')
    if (still.matches) return finish()
    paths.forEach((p) => p.classList.remove('in'))
    stage.classList.remove('done')
    show(0)
    order.forEach((i, k) =>
      timers.push(
        window.setTimeout(() => {
          paths[i].classList.add('in')
          show(k + 1)
          if (k === 5) stage.classList.add('done')
        }, 380 + k * 140),
      ),
    )
  }
  const setMode = () => {
    const on = sw.getAttribute('aria-checked') === 'true'
    mode.textContent = on ? 'Airplane mode (demo)' : navigator.onLine ? 'Online' : 'Offline'
    mode.classList.toggle('on', on)
  }
  const flip = (on: boolean) => {
    sw.setAttribute('aria-checked', String(on))
    setMode()
    if (on) trace()
  }

  sw.addEventListener('click', () => flip(sw.getAttribute('aria-checked') !== 'true'))
  stage.addEventListener('click', trace)
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      trace()
    }
  })
  addEventListener('online', setMode)
  addEventListener('offline', setMode)
  setMode()

  // The first time the demo scrolls into view, the switch flips itself and the badge traces.
  const seen = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      seen.disconnect()
      if (sw.getAttribute('aria-checked') !== 'true') window.setTimeout(() => flip(true), still.matches ? 0 : 300)
    },
    { threshold: 0.5 },
  )
  seen.observe(stage)
}
