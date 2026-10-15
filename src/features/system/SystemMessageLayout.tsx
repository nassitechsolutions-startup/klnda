import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { Logo } from '@/components/Logo'

interface SystemMessageLayoutProps {
  /** Pill above the headline, e.g. "Maintenance en cours" or "Erreur 404". */
  badge: string
  title: string
  body: string
  /** Rendered instead of the icon tile — the 404 screen shows the code itself. */
  display?: ReactNode
  icon?: IconName
  /** Meta strip under the body: the maintenance ETA and the contact address. */
  meta?: ReactNode
  /** Primary and secondary links. Omitted on the maintenance screen, which is blocking. */
  actions?: ReactNode
  /** Monospace technical reference line at the very bottom. */
  reference?: string
}

/**
 * Shared shell for the two full-page system screens of `Système - Tech.dc.html`: a centred
 * message over a masked grid and a drifting rose bloom, with no header, footer or navigation.
 * Both screens are terminal states, so the layout deliberately offers no way back into the app
 * other than the links a caller passes in.
 */
export function SystemMessageLayout({ badge, title, body, display, icon, meta, actions, reference }: SystemMessageLayoutProps) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-surface-page">
      <div className="system-grid" aria-hidden="true" />
      <div className="system-bloom" aria-hidden="true" />

      <div className="relative flex w-full max-w-[760px] flex-col items-center px-6 pt-10 pb-20 text-center sm:px-10 sm:pt-15 sm:pb-22">
        <Logo />

        <p className="mt-7 inline-flex items-center gap-2.5 rounded-pill border border-border bg-surface-card px-4 py-1.5 font-mono text-overline font-medium uppercase text-ink-muted shadow-xs">
          <span className="size-2 shrink-0 animate-pulse-dot rounded-pill bg-rose-500" aria-hidden="true" />
          {badge}
        </p>

        {display}

        {icon && (
          <span className="mt-6 grid size-19 place-items-center rounded-[22px] bg-surface-brand-soft text-ink-brand shadow-sm">
            <Icon name={icon} size={26} strokeWidth={1.6} aria-hidden="true" />
          </span>
        )}

        <h1 className="mt-5.5 max-w-[22ch] font-display text-h1 leading-[1.08] text-ink-strong">{title}</h1>
        <p className="mt-4 max-w-[52ch] text-body-lg text-pretty text-ink-muted">{body}</p>

        {actions && <div className="mt-8 flex flex-wrap justify-center gap-2.5">{actions}</div>}
        {meta}
        {reference && <p className="mt-6.5 font-mono text-caption font-medium text-ink-muted">{reference}</p>}
      </div>
    </div>
  )
}
