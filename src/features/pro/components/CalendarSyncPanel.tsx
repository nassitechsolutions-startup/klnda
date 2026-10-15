import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import type { ProCalendar } from '../lib/proApi'

interface CalendarSyncPanelProps {
  calendar: ProCalendar
  onConnect: () => Promise<void>
  onDisconnect: () => Promise<void>
}

/**
 * Espace pro › Profil › Synchronisation Google Calendar (klnda-spec.md §8.5).
 *
 * The `error` state is drawn as a warning strip above the panel, never as a blocker. §8.5 calls
 * it non-negotiable that a sync outage must not stop bookings, so the panel says so in as many
 * words and keeps every other control working.
 */
export function CalendarSyncPanel({ calendar, onConnect, onDisconnect }: CalendarSyncPanelProps) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }

  const connected = calendar.state === 'on'
  const broken = calendar.state === 'error'

  return (
    <section className="mt-3 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('pro.profile.calendar.title')}</h2>
        {connected && (
          <span className="inline-flex items-center gap-2 rounded-pill bg-status-success-bg px-2.5 py-1 text-caption font-semibold text-status-success-fg">
            <span className="size-1.5 rounded-pill bg-status-success-fg" aria-hidden="true" />
            {t('pro.profile.calendar.states.on.title')}
          </span>
        )}
      </div>

      {broken && (
        <div className="mt-3.5 flex items-start gap-2.5 rounded-md border border-amber-500/30 bg-amber-100 px-3.5 py-3">
          <Icon name="alert-triangle" size={15} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          <p className="min-w-0 text-body-sm font-semibold text-ink-strong">{t('pro.profile.calendar.states.error.title')}</p>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3.5 sm:flex-row sm:items-start">
        <span className="grid size-11 shrink-0 place-items-center rounded-md bg-surface-sunken text-ink-subtle">
          <Icon name={connected ? 'calendar-check' : broken ? 'alert-triangle' : 'calendar-days'} size={19} aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1">
          {/*
            The state's headline is already carried by the badge when connected and by the
            warning strip when broken. Repeating it here would make a screen reader read the same
            sentence twice, so only the unconnected state needs it in the body.
          */}
          {calendar.state === 'off' && (
            <div className="text-body font-semibold text-ink-strong">{t('pro.profile.calendar.states.off.title')}</div>
          )}
          <p className="mt-1.5 max-w-[64ch] text-body-sm text-ink-muted">
            {t(`pro.profile.calendar.states.${calendar.state}.body`)}
          </p>

          {calendar.accountEmail && (
            <div className="mt-3.5 flex items-start gap-2.5 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-3">
              <Icon name="mail" size={15} className="mt-0.5 shrink-0 text-ink-subtle" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-caption text-ink-muted">{t('pro.profile.calendar.account')}</span>
                <span className="mt-0.5 block truncate text-body-sm text-ink-strong">{calendar.accountEmail}</span>
                {/* One business, one calendar (§18.11): naming it makes clear klnda reads that
                    one and not every calendar on the account. */}
                {calendar.calendarName && (
                  <span className="mt-0.5 block truncate text-caption text-ink-muted">{calendar.calendarName}</span>
                )}
              </span>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2.5">
            {!connected && (
              <Button onClick={() => run(onConnect)} disabled={busy}>
                <Icon name="calendar-plus" size={16} aria-hidden="true" />
                {broken ? t('pro.profile.calendar.reconnect') : t('pro.profile.calendar.connect')}
              </Button>
            )}
            {calendar.state !== 'off' && (
              <Button variant="outline" onClick={() => run(onDisconnect)} disabled={busy}>
                <Icon name="unlink" size={16} aria-hidden="true" />
                {t('pro.profile.calendar.disconnect')}
              </Button>
            )}
          </div>

          {/* §8.5 on disconnecting: klnda does not clean up what it already pushed, and the
              appointments themselves are untouched. Saying so prevents a support ticket. */}
          {calendar.state !== 'off' && (
            <p className="mt-3 text-caption text-ink-muted">{t('pro.profile.calendar.disconnectNotice')}</p>
          )}
        </div>
      </div>
    </section>
  )
}
