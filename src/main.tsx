import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './i18n'
import './index.css'
import App from './App.tsx'
import { PublicSettingsProvider } from './providers/PublicSettingsProvider.tsx'
import { SessionProvider } from './providers/SessionProvider.tsx'
import { ThemeProvider } from './providers/ThemeProvider.tsx'

createRoot(document.getElementById('root')!).render(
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
