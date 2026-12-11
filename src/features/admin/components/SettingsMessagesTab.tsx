import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatApptWhen } from '@/lib/formatting'
import type { ContactMessage, ContactMessageStatus } from '../lib/adminSettingsApi'

export type MessageFilter = ContactMessageStatus | 'all'

/** §13.3 names three filters: Tous, Non lus, Traités. */
const FILTERS: MessageFilter[] = ['all', 'new', 'done']

const STATUS_CLASSES: Record<ContactMessageStatus, string> = {
  new: 'border-rose-500/30 bg-surface-brand-soft text-rose-500',
  read: 'border-border text-ink-muted',
  done: 'border-status-success-fg/30 bg-status-success-bg text-status-success-fg',
}

const DOT_CLASSES: Record<ContactMessageStatus, string> = {
  new: 'bg-rose-500',
  read: 'bg-border-strong',
  done: 'bg-status-success-fg',
}

interface SettingsMessagesTabProps {
  messages: ContactMessage[]
  filter: MessageFilter
  onFilterChange: (filter: MessageFilter) => void
  /** Null when the list is showing; a message when its detail is open. */
  openMessage: ContactMessage | null
  onOpen: (message: ContactMessage) => void
  onClose: () => void
  onMarkRead: (message: ContactMessage) => void
  onMarkHandled: (message: ContactMessage) => void
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

/** First non-empty line after the greeting, which is what the mockup previews in the row. */
function preview(body: string): string {
  const lines = body.split('\n').filter((line) => line.trim())
  return lines[1] ?? lines[0] ?? ''
}

/**
 * Back-office › Paramètres › Messages Contact (klnda-spec.md §13.3).
 *
 * List and detail share this tab: opening a message replaces the list, as in the mockup, rather
 * than opening a dialog over it, because reading a support message is a task of its own and the
 * body can be long.
 */
export function SettingsMessagesTab({
  messages,
  filter,
  onFilterChange,
  openMessage,
  onOpen,
  onClose,
  onMarkRead,
  onMarkHandled,
}: SettingsMessagesTabProps) {
  const { t, i18n } = useTranslation()

  if (openMessage) {
    return (
      <div className="flex flex-col gap-3">
        <Button variant="outline" className="self-start" onClick={onClose}>
          <Icon name="arrow-left" size={16} aria-hidden="true" />
          {t('admin.settings.messages.back')}
        </Button>

        <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-surface-brand-soft text-body-sm font-semibold text-rose-500">
                {initials(openMessage.name)}
              </span>
              <div className="min-w-0">
                <div className="truncate text-body font-semibold text-ink-strong">{openMessage.name}</div>
                <div className="truncate text-body-sm text-ink-muted">
                  {openMessage.email} · {formatApptWhen(openMessage.receivedAt, i18n.language)}
                </div>
              </div>
            </div>
            <span
              className={cn(
                'shrink-0 rounded-pill border px-2.5 py-1 text-caption font-semibold',
                STATUS_CLASSES[openMessage.status],
              )}
            >
              {t(`admin.settings.messages.statuses.${openMessage.status}`)}
            </span>
          </div>

          <p className="mt-4 whitespace-pre-line text-body text-ink-strong">{openMessage.body}</p>

          <div className="mt-5 flex flex-wrap gap-2.5">
            {/* Opening already marked it read (§13.3), so this only matters for a message the
                admin reopens after handling it. */}
            {openMessage.status !== 'read' && (
              <Button variant="outline" onClick={() => onMarkRead(openMessage)}>
                <Icon name="mail-open" size={16} aria-hidden="true" />
                {t('admin.settings.messages.markRead')}
              </Button>
            )}
            {openMessage.status !== 'done' && (
              <Button onClick={() => onMarkHandled(openMessage)}>
                <Icon name="check" size={16} aria-hidden="true" />
                {t('admin.settings.messages.markHandled')}
              </Button>
            )}
            {/* A mailto rather than an in-app reply: §14.1 promises an answer within 24 working
                hours and nothing in V1 sends mail on an admin's behalf. */}
            <Button variant="outline" asChild>
              <a href={`mailto:${openMessage.email}`}>
                <Icon name="reply" size={16} aria-hidden="true" />
                {t('admin.settings.messages.reply')}
              </a>
            </Button>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('admin.settings.messages.filterLabel')}>
        {FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => onFilterChange(value)}
            aria-pressed={filter === value}
            className={cn(
              'rounded-pill border px-3.5 py-2 text-body-sm font-semibold transition-colors',
              filter === value ? 'border-rose-500 bg-gradient-brand text-ink-on-brand' : 'border-border text-ink-strong hover:border-rose-500',
            )}
          >
            {t(`admin.settings.messages.filters.${value}`)}
          </button>
        ))}
      </div>

      {messages.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-subtle bg-surface-card px-8 py-13 text-center">
          <span className="grid size-13.5 place-items-center rounded-pill bg-surface-brand-soft text-rose-500">
            <Icon name="inbox" size={22} aria-hidden="true" />
          </span>
          <div className="font-display text-h3 font-semibold tracking-[-.02em] text-ink-strong">
            {t('admin.settings.messages.empty.title')}
          </div>
          <p className="max-w-[42ch] text-body-sm text-ink-muted">{t('admin.settings.messages.empty.body')}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {messages.map((message) => (
            <li key={message.id}>
              <button
                type="button"
                onClick={() => onOpen(message)}
                className={cn(
                  'flex w-full flex-wrap items-center gap-3.5 rounded-xl border border-border-subtle p-3.5 text-left transition-colors hover:border-rose-500',
                  message.status === 'new' ? 'bg-surface-brand-soft/40' : 'bg-surface-card',
                )}
              >
                <span className={cn('size-2 shrink-0 rounded-pill', DOT_CLASSES[message.status])} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-2">
                    <span className={cn('truncate text-body text-ink-strong', message.status === 'new' ? 'font-bold' : 'font-semibold')}>
                      {message.name}
                    </span>
                    <span className="truncate text-body-sm text-ink-muted">{message.email}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-body-sm text-ink-muted">{preview(message.body)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className={cn('rounded-pill border px-2.5 py-1 text-caption font-semibold', STATUS_CLASSES[message.status])}>
                    {t(`admin.settings.messages.statuses.${message.status}`)}
                  </span>
                  <span className="text-caption text-ink-muted">{formatApptWhen(message.receivedAt, i18n.language)}</span>
                  <Icon name="chevron-right" size={16} className="text-ink-subtle" aria-hidden="true" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
