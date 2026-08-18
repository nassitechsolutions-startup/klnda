import { useTranslation } from 'react-i18next'
import { Categories } from './components/Categories'
import { CookieBanner } from './components/CookieBanner'
import { Footer } from './components/Footer'
import { ForBusinesses } from './components/ForBusinesses'
import { Header } from './components/Header'
import { Hero } from './components/Hero'
import { HowItWorks } from './components/HowItWorks'
import { PopularBusinesses } from './components/PopularBusinesses'
import { Trust } from './components/Trust'
import { getLandingData } from './data'

export function LandingPage() {
  const { i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const { categories, steps, proPoints, trust, businesses } = getLandingData(locale)

  return (
    <div className="min-h-screen bg-surface-page">
      <Header />
      <main>
        <Hero />
        <Categories categories={categories} />
        <HowItWorks steps={steps} />
        <ForBusinesses points={proPoints} />
        <Trust points={trust} />
        <PopularBusinesses businesses={businesses} />
      </main>
      <Footer />
      <CookieBanner />
    </div>
  )
}
