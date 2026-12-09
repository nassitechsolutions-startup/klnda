import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { Card } from '@/components/ui/card'
import { riseDelay } from '@/lib/motion'
import { type LegalDoc } from '../data'

function sectionId(index: number) {
  return `sec${index}`
}

export function LegalView({ doc }: { doc: LegalDoc }) {
  const { t } = useTranslation()

  return (
    <div className="mx-auto grid max-w-(--container-max) gap-11 px-6 py-14 pb-22 lg:grid-cols-[260px_1fr]">
      <Card className="sticky top-26 hidden self-start p-4.5 lg:block">
        <div className="font-mono text-overline text-ink-muted uppercase">{t('staticPages.legal.onThisPage')}</div>
        <nav className="mt-3 flex flex-col gap-0.5">
          {doc.sections.map((section, i) => (
            <a
              key={section.title}
              href={`#${sectionId(i)}`}
              className="flex gap-2.5 rounded-md px-2.5 py-1.5 text-body-sm text-ink-strong hover:bg-surface-sunken"
            >
              <span className="font-mono text-caption text-ink-muted">{String(i + 1).padStart(2, '0')}</span>
              {section.title}
            </a>
          ))}
        </nav>
      </Card>

      <div>
        <p className="rise-in font-mono text-overline font-medium text-rose-500 uppercase">{t('staticPages.legal.overline')}</p>
        <h1 className="rise-in mt-3 font-display text-display-lg font-semibold tracking-tight text-ink-strong" style={riseDelay(1, 80)}>{doc.title}</h1>
        <div className="flex gap-4 border-b border-border-subtle pb-6 font-mono text-caption text-ink-muted">
          <span>
            {t('staticPages.legal.updated')} {t('staticPages.legal.updatedDate')}
          </span>
          <span>·</span>
          <span>{doc.readTime}</span>
        </div>
        <p className="mt-6 max-w-[70ch] text-body-lg text-ink-muted">{doc.intro}</p>

        <div className="mt-8.5 flex flex-col gap-8.5">
          {doc.sections.map((section, i) => (
            <div key={section.title} id={sectionId(i)}>
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-caption text-rose-500">{String(i + 1).padStart(2, '0')}</span>
                <h2 className="font-display text-h2 font-semibold tracking-tight text-ink-strong">{section.title}</h2>
              </div>
              <div className="mt-3 flex max-w-[72ch] flex-col gap-3.5">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="text-body text-ink-muted">
                    {paragraph}
                  </p>
                ))}
              </div>
              {section.list && (
                <div className="mt-3.5 flex max-w-[72ch] flex-col gap-2.5">
                  {section.list.map((item) => (
                    <div key={item} className="flex items-start gap-2.5 text-body text-ink-strong">
                      <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-rose-500" />
                      {item}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="mt-11 flex items-center gap-4 rounded-2xl border border-border-subtle bg-surface-sunken p-5.5">
          <span className="grid size-9.5 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
            <Icon name="mail" size={18} />
          </span>
          <div className="flex-1 text-body-sm text-ink-muted">{t('staticPages.legal.contactLine')}</div>
          <Link
            to="/contact"
            className="shrink-0 rounded-md border border-border-subtle bg-surface-card px-4.5 py-2.5 text-body-sm font-semibold text-ink-strong hover:border-rose-500"
          >
            {t('staticPages.contactUs')}
          </Link>
        </div>
        <p className="mt-4 font-mono text-caption text-ink-muted">{t('staticPages.legal.placeholderNote')}</p>
      </div>
    </div>
  )
}
