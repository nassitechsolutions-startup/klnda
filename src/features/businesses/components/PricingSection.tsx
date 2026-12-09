import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AuroraBackground } from '@/components/AuroraBackground'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { formatFcfa } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { useReveal } from '@/hooks/useReveal'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { easeInOut } from '@/lib/scrollProgress'
import { usePublicSettings } from '@/hooks/usePublicSettings'
import { formatTrialDuration } from '@/lib/trial'
import { monthsOffered } from '@/lib/monthsFree'

function PlanCard({
  title,
  price,
  priceUnit,
  note,
  noteClassName,
  features,
  selected,
  onSelect,
  badge,
}: {
  title: string
  price: string
  priceUnit: string
  note: string
  noteClassName?: string
  features: string[]
  selected: boolean
  onSelect: () => void
  badge?: string
}) {
  return (
    <div
      onClick={onSelect}
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        'relative cursor-pointer rounded-3xl border p-7.5 shadow-sm transition-shadow duration-300 hover:shadow-[0_28px_56px_-16px_rgba(255,61,119,0.4)]',
        selected
          ? 'border-rose-500 bg-surface-brand-soft shadow-[0_20px_44px_-16px_rgba(255,61,119,0.32)]'
          : 'border-border-subtle bg-surface-card',
      )}
    >
      {badge && (
        <span className="animate-gradient absolute top-[-13px] right-6 rounded-pill bg-gradient-brand px-3.5 py-1 text-caption font-semibold text-ink-on-brand shadow-brand-sm">
          {badge}
        </span>
      )}
      <div className="flex items-center justify-between">
        <span className="font-display text-h4 font-semibold tracking-tight text-ink-strong">{title}</span>
        <span
          className={cn(
            'grid size-5.5 place-items-center rounded-full border-[1.5px]',
            selected ? 'border-rose-500 bg-rose-500 text-white' : 'border-border text-transparent',
          )}
        >
          <Icon name={selected ? 'check' : 'minus'} size={13} />
        </span>
      </div>
      <div className="mt-4.5 flex items-baseline gap-2">
        <span className="font-display text-h1 font-semibold tracking-tight whitespace-nowrap text-ink-strong sm:text-display-lg">{price}</span>
        <span className="text-body whitespace-nowrap text-ink-muted">{priceUnit}</span>
      </div>
      <div className={cn('mt-1 font-mono text-caption', noteClassName ?? 'text-ink-muted')}>{note}</div>
      <div className="my-5.5 h-px bg-border-subtle" />
      <div className="flex flex-col gap-2.5">
        {features.map((feature) => (
          <div key={feature} className="flex items-center gap-2.5 text-body-sm text-ink-strong">
            <span className="grid shrink-0 place-items-center text-rose-500">
              <Icon name="check" size={16} />
            </span>
            {feature}
          </div>
        ))}
      </div>
    </div>
  )
}

export function PricingSection({
  featuresMonthly,
  featuresYearly,
}: {
  featuresMonthly: string[]
  featuresYearly: string[]
}) {
  const { t } = useTranslation()
  const { settings } = usePublicSettings()
  const [plan, setPlan] = useState<'monthly' | 'yearly'>('yearly')
  const reveal = useReveal<HTMLDivElement>()
  // The two plans come in from either side, turned away, and swing face on as they reach the
  // middle of the screen. Plain fade-in (useReveal) when motion is reduced.
  const immersive = useImmersiveMotion()
  const { ref: plansRef, progress } = useScrollProgress<HTMLDivElement>({ pinned: false, enabled: immersive })
  const apart = 1 - easeInOut(progress)
  const swing = (side: -1 | 1) =>
    immersive
      ? { transform: `translate3d(${side * apart * 120}px, ${apart * 40}px, 0) rotateY(${side * apart * -28}deg)`, opacity: 0.2 + (1 - apart) * 0.8 }
      : undefined

  // §10.4: prices, the discount badge and the trial length all come from the one platform_settings
  // row an admin edits, and saving there applies to the public side immediately. Nothing here may
  // carry its own copy — a stale price on the page a professional decides from is worse than no
  // price, so an unread setting shows a dash and says why rather than a plausible wrong number.
  const pricing = settings?.pricing
  const saved = pricing ? pricing.monthlyXaf * 12 - pricing.yearlyXaf : null
  const offered = pricing ? monthsOffered(pricing.monthlyXaf, pricing.yearlyXaf) : null
  const yearlyFeatures = offered
    ? [featuresYearly[0], t(offered.exact ? 'businesses.monthsFree' : 'businesses.monthsFreeAtLeast', { count: offered.months }), ...featuresYearly.slice(1)]
    : featuresYearly
  const unavailable = t('businesses.priceUnavailable')
  const trialDuration = settings ? formatTrialDuration(t, settings.trial.length, settings.trial.unit) : null

  return (
    <section id="tarifs" className="relative overflow-hidden">
      <AuroraBackground />
      <div className="relative mx-auto max-w-(--container-max) px-6 py-14 sm:py-20">
        <div className="text-center">
          <p className="font-mono text-overline font-medium text-rose-500 uppercase">{t('businesses.priceOverline')}</p>
          <h2 className="mt-3 font-display text-h1 font-semibold tracking-tight text-ink-strong">
            {t('businesses.priceTitle')}
          </h2>
          <p className="mx-auto mt-2.5 max-w-[52ch] text-body-lg text-ink-muted">{t('businesses.priceSub')}</p>
        </div>

        <div
          ref={immersive ? plansRef : reveal.ref}
          className={`${immersive ? "" : reveal.className} mx-auto mt-9 grid max-w-220 gap-5 [perspective:1400px] sm:grid-cols-2`}
        >
          <div className="flex [&>*]:flex-1" style={swing(-1)}>
          <PlanCard
            title={t('businesses.monthly')}
            price={pricing ? formatFcfa(pricing.monthlyXaf) : '—'}
            priceUnit={t('businesses.perMonth')}
            note={t('businesses.noCommit')}
            features={featuresMonthly}
            selected={plan === 'monthly'}
            onSelect={() => setPlan('monthly')}
          />
          </div>
          <div className="flex [&>*]:flex-1" style={swing(1)}>
          <PlanCard
            title={t('businesses.yearly')}
            price={pricing ? formatFcfa(pricing.yearlyXaf) : '—'}
            priceUnit={t('businesses.perYear')}
            note={saved === null ? unavailable : t('businesses.savingLine', { amount: formatFcfa(saved) })}
            noteClassName="text-rose-500"
            features={yearlyFeatures}
            selected={plan === 'yearly'}
            onSelect={() => setPlan('yearly')}
            badge={pricing && pricing.yearlyDiscountPct > 0 ? `−${pricing.yearlyDiscountPct}%` : undefined}
          />
          </div>
        </div>

        <div className="mx-auto mt-5 flex max-w-220 flex-col items-center gap-4 rounded-2xl border border-border-subtle bg-surface-card p-5.5 shadow-[0_18px_40px_-20px_rgba(255,61,119,0.35)] sm:flex-row">
          <span className="grid size-10.5 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
            <Icon name="sparkles" size={20} />
          </span>
          <div className="flex-1 text-center sm:text-left">
            <div className="font-semibold text-ink-strong">
              {trialDuration === null ? unavailable : t('businesses.trialTitle', { duration: trialDuration })}
            </div>
            <div className="text-body-sm text-ink-muted">{t('businesses.trialBody')}</div>
          </div>
          <Button asChild className="shrink-0">
            <a href="/inscription?type=pro">{t('landing.pro.cta')}</a>
          </Button>
        </div>
        <p className="mt-3.5 text-center font-mono text-caption text-ink-muted">{t('businesses.payNote')}</p>
      </div>
    </section>
  )
}
