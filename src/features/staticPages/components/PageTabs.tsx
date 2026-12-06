import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { cn } from '@/lib/utils'
import { type StaticPageKey } from '../data'

const TABS: { key: StaticPageKey; href: string; icon: IconName }[] = [
  { key: 'contact', href: '/contact', icon: 'mail' },
  { key: 'faq', href: '/faq', icon: 'help-circle' },
  { key: 'help', href: '/aide-entreprises', icon: 'life-buoy' },
  { key: 'cgu', href: '/cgu', icon: 'file-text' },
  { key: 'privacy', href: '/confidentialite', icon: 'shield' },
  { key: 'cookies', href: '/cookies', icon: 'cookie' },
]

export function PageTabs({ current }: { current: StaticPageKey }) {
  const { t } = useTranslation()
  return (
    <div className="border-b border-border-subtle bg-surface-sunken">
      {/* One swipeable row on a phone (three wrapped rows pushed the page itself off the first
          screen); the current tab is scrolled into view. */}
      <div className="mx-auto flex max-w-(--container-max) gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] sm:flex-wrap sm:px-6 sm:py-3.5">
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            to={tab.href}
            aria-current={tab.key === current ? 'page' : undefined}
            ref={tab.key === current ? (el) => el?.scrollIntoView?.({ block: 'nearest', inline: 'center' }) : undefined}
            className={cn(
              'flex flex-none items-center gap-2 rounded-pill border px-4 py-2 text-body-sm font-semibold whitespace-nowrap transition-colors',
              tab.key === current
                ? 'border-rose-500 bg-rose-500 text-white'
                : 'border-border-subtle bg-surface-card text-ink-strong hover:border-rose-300',
            )}
          >
            <Icon name={tab.icon} size={16} />
            {t(`staticPages.tabs.${tab.key}`)}
          </Link>
        ))}
      </div>
    </div>
  )
}
