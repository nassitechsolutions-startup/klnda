import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

/**
 * FR / EN toggle. Each half is at least 40 px tall and wide, so it can be hit with a thumb, and
 * says which language it switches to for screen readers.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const { i18n } = useTranslation()
  const current = i18n.language === 'en' ? 'en' : 'fr'
  return (
    <div role="group" aria-label="Langue / Language" className={cn('flex overflow-hidden rounded-md border border-border-subtle font-mono text-caption font-medium', className)}>
      {(['fr', 'en'] as const).map((lang) => (
        <button
          key={lang}
          type="button"
          lang={lang}
          aria-pressed={current === lang}
          onClick={() => void i18n.changeLanguage(lang)}
          className={cn('grid h-10 min-w-10 place-items-center px-2.5', current === lang ? 'bg-rose-500 text-white' : 'bg-transparent text-ink-muted')}
        >
          {lang.toUpperCase()}
        </button>
      ))}
    </div>
  )
}
