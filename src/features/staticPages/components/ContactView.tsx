import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ApiRequestError } from '@/lib/api'
import { sendContactMessage } from '@/lib/contactApi'
import { riseDelay } from '@/lib/motion'
import { usePublicSettings } from '@/hooks/usePublicSettings'

export function ContactView() {
  const { t } = useTranslation()
  const { settings } = usePublicSettings()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ready = name.trim() !== '' && email.trim() !== '' && message.trim() !== ''

  // Only the codes this form can actually produce are named. Everything else — including the
  // INVALID_BODY a field past its server-side length limit returns — falls back to the generic
  // message rather than surfacing a code the visitor cannot act on.
  function describeError(err: unknown): string {
    if (err instanceof ApiRequestError) {
      switch (err.code) {
        case 'EMAIL_INVALID':
          return t('staticPages.contact.errorEmail')
        case 'CONTACT_RATE_LIMITED':
          return t('staticPages.contact.errorRateLimited')
        default:
          return t('staticPages.contact.errorGeneric')
      }
    }
    return t('staticPages.contact.errorGeneric')
  }

  async function handleSend() {
    if (!ready || sending) return
    setSending(true)
    setError(null)
    try {
      await sendContactMessage({ name, email, body: message })
      setSent(true)
    } catch (err) {
      // The form keeps its values on failure: a visitor who hit the per-IP ceiling, or lost their
      // connection mid-send, should not have to retype the message they just wrote.
      setError(describeError(err))
    } finally {
      setSending(false)
    }
  }

  function handleReset() {
    setSent(false)
    setError(null)
    setName('')
    setEmail('')
    setMessage('')
  }

  // §10.4/§13.3: these are the admin-editable public contact details, so they are read from the
  // settings row at load rather than compiled in. While the read is pending or has failed, the
  // row says so instead of showing a stale hardcoded number.
  const contactRows = [
    { icon: 'phone' as const, label: t('staticPages.contact.phone'), value: settings?.contact.phone },
    { icon: 'mail' as const, label: t('staticPages.contact.email'), value: settings?.contact.email },
    { icon: 'map-pin' as const, label: t('staticPages.contact.address'), value: settings?.contact.address },
  ]

  return (
    <div className="mx-auto max-w-(--container-max) px-6 py-14 pb-22">
      <p className="rise-in font-mono text-overline font-medium text-rose-500 uppercase">{t('staticPages.support')}</p>
      <h1 className="rise-in mt-3 font-display text-display-lg font-semibold tracking-tight text-ink-strong" style={riseDelay(1, 80)}>
        {t('staticPages.contact.title')}
      </h1>
      <p className="rise-in max-w-[56ch] text-body-lg text-ink-muted" style={riseDelay(2, 80)}>{t('staticPages.contact.sub')}</p>

      <div className="mt-9 grid gap-6 lg:grid-cols-[1.35fr_.65fr]">
        <Card className="rise-in p-7" style={riseDelay(3, 80)}>
          {sent ? (
            <div className="flex flex-col items-center py-10 text-center">
              <span className="grid size-14 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
                <Icon name="check" size={26} />
              </span>
              <h2 className="mt-5 font-display text-h2 font-semibold tracking-tight text-ink-strong">
                {t('staticPages.contact.sentTitle')}
              </h2>
              <p className="mt-1.5 max-w-[40ch] text-body-sm text-ink-muted">{t('staticPages.contact.sentBody')}</p>
              <Button variant="outline" className="mt-5.5" onClick={handleReset}>
                {t('staticPages.contact.sendAnother')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {error && (
                <div role="alert" className="rounded-md border border-rose-300 bg-surface-brand-soft px-4 py-3 text-body-sm text-rose-600">
                  {error}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('staticPages.contact.fieldName')} htmlFor="contact-name">
                  <Input id="contact-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('staticPages.contact.placeholderName')} />
                </Field>
                <Field label={t('staticPages.contact.fieldEmail')} htmlFor="contact-email">
                  <Input
                    id="contact-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t('staticPages.contact.placeholderEmail')}
                  />
                </Field>
              </div>
              <Field label={t('staticPages.contact.fieldMessage')} htmlFor="contact-message">
                <Textarea
                  id="contact-message"
                  rows={7}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t('staticPages.contact.placeholderMessage')}
                />
              </Field>
              <div className="mt-1 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="max-w-[44ch] text-caption text-ink-muted">{t('staticPages.contact.privacyNote')}</span>
                <Button disabled={!ready || sending} onClick={handleSend} className="shrink-0">
                  {sending ? t('staticPages.contact.sending') : t('staticPages.contact.send')}
                </Button>
              </div>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-3">
          {contactRows.map((row, i) => (
            <Card key={row.label} className="rise-in flex items-start gap-3.5 p-4.5" style={riseDelay(i + 4, 80)}>
              <span className="grid size-9.5 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
                <Icon name={row.icon} size={18} />
              </span>
              <div>
                <div className="font-mono text-overline text-ink-muted uppercase">{row.label}</div>
                <div className="mt-0.5 font-semibold text-ink-strong">{row.value ?? t('staticPages.contact.loadFailed')}</div>
              </div>
            </Card>
          ))}
          <div className="rounded-lg border border-dashed border-border p-4 font-mono text-caption text-ink-muted">
            {t('staticPages.contact.adminNote')}
          </div>
        </div>
      </div>
    </div>
  )
}
