import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '../../../components/Icon'

const STORAGE_KEY = 'klnda:cookie-consent'

export function CookieBanner() {
  const { t } = useTranslation()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    setVisible(localStorage.getItem(STORAGE_KEY) === null)
  }, [])

  function respond(choice: 'accepted' | 'refused') {
    localStorage.setItem(STORAGE_KEY, choice)
    setVisible(false)
  }

  if (!visible) return null

  return (
    <div
      className="fixed inset-x-4 bottom-4 z-60 mx-auto flex max-w-113 flex-col rounded-xl border border-border-subtle bg-surface-card p-6 shadow-xl sm:inset-x-auto sm:left-6"
      style={{ animation: 'cookie-in .42s cubic-bezier(.16,1,.3,1)' }}
    >
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
          <Icon name="cookie" size={18} />
        </span>
        <span className="font-display text-h4 font-semibold tracking-[-.02em] text-ink-strong">
          {t('cookies.title')}
        </span>
      </div>
      <p className="mt-3.5 text-body-sm text-ink-muted">{t('cookies.body')}</p>
      <div className="mt-5 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => respond('accepted')}
          className="min-h-11.5 flex-1 rounded-md bg-gradient-brand text-body-sm font-semibold text-ink-on-brand shadow-brand-sm"
        >
          {t('cookies.accept')}
        </button>
        <button
          type="button"
          onClick={() => respond('refused')}
          className="min-h-11.5 flex-1 rounded-md border border-border-subtle text-body-sm font-semibold text-ink-strong hover:bg-surface-sunken"
        >
          {t('cookies.refuse')}
        </button>
      </div>
      <a
        href="/cookies"
        className="mt-3 inline-flex w-fit items-center gap-1.5 text-body-sm font-semibold text-ink-strong hover:text-rose-500"
      >
        {t('cookies.link')}
        <Icon name="arrow-up-right" size={14} />
      </a>
    </div>
  )
}
