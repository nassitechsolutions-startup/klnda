import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'
import { Icon } from '@/components/Icon'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { type BusinessProfile } from '../lib/bookingApi'
import { timezoneCity } from '../lib/timezoneCity'

/** How far the top of the page must have scrolled away before the compact bar takes over. */
const COMPACT_BAR_AT = 0.85

const rise = (delay: number) => ({ '--rise-delay': `${delay}ms` }) as CSSProperties

/**
 * The top of a business's public page: its own banner and logo, as uploaded in its profile (this is
 * the page its link and its QR open, so it should look like the business, not like klnda; without
 * a banner, the brand background stands in).
 *
 * On arrival the logo pops in and the details rise one after another. As the visitor scrolls to the
 * booking, the banner sinks and darkens behind the page (parallax) and the details drift away; once
 * they are gone, a slim bar with the business's name stays at the top, so the person always knows
 * whose page they are booking on. The bar repeats the heading, so it is hidden from assistive
 * technology. With reduced motion the parallax and entrances are off; the bar still appears.
 */
export function ProfileHeader({ business, theme, onToggleTheme }: { business: BusinessProfile; theme: string; onToggleTheme: () => void }) {
  const { t } = useTranslation()
  const immersive = useImmersiveMotion()
  // Always tracked, motion or not: the compact bar depends on it.
  const { ref, progress } = useScrollProgress<HTMLDivElement>({ pinned: false, leave: true })
  const away = immersive ? progress : 0
  const compact = progress >= COMPACT_BAR_AT
  const city = timezoneCity(business.timezone)

  return (
    <>
      <div ref={ref}>
        {business.bannerUrl && (
          <div className="relative bg-surface-sunken">
            <div className="relative mx-auto aspect-[16/5] max-h-80 w-full max-w-240 overflow-hidden lg:rounded-b-2xl">
              <img
                src={business.bannerUrl}
                alt=""
                className="block size-full object-cover will-change-transform"
                style={away ? { transform: `translate3d(0, ${away * 35}%, 0) scale(${1.04 + away * 0.16})` } : undefined}
              />
              <div className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: away * 0.55 }} aria-hidden="true" />
            </div>
          </div>
        )}
        <div className="relative overflow-hidden border-b border-border-subtle">
          {!business.bannerUrl && <FluidHeroBackground />}
          <div
            className="relative mx-auto flex max-w-240 items-center gap-3.5 px-4 py-6 sm:gap-5 sm:px-6 sm:py-10"
            style={away ? { transform: `translate3d(0, ${away * 40}px, 0)`, opacity: 1 - Math.max(0, (away - 0.4) / 0.6) * 0.8 } : undefined}
          >
            <Avatar
              name={business.name}
              src={business.logoUrl ?? undefined}
              size={64}
              className={`shrink-0 rounded-full ring-4 ring-surface-page ${immersive ? 'profile-pop' : ''}`}
            />
            <div className="min-w-0">
              <h1 className={`font-display text-h2 break-words text-ink-strong sm:text-h1 ${immersive ? 'rise-in' : ''}`} style={rise(120)}>
                {business.name}
              </h1>
              <div className={`mt-1 flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-ink-muted ${immersive ? 'rise-in' : ''}`} style={rise(220)}>
                <span className="flex items-center gap-1.5">
                  <Icon name="map-pin" size={15} />
                  {business.address}, {business.area}
                </span>
                <span className="flex items-center gap-1.5">
                  <Icon name="clock" size={15} />
                  {t('booking.localTime', { city })}
                </span>
              </div>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-3 self-start sm:self-center">
              <Badge tone="success" dot className={`hidden sm:inline-flex ${immersive ? 'rise-in' : ''}`} style={rise(320)}>
                {t('booking.badge')}
              </Badge>
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Theme"
                className="grid size-10 shrink-0 place-items-center rounded-md border border-border-subtle bg-surface-card/80 text-ink-muted backdrop-blur-sm transition-colors hover:border-rose-500 hover:text-rose-500"
              >
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div
        data-testid="compact-bar"
        data-shown={compact}
        aria-hidden="true"
        className={`fixed inset-x-0 top-0 z-30 border-b border-border-subtle bg-surface-card/90 backdrop-blur-md transition-transform duration-300 ease-out motion-reduce:transition-none ${
          compact ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <div className="mx-auto flex max-w-240 items-center gap-3 px-4 py-2.5 sm:px-6">
          <Avatar name={business.name} src={business.logoUrl ?? undefined} size={32} className="shrink-0 rounded-full" />
          <span className="min-w-0 truncate font-display font-semibold text-ink-strong">{business.name}</span>
          <span className="ml-auto hidden shrink-0 items-center gap-1.5 text-caption text-ink-muted sm:flex">
            <Icon name="map-pin" size={13} />
            {business.area}
          </span>
        </div>
      </div>
    </>
  )
}
