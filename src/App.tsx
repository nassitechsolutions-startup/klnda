import { Sparkles } from 'lucide-react'

function App() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-page-wash">
      <div className="flex flex-col items-center gap-6 text-center">
        <h1 className="text-display-lg font-display font-semibold text-ink-strong">
          klnda
        </h1>
        <p className="max-w-md text-body-lg text-ink">
          Design tokens wired up — Phase 1 replaces this placeholder with the landing page.
        </p>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-pill bg-action-primary px-6 py-3 text-body font-semibold text-ink-on-brand shadow-brand transition-colors hover:bg-action-primary-hover active:bg-action-primary-active"
        >
          <Sparkles size={18} strokeWidth={1.75} />
          Design system ready
        </button>
      </div>
    </main>
  )
}

export default App
