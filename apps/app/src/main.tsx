import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppError } from './components/AppError'
import './index.css'
import './selects.css'
import { startCounting } from './lib/track'
import { installRadioGroups } from './lib/radioGroups'

// Page views, engaged visits and the counted actions (lib/track.ts): nothing off inlaytrace.com.
startCounting()

// Offline and installable: the service worker (built from sw.template.js) caches the app.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {})
}

// Arrow keys and one Tab stop for every radio group (lib/radioGroups.ts).
installRadioGroups()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppError>
      <App />
    </AppError>
  </StrictMode>,
)
