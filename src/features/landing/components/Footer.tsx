import { useTranslation } from 'react-i18next'
import { Icon } from '../../../components/Icon'
import { Logo } from '../../../components/Logo'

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
    <footer>
      <div className="mx-auto grid max-w-(--container-max) gap-11 px-6 pb-7 pt-15 sm:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <Logo size={26} />
          <p className="mt-3.5 max-w-[30ch] text-body-sm text-ink-muted">{t('footer.tagline')}</p>
          <div className="mt-4.5 flex gap-2.5">
            {socials.map((social) => (
              <a
                key={social.icon}
                href={social.href}
                target="_blank"
                rel="noreferrer"
                className="grid size-9 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
                aria-label={social.icon}
              >
                <Icon name={social.icon} size={16} />
              </a>
            ))}
          </div>
        </div>

        {columns.map((column) => (
          <div key={column.title}>
            <p className="font-mono text-overline font-medium uppercase tracking-[.12em] text-ink-muted">
              {column.title}
            </p>
            <ul className="mt-4 flex flex-col gap-2.5">
              {column.items.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="text-body-sm text-ink-strong hover:text-rose-500">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mx-auto flex max-w-(--container-max) justify-between border-t border-border-subtle px-6 py-5 font-mono text-caption text-ink-muted">
        <span>© {new Date().getFullYear()} klnda</span>
        <span>Douala · Yaoundé · Cameroun</span>
      </div>
    </footer>
  )
}
