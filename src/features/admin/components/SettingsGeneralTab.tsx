import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { Textarea } from '@/components/ui/textarea'
import { formatFcfa } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { SOCIAL_ICONS } from '@/lib/socialIcons'
import { hasHttpsScheme, SOCIAL_NETWORKS, type SocialNetwork } from '@/lib/settingsApi'
import type { AdminSettings, PlatformStatus, TrialUnit } from '../lib/adminSettingsApi'
import { comparePricing, parseAmountInput } from '../lib/pricingPreview'

const TRIAL_UNITS: TrialUnit[] = ['days', 'weeks', 'months']
const PLATFORM_STATUSES: { value: PlatformStatus; icon: IconName }[] = [
  { value: 'normal', icon: 'globe' },
  { value: 'maintenance', icon: 'wrench' },
]
const CONTACT_FIELDS: { key: keyof Pick<AdminSettings, 'contactPhone' | 'contactEmail' | 'contactAddress'>; icon: IconName }[] = [
  { key: 'contactPhone', icon: 'phone' },
  { key: 'contactEmail', icon: 'mail' },
  { key: 'contactAddress', icon: 'map-pin' },
]

interface SettingsGeneralTabProps {
  draft: AdminSettings
  onChange: (patch: Partial<AdminSettings>) => void
  /** The network whose link the server refused at the last save (its domain, or a redirect). */
  refusedSocial?: SocialNetwork | null
}

/**
 * Back-office › Paramètres › Général (klnda-spec.md §13.3): prices, trial, public contact details
 * and the platform status with its maintenance copy.
 */
export function SettingsGeneralTab({ draft, onChange, refusedSocial = null }: SettingsGeneralTabProps) {
  const { t } = useTranslation()
  const comparison = comparePricing(draft.priceMonthlyXaf, draft.priceYearlyXaf)
  const maintenance = draft.platformStatus === 'maintenance'

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.settings.pricing.title')}</h2>
        <p className="mt-1 font-mono text-caption text-ink-muted">{t('admin.settings.pricing.hint')}</p>

        <div className="mt-4 grid gap-3.5 sm:grid-cols-3">
          {([
            { key: 'priceMonthlyXaf' as const, unit: 'FCFA' },
            { key: 'priceYearlyXaf' as const, unit: 'FCFA' },
          ]).map(({ key, unit }) => (
            <div key={key} className="flex flex-col gap-1.5">
              <label htmlFor={`setting-${key}`} className="text-caption font-medium text-ink-muted">
                {t(`admin.settings.pricing.fields.${key}.label`)}
              </label>
              <span className="flex items-center gap-2 rounded-md border border-border bg-surface-card px-3.5 has-[input:focus-visible]:border-rose-500 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-focus-ring">
                <input
                  id={`setting-${key}`}
                  inputMode="numeric"
                  value={String(draft[key])}
                  onChange={(event) => onChange({ [key]: parseAmountInput(event.target.value) } as Partial<AdminSettings>)}
                  aria-describedby={`setting-${key}-hint`}
                  className="h-12 min-w-0 flex-1 border-0 bg-transparent text-body text-ink-strong outline-none"
                />
                <span className="shrink-0 font-mono text-caption text-ink-muted">{unit}</span>
              </span>
              {/* Outside the label on purpose: inside it, the hint would run into the field's
                  accessible name and a screen reader would announce both as one string. */}
              <span id={`setting-${key}-hint`} className="text-caption text-ink-muted">
                {t(`admin.settings.pricing.fields.${key}.hint`)}
              </span>
            </div>
          ))}

          {/* Computed, not typed (migration 0027): it follows the two prices as they are typed. */}
          <div className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-muted">{t('admin.settings.pricing.fields.yearlyDiscountPct.label')}</span>
            <output
              aria-label={t('admin.settings.pricing.fields.yearlyDiscountPct.label')}
              className="flex h-12 items-center justify-between rounded-md border border-dashed border-border bg-surface-sunken px-3.5"
            >
              <span className="text-body font-semibold text-ink-strong">{comparison.savedPct > 0 ? `−${comparison.savedPct}` : '0'}</span>
              <span className="shrink-0 font-mono text-caption text-ink-muted">%</span>
            </output>
            <span className="text-caption text-ink-muted">{t('admin.settings.pricing.fields.yearlyDiscountPct.hint')}</span>
          </div>
        </div>

        {/* The saving behind the badge, in francs, so the admin sees what the percentage means. */}
        <p className="mt-4 flex items-start gap-2.5 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-3 text-body-sm text-ink-muted">
          <Icon name="calculator" size={15} className="mt-0.5 shrink-0 text-ink-subtle" aria-hidden="true" />
          {comparison.savedPct > 0
            ? t('admin.settings.pricing.comparison', { saved: formatFcfa(comparison.savedXaf), realPct: comparison.savedPct })
            : t('admin.settings.pricing.noSaving')}
        </p>
      </section>

      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.settings.trial.title')}</h2>

        <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="setting-trial-length" className="text-caption font-medium text-ink-muted">
              {t('admin.settings.trial.length')}
            </label>
            <span className="flex items-center rounded-md border border-border bg-surface-card px-3.5 has-[input:focus-visible]:border-rose-500 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-focus-ring">
              <input
                id="setting-trial-length"
                inputMode="numeric"
                value={String(draft.trialLength)}
                onChange={(event) => onChange({ trialLength: parseAmountInput(event.target.value) })}
                className="h-12 min-w-0 flex-1 border-0 bg-transparent text-body text-ink-strong outline-none"
              />
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-muted">{t('admin.settings.trial.unit')}</span>
            <div className="flex gap-1.5 rounded-md border border-border p-1" role="group" aria-label={t('admin.settings.trial.unit')}>
              {TRIAL_UNITS.map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => onChange({ trialUnit: unit })}
                  aria-pressed={draft.trialUnit === unit}
                  className={cn(
                    'flex-1 rounded-sm px-3 py-2 text-body-sm font-semibold transition-colors',
                    draft.trialUnit === unit ? 'bg-gradient-brand text-ink-on-brand' : 'text-ink-muted hover:text-ink-strong',
                  )}
                >
                  {t(`admin.settings.trial.units.${unit}`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="mt-3.5 text-body-sm text-ink-muted">
          {t('admin.settings.trial.preview', {
            length: draft.trialLength,
            unit: t(`admin.settings.trial.units.${draft.trialUnit}`).toLowerCase(),
          })}
        </p>
      </section>

      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.settings.contact.title')}</h2>
        <p className="mt-1 font-mono text-caption text-ink-muted">{t('admin.settings.contact.hint')}</p>

        <div className="mt-4 grid gap-3.5 sm:grid-cols-3">
          {CONTACT_FIELDS.map(({ key, icon }) => (
            <label key={key} className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-muted">{t(`admin.settings.contact.fields.${key}`)}</span>
              <IconInput
                icon={icon}
                aria-label={t(`admin.settings.contact.fields.${key}`)}
                value={draft[key]}
                onChange={(event) => onChange({ [key]: event.target.value } as Partial<AdminSettings>)}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.settings.socials.title')}</h2>
        <p className="mt-1 font-mono text-caption text-ink-muted">{t('admin.settings.socials.hint')}</p>

        <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
          {SOCIAL_NETWORKS.map((network) => {
            const value = draft.socials?.[network] ?? ''
            // A courtesy only: the API checks the scheme and the network's domain.
            const invalid = value.trim() !== '' && !hasHttpsScheme(value)
            const refused = refusedSocial === network
            return (
              <label key={network} className="flex flex-col gap-1.5">
                <span className="text-caption font-medium text-ink-muted">{t(`footer.networks.${network}`)}</span>
                <IconInput
                  icon={SOCIAL_ICONS[network]}
                  type="url"
                  inputMode="url"
                  placeholder={t(`admin.settings.socials.placeholders.${network}`)}
                  aria-label={t(`footer.networks.${network}`)}
                  aria-invalid={invalid || refused || undefined}
                  value={value}
                  onChange={(event) => onChange({ socials: { ...draft.socials, [network]: event.target.value } })}
                />
                {invalid && <span className="text-caption text-red-700">{t('admin.settings.socials.invalid')}</span>}
                {!invalid && refused && (
                  <span className="text-caption text-red-700">{t('admin.settings.socials.refused', { network: t(`footer.networks.${network}`) })}</span>
                )}
              </label>
            )
          })}
        </div>
      </section>

      <section
        className={cn(
          'rounded-2xl border bg-surface-card p-5 shadow-sm',
          maintenance ? 'border-amber-500/40' : 'border-border-subtle',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.settings.status.title')}</h2>
          <span
            className={cn(
              'inline-flex items-center gap-2 rounded-pill px-2.5 py-1 text-caption font-semibold',
              maintenance ? 'bg-amber-100 text-amber-700' : 'bg-status-success-bg text-status-success-fg',
            )}
          >
            <span className={cn('size-1.5 rounded-pill', maintenance ? 'bg-amber-700' : 'bg-status-success-fg')} aria-hidden="true" />
            {maintenance ? t('admin.settings.status.badgeMaintenance') : t('admin.settings.status.badgeNormal')}
          </span>
        </div>

        <div className="mt-4 flex gap-1.5 rounded-md border border-border p-1" role="group" aria-label={t('admin.settings.status.title')}>
          {PLATFORM_STATUSES.map(({ value, icon }) => (
            <button
              key={value}
              type="button"
              onClick={() => onChange({ platformStatus: value })}
              aria-pressed={draft.platformStatus === value}
              className={cn(
                'flex flex-1 items-center justify-center gap-2 rounded-sm px-3 py-2 text-body-sm font-semibold transition-colors',
                draft.platformStatus === value ? 'bg-gradient-brand text-ink-on-brand' : 'text-ink-muted hover:text-ink-strong',
              )}
            >
              <Icon name={icon} size={15} aria-hidden="true" />
              {t(`admin.settings.status.modes.${value}`)}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-col gap-1.5">
          <label htmlFor="setting-maintenance-message" className="text-caption font-medium text-ink-muted">
            {t('admin.settings.status.messageLabel')}
          </label>
          <Textarea
            id="setting-maintenance-message"
            rows={3}
            value={draft.maintenanceMessage ?? ''}
            placeholder={t('admin.settings.status.messagePlaceholder')}
            aria-describedby="setting-maintenance-message-hint"
            onChange={(event) => onChange({ maintenanceMessage: event.target.value })}
          />
          <span id="setting-maintenance-message-hint" className="text-caption text-ink-muted">
            {t('admin.settings.status.messageHint')}
          </span>
        </div>

        <label className="mt-3.5 flex flex-col gap-1.5">
          <span className="text-caption font-medium text-ink-muted">{t('admin.settings.status.etaLabel')}</span>
          <IconInput
            icon="clock"
            aria-label={t('admin.settings.status.etaLabel')}
            placeholder={t('admin.settings.status.etaPlaceholder')}
            value={draft.maintenanceEta ?? ''}
            onChange={(event) => onChange({ maintenanceEta: event.target.value })}
          />
        </label>

        <p className="mt-5 font-mono text-overline font-medium uppercase text-ink-muted">{t('admin.settings.status.previewLabel')}</p>
        {/*
          A miniature of the real page rather than a live render of it: the preview has to show
          what a visitor sees without the admin having to switch the platform off first.
        */}
        <div
          role="group"
          aria-label={t('admin.settings.status.previewLabel')}
          className="mt-2.5 flex flex-col items-center gap-2.5 rounded-xl border border-border-subtle bg-surface-sunken px-5 py-7 text-center"
        >
          <span className="inline-flex items-center gap-2 rounded-pill border border-border bg-surface-card px-3 py-1 font-mono text-caption text-ink-muted">
            <span className="size-1.5 rounded-pill bg-rose-500" aria-hidden="true" />
            {t('system.maintenance.badge')}
          </span>
          <span className="font-display text-h4 text-ink-strong">{t('system.maintenance.title')}</span>
          <span className="max-w-[52ch] text-body-sm text-ink-muted">
            {draft.maintenanceMessage?.trim() ? draft.maintenanceMessage : t('system.maintenance.defaultMessage')}
          </span>
          {draft.maintenanceEta?.trim() && (
            <span className="font-mono text-caption text-ink-muted">
              {t('system.maintenance.etaLabel')} {draft.maintenanceEta}
            </span>
          )}
        </div>
      </section>
    </div>
  )
}
