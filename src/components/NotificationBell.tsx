import { useCallback, useEffect, useRef, useState } from 'react'
import { Popover } from 'radix-ui'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { getNotifications, markNotificationsRead, notificationLink, type InAppNotification } from '@/lib/notificationsApi'
import { localised } from '@/lib/notificationText'
import { relativeTime } from '@/lib/relativeTime'
import { cn } from '@/lib/utils'

/** How often the bell looks again while the page is visible. Not more: each look may wake the database. */
const REFRESH_MS = 120_000

/**
 * The bell of a signed-in space (client, espace pro, back-office): the events that also went out by
 * WhatsApp or e-mail — a confirmation, a cancellation, a proposed time, a file to review — with the
 * unread ones counted. Looked at on arrival, when the page comes back into view, and every two
 * minutes while it is shown; never while it is hidden.
 */
export function NotificationBell({ className }: { className?: string }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [items, setItems] = useState<InAppNotification[]>([])
  const [unread, setUnread] = useState(0)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  // Bumped by every local change (an item opened, all marked read): an answer that left before it
  // would bring back what was just marked, so it is dropped.
  const changes = useRef(0)

  const refresh = useCallback(async () => {
    const startedAt = changes.current
    try {
      const result = await getNotifications()
      if (startedAt !== changes.current) return
      setItems(result.items)
      setUnread(result.unread)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, REFRESH_MS)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [refresh])

  async function openItem(item: InAppNotification) {
    setOpen(false)
    if (!item.readAt) {
      changes.current += 1
      setItems((current) => current.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n)))
      setUnread((count) => Math.max(0, count - 1))
      void markNotificationsRead([item.id]).catch(() => undefined)
    }
    navigate(notificationLink(item.kind))
  }

  // The ones shown, not "everything": one that arrived since the list was loaded stays new.
  async function markAll() {
    const shown = items.filter((n) => !n.readAt).map((n) => n.id)
    if (shown.length === 0) return
    changes.current += 1
    setItems((current) => current.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })))
    setUnread((count) => Math.max(0, count - shown.length))
    await markNotificationsRead(shown).catch(() => undefined)
  }

  const label = unread > 0 ? `${t('notifications.open')} (${t('notifications.unreadCount', { count: unread })})` : t('notifications.open')

  return (
    <Popover.Root open={open} onOpenChange={(next) => {
      setOpen(next)
      if (next) void refresh()
    }}>
      <Popover.Trigger
        aria-label={label}
        className={cn('relative grid size-10 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-strong transition-colors hover:border-rose-500 hover:text-rose-500', className)}
      >
        <Icon name="bell" size={18} />
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-pill bg-rose-500 px-1 font-mono text-[11px] leading-5 font-semibold text-white" aria-hidden="true">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 flex max-h-[min(32rem,75vh)] w-[min(22rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-xl outline-none"
        >
          <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
            <span className="font-display text-body font-semibold text-ink-strong">{t('notifications.title')}</span>
            {unread > 0 && (
              <button type="button" onClick={() => void markAll()} className="min-h-10 text-body-sm font-semibold text-rose-500 hover:underline">
                {t('notifications.markAllRead')}
              </button>
            )}
          </div>
          <div className="overflow-y-auto">
            {failed && items.length === 0 ? (
              <p className="px-4 py-8 text-center text-body-sm text-status-danger-fg">{t('notifications.loadError')}</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-8 text-center text-body-sm text-ink-muted">{t('notifications.empty')}</p>
            ) : (
              <ul>
                {items.map((item) => {
                  const known = i18n.exists(`notifications.kinds.${item.kind}.title`)
                  const key = known ? item.kind : 'unknown'
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => void openItem(item)}
                        className={cn(
                          'flex w-full gap-3 border-b border-border-subtle px-4 py-3 text-left last:border-b-0 hover:bg-surface-sunken',
                          !item.readAt && 'bg-surface-brand-soft/40',
                        )}
                      >
                        <span className={cn('mt-1.5 size-2 shrink-0 rounded-pill', item.readAt ? 'bg-transparent' : 'bg-rose-500')} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-body-sm font-semibold text-ink-strong">{t(`notifications.kinds.${key}.title`, localised(item.payload, i18n.language))}</span>
                          {t(`notifications.kinds.${key}.body`, localised(item.payload, i18n.language)) && (
                            <span className="mt-0.5 block text-caption text-ink-muted">{t(`notifications.kinds.${key}.body`, localised(item.payload, i18n.language))}</span>
                          )}
                          <span className="mt-1 block font-mono text-caption text-ink-subtle">{relativeTime(item.createdAt, i18n.language)}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
