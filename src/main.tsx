import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './i18n'
import './index.css'
import App from './App.tsx'
import { shouldReloadAfterChunkError } from './lib/appVersion.ts'
import { reportError, startErrorReporting } from './lib/errorReporting.ts'
import { PublicSettingsProvider } from './providers/PublicSettingsProvider.tsx'
import { SessionProvider } from './providers/SessionProvider.tsx'
import { ThemeProvider } from './providers/ThemeProvider.tsx'

startErrorReporting()

// A screen's code fetched on demand after a deployment may no longer exist: the old page asks for
// the old file name. One reload fetches the new code (lib/appVersion.ts); a second failure within
// the window is left to show rather than reloading in a loop. Only a timestamp is stored.
const CHUNK_RELOAD_KEY = 'klnda:chunk-reload-at'
window.addEventListener('vite:preloadError', (event) => {
  let lastReloadAt: number | null = null
  try {
    lastReloadAt = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY)) || null
  } catch {
    // Storage unavailable (private mode): still reload once.
  }
  if (!shouldReloadAfterChunkError(lastReloadAt, Date.now())) return
  event.preventDefault()
  try {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
  } catch {
    // As above.
  }
  window.location.reload()
})

// React's own error hooks: an error a component throws reaches Sentry with its stack. Passing them
// replaces React's default of logging to the console, so they log it too: without that, a crash in
// development (no DSN) would leave a blank page and nothing to read.
createRoot(document.getElementById('root')!, {
  onUncaughtError: (error, info) => {
    console.error(error, info.componentStack)
    reportError(error)
  },
  onCaughtError: (error, info) => {
    console.error(error, info.componentStack)
    reportError(error)
  },
}).render(
  <StrictMode>
    <ThemeProvider>
      <SessionProvider>
        <PublicSettingsProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </PublicSettingsProvider>
      </SessionProvider>
    </ThemeProvider>
  </StrictMode>,
)
