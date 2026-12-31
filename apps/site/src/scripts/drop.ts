/**
 * The home page hero's drop zone: an image dropped on the hero, or chosen with
 * "Choose a file", opens in the app. It goes through this browser's IndexedDB
 * (the app's lib/handoff.ts, the same origin), never a server. If the browser
 * won't keep it, the app opens as "Trace an image" does and asks for the file.
 */
import { giveHandoff, HANDOFF_MAX_BYTES } from '../../../app/src/lib/handoff'

const hero = document.querySelector<HTMLElement>('.m-hero')
const zone = document.getElementById('drop')
const input = document.getElementById('drop-input') as HTMLInputElement | null
const status = document.getElementById('drop-status')
const APP = '/app/?guide'

async function hand(file: File | undefined) {
  if (!file || !status) return
  if (!file.type.startsWith('image/')) {
    status.textContent = 'That isn’t an image. Drop a PNG or JPG.'
    return
  }
  status.textContent = 'Opening it in Inlay…'
  const kept = file.size <= HANDOFF_MAX_BYTES && (await giveHandoff(file))
  if (!kept) {
    status.textContent = 'This browser wouldn’t hold the image for the app. Opening the app: choose the file there.'
    setTimeout(() => location.assign(APP), 1600)
    return
  }
  location.assign(`${APP}&dropped`)
}

if (hero && zone && input && status) {
  zone.hidden = false
  input.addEventListener('change', () => void hand(input.files?.[0]))
  const files = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files')
  let depth = 0
  hero.addEventListener('dragenter', (e) => {
    if (!files(e)) return
    e.preventDefault()
    depth++
    hero.classList.add('dragging')
  })
  hero.addEventListener('dragover', (e) => {
    if (!files(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  })
  hero.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1)
    if (!depth) hero.classList.remove('dragging')
  })
  hero.addEventListener('drop', (e) => {
    if (!files(e)) return
    e.preventDefault()
    depth = 0
    hero.classList.remove('dragging')
    void hand(e.dataTransfer?.files[0])
  })
}
