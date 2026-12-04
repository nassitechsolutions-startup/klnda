import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './i18n'
import './index.css'
import App from './App.tsx'
import { reportError, startErrorReporting } from './lib/errorReporting.ts'
import { PublicSettingsProvider } from './providers/PublicSettingsProvider.tsx'
import { SessionProvider } from './providers/SessionProvider.tsx'
import { ThemeProvider } from './providers/ThemeProvider.tsx'

startErrorReporting()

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
