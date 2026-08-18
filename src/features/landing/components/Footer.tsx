import { useTranslation } from 'react-i18next'
import { Icon } from '../../../components/Icon'

interface FooterColumn {
  title: string
  items: { label: string; href: string }[]
}

const socials = [
  { icon: 'instagram', href: 'https://instagram.com/klnda' },
  { icon: 'facebook', href: 'https://facebook.com/klnda' },
  { icon: 'linkedin', href: 'https://linkedin.com/company/klnda' },
] as const

export function Footer() {
  const { t } = useTranslation()
  const columns = t('footer.columns', { returnObjects: true }) as FooterColumn[]

  return (
    <footer className="border-t border-border-subtle bg-surface-page">
      <div className="mx-auto max-w-[var(--container-max)] px-6 py-16">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div>
            <p className="font-display text-h3 font-semibold tracking-[-.03em] text-ink-strong">klnda</p>
            <p className="mt-3 max-w-[32ch] text-body-sm text-ink-muted">{t('footer.tagline')}</p>
            <div className="mt-5 flex gap-3">
              {socials.map((social) => (
                <a
                  key={social.icon}
                  href={social.href}
                  target="_blank"
                  rel="noreferrer"
                  className="grid size-9 place-items-center rounded-pill border border-border text-ink-muted transition-colors hover:border-border-brand hover:text-ink-brand"
                  aria-label={social.icon}
                >
                  <Icon name={social.icon} size={16} />
                </a>
              ))}
            </div>
          </div>

          {columns.map((column) => (
            <div key={column.title}>
              <p className="text-body-sm font-semibold text-ink-strong">{column.title}</p>
              <ul className="mt-4 flex flex-col gap-3">
                {column.items.map((item) => (
                  <li key={item.href}>
                    <a href={item.href} className="text-body-sm text-ink-muted hover:text-ink-brand">
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="mt-12 border-t border-border-subtle pt-6 text-caption text-ink-subtle">
          © {new Date().getFullYear()} klnda
        </p>
      </div>
    </footer>
  )
}
