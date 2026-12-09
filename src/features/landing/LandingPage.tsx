import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CookieBanner } from '@/components/CookieBanner'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { Categories } from './components/Categories'
import { ForBusinesses } from './components/ForBusinesses'
import { Hero } from './components/Hero'
import { HowItWorks } from './components/HowItWorks'
import { ImmersiveScene } from './components/ImmersiveScene'
import { PopularBusinesses } from './components/PopularBusinesses'
import { Trust } from './components/Trust'
import { type SearchBusiness } from '../search/data'
import { fetchSearch } from '../search/lib/searchApi'
import { formatNextSlot } from '../search/lib/slots'
import { getLandingData } from './data'
import { getCategories, type BusinessCategory } from '@/lib/categoriesApi'

export function LandingPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const { heroSlides, heroStats, steps, proPoints, kpis, agenda, trust } = getLandingData(locale)
  const today = useMemo(() => new Date(), [])
  const [popular, setPopular] = useState<SearchBusiness[]>([])
  // The catalog the admin manages, with each one's photo and real count. A failure hides the
  // section rather than the page.
  const [categories, setCategories] = useState<BusinessCategory[]>([])

  useEffect(() => {
    let active = true
    getCategories({ counts: true })
      .then((result) => {
        if (active) setCategories(result.categories)
      })
      .catch(() => {
        if (active) setCategories([])
      })
    return () => {
      active = false
    }
  }, [])

  // The carousel used to show ten fictional businesses with invented slots. It now shows the first
  // page of GET /api/search with no filter, so every card is a real, bookable business subject to
  // §11.2's visibility rules. A failure leaves the list empty and the section hides itself — the
  // landing page must still render without it.
  useEffect(() => {
    let active = true
    fetchSearch({ availability: 'any', sort: 'prox' }, locale)
      .then((page) => {
        if (active) setPopular(page.businesses)
      })
      .catch(() => {
        if (active) setPopular([])
      })
    return () => {
      active = false
    }
  }, [locale])

  const slotLabels = { today: t('search.today'), tomorrow: t('search.tomorrow'), none: t('search.noSlot') }

  return (
    <div className="min-h-screen bg-surface-page">
      <Header />
      <main>
        <Hero heroSlides={heroSlides} heroStats={heroStats} />
        <ImmersiveScene photos={heroSlides.slice(3, 6).map((slide) => slide.image)} />
        <Categories categories={categories} />
        <HowItWorks steps={steps} />
        <ForBusinesses points={proPoints} kpis={kpis} agenda={agenda} />
        <PopularBusinesses
          businesses={popular}
          slotLabelFor={(business) => formatNextSlot(business.nextSlot, today, locale, slotLabels)}
        />
        <Trust points={trust} />
      </main>
      <Footer />
      <CookieBanner />
    </div>
  )
}
