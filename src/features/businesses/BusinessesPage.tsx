import { useTranslation } from 'react-i18next'
import { CookieBanner } from '@/components/CookieBanner'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { Arguments } from './components/Arguments'
import { BusinessHero } from './components/BusinessHero'
import { FinalCta } from './components/FinalCta'
import { PricingSection } from './components/PricingSection'
import { getBusinessesData } from './data'

export function BusinessesPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const { heroStats, args, featuresMonthly, featuresYearly, kpis, agenda } = getBusinessesData(locale)

  return (
    <div className="min-h-screen bg-surface-page">
      <Header cta={{ label: t('landing.pro.cta'), href: '/inscription?type=pro' }} />
      <main>
        <BusinessHero heroStats={heroStats} kpis={kpis} agenda={agenda} />
        <Arguments args={args} />
        <PricingSection featuresMonthly={featuresMonthly} featuresYearly={featuresYearly} />
        <FinalCta />
      </main>
      <Footer />
      <CookieBanner />
    </div>
  )
}
