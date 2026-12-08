import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Logo } from '@/components/Logo'
import { SOCIAL_NETWORKS } from '@/lib/settingsApi'
import { SOCIAL_ICONS } from '@/lib/socialIcons'
import { PublicSettingsContext } from '@/providers/PublicSettingsContext'

interface FooterColumn {
  title: string
  items: { label: string; href: string }[]
}


export function Footer() {
  const { t } = useTranslation()
  const columns = t('footer.columns', { returnObjects: true }) as FooterColumn[]
  // Read without the hook's guard: the footer also renders on pages tested without the provider,
  // and no links is the right footer then. Only the networks set in the back-office are shown.
  const links = useContext(PublicSettingsContext)?.settings?.socials
  const socials = SOCIAL_NETWORKS.flatMap((network) => {
    const href = links?.[network]
    // The API only stores https:// links on the network's own domain; checked again here so a
    // compromised or older API can never put another scheme into an href.
    return href && href.startsWith('https://') ? [{ network, href }] : []
  })

  return (
    <footer>
      <div className="mx-auto grid max-w-(--container-max) gap-11 px-6 pb-7 pt-15 sm:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <Logo size={26} />
          <p className="mt-3.5 max-w-[30ch] text-body-sm text-ink-muted">{t('footer.tagline')}</p>
          {socials.length > 0 && (
            <div className="mt-4.5 flex flex-wrap gap-2.5">
              {socials.map((social) => (
                <a
                  key={social.network}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="grid size-9 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
                  aria-label={t('footer.socialLabel', { network: t(`footer.networks.${social.network}`) })}
                >
                  <Icon name={SOCIAL_ICONS[social.network]} size={16} />
                </a>
              ))}
            </div>
          )}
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
