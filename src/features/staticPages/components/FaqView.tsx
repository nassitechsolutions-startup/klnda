import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { type FaqItem } from '../data'

function FaqRow({ item, open, onToggle }: { item: FaqItem; open: boolean; onToggle: () => void }) {
  return (
    <Card className={cn('overflow-hidden p-0', open && 'border-rose-500')}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-5 px-5.5 py-4.5 text-left font-semibold text-ink-strong"
      >
        {item.question}
        <span
          className={cn(
            'grid size-7.5 shrink-0 place-items-center rounded-md',
            open ? 'bg-rose-500 text-white' : 'bg-surface-sunken text-ink-muted',
          )}
        >
          <Icon name={open ? 'minus' : 'plus'} size={16} />
        </span>
      </button>
      {open && <p className="max-w-[70ch] px-5.5 pb-5 text-body-sm text-ink-muted">{item.answer}</p>}
    </Card>
  )
}

export function FaqView({ items }: { items: FaqItem[] }) {
  const { t } = useTranslation()
  const [openIndex, setOpenIndex] = useState(-1)

  return (
    <div className="mx-auto max-w-225 px-6 py-14 pb-22">
      <p className="font-mono text-overline font-medium text-rose-500 uppercase">{t('staticPages.support')}</p>
      <h1 className="mt-3 font-display text-display-lg font-semibold tracking-tight text-ink-strong">
        {t('staticPages.faq.title')}
      </h1>
      <p className="mb-8 max-w-[56ch] text-body-lg text-ink-muted">{t('staticPages.faq.sub')}</p>
      <div className="flex flex-col gap-2.5">
        {items.map((item, i) => (
          <FaqRow key={item.question} item={item} open={openIndex === i} onToggle={() => setOpenIndex((cur) => (cur === i ? -1 : i))} />
        ))}
      </div>
    </div>
  )
}
