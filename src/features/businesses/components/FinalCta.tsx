import { useTranslation } from 'react-i18next'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'
import { Button } from '@/components/ui/button'
import { useReveal } from '@/hooks/useReveal'

export function FinalCta() {
  const { t } = useTranslation()
  const reveal = useReveal<HTMLDivElement>()

  return (
    <section className="mx-auto max-w-(--container-max) px-6 py-14 sm:py-20">
      <div
        ref={reveal.ref}
        className={`${reveal.className} relative flex flex-col items-center gap-8 overflow-hidden rounded-3xl px-8 py-14 text-center sm:flex-row sm:justify-between sm:text-left`}
      >
        <FluidHeroBackground forceTheme="dark" />
        <div className="relative max-w-[46ch]">
          <h2 className="font-display text-h1 leading-tight font-semibold tracking-tight text-ink-on-dark">
            {t('businesses.endTitle')}
          </h2>
          <p className="mt-3.5 text-body-lg text-white/70">{t('businesses.endBody')}</p>
        </div>
        <Button asChild size="lg" className="relative shrink-0 shadow-brand">
          <a href="/inscription?type=pro">{t('landing.pro.cta')}</a>
        </Button>
      </div>
    </section>
  )
}
