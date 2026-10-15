import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import type { ProVerificationStatus } from '../lib/proApi'

/**
 * Pro-wide banner while the KYC file is unresolved (`Pro - Tech.dc.html`: kycBanner).
 *
 * It repeats the consequence §9.7 spells out — not in search results, no bookings — on every
 * screen rather than only on Profil, because a business setting up its services has no reason to
 * open Profil and would otherwise wonder why nothing is arriving.
 *
 * Hidden on the Profil page itself, where the full verification panel says the same thing in
 * more detail right below it.
 */
export function KycBanner({ status }: { status: ProVerificationStatus }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()

  if (pathname === '/pro/profil') return null

  const rejected = status === 'REJETE'

  return (
    <div
      className={
        rejected
          ? 'mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-status-danger-fg/30 bg-status-danger-bg px-4 py-3'
          : 'mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-100 px-4 py-3'
      }
    >
      <Icon
        name={rejected ? 'alert-circle' : 'file-search'}
        size={17}
        className={rejected ? 'shrink-0 text-status-danger-fg' : 'shrink-0 text-amber-700'}
        aria-hidden="true"
      />
      <p className="min-w-0 flex-1 text-body-sm text-ink-strong">
        {rejected ? t('pro.profile.verification.bannerRejected') : t('pro.profile.verification.banner')}
      </p>
      <Link
        to="/pro/profil"
        className="shrink-0 text-body-sm font-semibold text-ink-brand underline-offset-4 hover:underline"
      >
        {t('pro.profile.verification.bannerCta')}
      </Link>
    </div>
  )
}
