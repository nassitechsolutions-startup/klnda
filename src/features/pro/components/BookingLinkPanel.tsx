import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import type { ProBookingLink } from '../lib/proApi'
import { recordGuide } from '@/features/guides/lib/guidesApi'

/** How long the Copier button stays on "Copié" before reverting, as in the mockup. */
const COPIED_FEEDBACK_MS = 2200

interface BookingLinkPanelProps {
  link: ProBookingLink
  onCopied: () => void
  onDownloaded: () => void
}

/**
 * Espace pro › Profil › Lien de réservation (klnda-spec.md §9.2). The business's one public link,
 * with the three ways the mockup offers to pass it on: copy it, send it on WhatsApp, or print the
 * QR.
 */
export function BookingLinkPanel({ link, onCopied, onDownloaded }: BookingLinkPanelProps) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | undefined>(undefined)

  // Without this, unmounting mid-feedback leaves a timer that sets state on a dead component.
  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(link.url)
    } catch {
      // Clipboard access can be denied or unavailable over plain HTTP. The link is on screen and
      // selectable, so there is nothing useful to say; what matters is not claiming success.
      return
    }
    setCopied(true)
    recordGuide('pro-link-shared')
    onCopied()
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS)
  }

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(link.whatsappText)}`

  return (
    <section className="mt-3 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
      <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('pro.profile.bookingLink.title')}</h2>

      <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="max-w-[56ch] text-body-sm text-ink-muted">{t('pro.profile.bookingLink.hint')}</p>

          <div className="mt-3.5 flex flex-wrap items-center gap-2.5 rounded-md border border-border bg-surface-sunken py-2 pr-2 pl-3.5">
            <span className="min-w-0 flex-1 truncate font-mono text-body-sm text-ink-strong">{link.url}</span>
            <button
              type="button"
              onClick={handleCopy}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 rounded-md px-3.5 py-2 text-body-sm font-semibold text-ink-on-brand transition-colors',
                copied ? 'bg-status-success-fg' : 'bg-gradient-brand',
              )}
            >
              <Icon name={copied ? 'check' : 'copy'} size={15} aria-hidden="true" />
              {copied ? t('pro.profile.bookingLink.copied') : t('pro.profile.bookingLink.copy')}
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2.5">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noreferrer"
              onClick={() => recordGuide('pro-link-shared')}
              className="inline-flex items-center gap-2 rounded-md border border-border-subtle px-3.5 py-2.5 text-body-sm font-semibold text-ink-strong transition-colors hover:border-rose-500 hover:text-rose-500"
            >
              <Icon name="message-circle" size={15} aria-hidden="true" />
              {t('pro.profile.bookingLink.shareWhatsapp')}
            </a>
            {/*
              A plain anchor with `download`, not a fetch: the QR already arrived as a data URL,
              so the browser can save it with no further request and no blob plumbing.
            */}
            <a
              href={link.qrPngDataUrl}
              download="klnda-qr.png"
              onClick={() => {
                recordGuide('pro-link-shared')
                onDownloaded()
              }}
              className="inline-flex items-center gap-2 rounded-md border border-border-subtle px-3.5 py-2.5 text-body-sm font-semibold text-ink-strong transition-colors hover:border-rose-500 hover:text-rose-500"
            >
              <Icon name="download" size={15} aria-hidden="true" />
              {t('pro.profile.bookingLink.downloadQr')}
            </a>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 sm:shrink-0">
          <img
            src={link.qrPngDataUrl}
            alt={t('pro.profile.bookingLink.qrAlt', { url: link.url })}
            className="size-36 rounded-md border border-border-subtle bg-grey-0 p-2"
          />
          <span className="font-mono text-caption text-ink-muted">{t('pro.profile.bookingLink.qrLabel')}</span>
        </div>
      </div>
    </section>
  )
}
