import { Icon, type IconName } from '@/components/Icon'
import { cn } from '@/lib/utils'

export interface ProToastContent {
  icon: IconName
  title: string
  body: string
}

/**
 * The bottom-centre confirmation toast of the pro area. Extracted here when the profile screen
 * became the sixth page to need it; the five older pro pages still carry their own copy of this
 * markup and can adopt it in a follow-up, which is a pure refactor and does not belong in a
 * feature change.
 *
 * `role="status"` with a polite live region: these are confirmations, so a screen reader should
 * hear them without having focus yanked away from whatever the user is doing next.
 */
export function ProToast({ toast }: { toast: ProToastContent | null }) {
  if (!toast) return null

  const isError = toast.icon === 'alert-circle'

  return (
    <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-5" role="status" aria-live="polite">
      <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-card px-4.5 py-3.5 shadow-xl">
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-pill',
            isError ? 'bg-status-danger-bg text-status-danger-fg' : 'bg-surface-brand-soft text-rose-500',
          )}
        >
          <Icon name={toast.icon} size={16} aria-hidden="true" />
        </span>
        <div>
          <div className="text-body-sm font-semibold text-ink-strong">{toast.title}</div>
          <div className="text-caption text-ink-muted">{toast.body}</div>
        </div>
      </div>
    </div>
  )
}
