import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CONTACT_INFO } from '../data'

const SEND_DELAY_MS = 1100

export function ContactView() {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const timeout = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timeout.current), [])

  const ready = name.trim() !== '' && email.trim() !== '' && message.trim() !== ''

  function handleSend() {
    if (!ready || sending) return
    setSending(true)
    timeout.current = setTimeout(() => {
      setSending(false)
      setSent(true)
    }, SEND_DELAY_MS)
  }

  function handleReset() {
    setSent(false)
    setName('')
    setEmail('')
    setMessage('')
  }

  const contactRows = [
    { icon: 'phone' as const, label: t('staticPages.contact.phone'), value: CONTACT_INFO.phone },
    { icon: 'mail' as const, label: t('staticPages.contact.email'), value: CONTACT_INFO.email },
    { icon: 'map-pin' as const, label: t('staticPages.contact.address'), value: CONTACT_INFO.address },
  ]

  return (
    <div className="mx-auto max-w-(--container-max) px-6 py-14 pb-22">
      <p className="font-mono text-overline font-medium text-rose-500 uppercase">{t('staticPages.support')}</p>
      <h1 className="mt-3 font-display text-display-lg font-semibold tracking-tight text-ink-strong">
        {t('staticPages.contact.title')}
      </h1>
      <p className="max-w-[56ch] text-body-lg text-ink-muted">{t('staticPages.contact.sub')}</p>

      <div className="mt-9 grid gap-6 lg:grid-cols-[1.35fr_.65fr]">
        <Card className="p-7">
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
          {contactRows.map((row) => (
            <Card key={row.label} className="flex items-start gap-3.5 p-4.5">
              <span className="grid size-9.5 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
                <Icon name={row.icon} size={18} />
              </span>
              <div>
                <div className="font-mono text-overline text-ink-muted uppercase">{row.label}</div>
                <div className="mt-0.5 font-semibold text-ink-strong">{row.value}</div>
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
