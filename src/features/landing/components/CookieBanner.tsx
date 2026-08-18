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
    <div className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-[560px] flex-col gap-3 rounded-xl border border-border bg-surface-card p-5 shadow-xl sm:flex-row sm:items-center">
      <span className="grid size-9 shrink-0 place-items-center rounded-pill bg-surface-brand-soft text-ink-brand">
        <Icon name="cookie" size={18} />
      </span>
      <div className="flex-1">
        <p className="text-body-sm font-semibold text-ink-strong">{t('cookies.title')}</p>
        <p className="mt-1 text-caption text-ink-muted">{t('cookies.body')}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={() => respond('refused')}
          className="rounded-pill border border-border px-4 py-2 text-body-sm font-semibold text-ink hover:border-border-brand"
        >
          {t('cookies.refuse')}
        </button>
        <button
          type="button"
          onClick={() => respond('accepted')}
          className="rounded-pill bg-action-primary px-4 py-2 text-body-sm font-semibold text-ink-on-brand hover:bg-action-primary-hover"
        >
          {t('cookies.accept')}
        </button>
      </div>
    </div>
  )
}
