/**
 * The home page hero's drop zone: an image dropped on the hero, or chosen with
 * "Choose a file", opens in the app. It goes through this browser's IndexedDB
 * (the app's lib/handoff.ts, the same origin), never a server; the app's own
 * lib/fileKind.ts says which files open. If the browser won't keep it, or it is
 * too large to pass along, the drop zone says so and links to the app.
 */
import { giveHandoff, HANDOFF_MAX_BYTES } from '../../../app/src/lib/handoff'
import { ACCEPTED, cannotOpen } from '../../../app/src/lib/fileKind'

const hero = document.querySelector<HTMLElement>('.m-hero')
const zone = document.getElementById('drop')
const input = document.getElementById('drop-input') as HTMLInputElement | null
const status = document.getElementById('drop-status')
const APP = '/app/?guide'

/** Says why the image can't be handed over, with a link to open the app and choose it there. */
function stuck(status: HTMLElement, why: string) {
  status.textContent = `${why} `
  const a = document.createElement('a')
  a.href = APP
  a.textContent = 'Open the app and choose it there'
  status.append(a, '.')
}

async function hand(files: FileList | null | undefined) {
  const file = files?.[0]
  if (!file || !status) return
  const why = cannotOpen(file, file.name)
  if (why) {
    status.textContent = why
    return
  }
  if (file.size > HANDOFF_MAX_BYTES) return stuck(status, 'That image is too large to pass along from here.')
  const more = files.length > 1 ? ' (the first of the images you dropped; the app opens several at once)' : ''
  status.textContent = `Opening it in Inlay…${more}`
  if (!(await giveHandoff(file))) return stuck(status, 'This browser wouldn’t hold the image for the app.')
  location.assign(`${APP}&dropped`)
}

if (hero && zone && input && status) {
  zone.hidden = false
  input.accept = ACCEPTED.join(',')
  input.addEventListener('change', () => void hand(input.files))
  // Back from the app brings the page back as it was left: start the drop zone afresh.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return
    status.textContent = ''
    input.value = ''
  })
  const carriesFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files')
  let depth = 0
  hero.addEventListener('dragenter', (e) => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    depth++
    hero.classList.add('dragging')
  })
  hero.addEventListener('dragover', (e) => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  })
  hero.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1)
    if (!depth) hero.classList.remove('dragging')
  })
  hero.addEventListener('drop', (e) => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    depth = 0
    hero.classList.remove('dragging')
    void hand(e.dataTransfer?.files)
  })
}
