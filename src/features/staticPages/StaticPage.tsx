import { useTranslation } from 'react-i18next'
import { CookieBanner } from '@/components/CookieBanner'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { ContactView } from './components/ContactView'
import { FaqView } from './components/FaqView'
import { HelpView } from './components/HelpView'
import { LegalView } from './components/LegalView'
import { PageTabs } from './components/PageTabs'
import { getStaticPageData, type StaticPageKey } from './data'

const LEGAL_KEYS = ['cgu', 'privacy', 'cookies'] as const

export function StaticPage({ page }: { page: StaticPageKey }) {
  const { i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const { faq, helpSteps, helpTopics, legal } = getStaticPageData(locale)

  return (
    <div className="min-h-screen bg-surface-page">
      <Header />
      <PageTabs current={page} />
      <main>
        {page === 'contact' && <ContactView />}
        {page === 'faq' && <FaqView items={faq} />}
        {page === 'help' && <HelpView steps={helpSteps} topics={helpTopics} />}
        {(LEGAL_KEYS as readonly StaticPageKey[]).includes(page) && (
          <LegalView doc={legal(page as (typeof LEGAL_KEYS)[number])} />
        )}
      </main>
      <Footer />
      <CookieBanner />
    </div>
  )
}
