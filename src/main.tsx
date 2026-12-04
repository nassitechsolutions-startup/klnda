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

// React's own error hooks: an error a component throws reaches Sentry with its stack.
createRoot(document.getElementById('root')!, {
  onUncaughtError: (error) => reportError(error),
  onCaughtError: (error) => reportError(error),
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
