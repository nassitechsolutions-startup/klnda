import { useTranslation } from 'react-i18next'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'
import { Button } from '@/components/ui/button'
import { useReveal } from '@/hooks/useReveal'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { easeInOut, segment } from '@/lib/scrollProgress'

export function FinalCta() {
  const { t } = useTranslation()
  const reveal = useReveal<HTMLDivElement>()
  // The dark block opens out as it scrolls in: it grows from a small rounded card to the full
  // width, its corners tighten, and the words rise into place after it. Plain fade-in
  // (useReveal) when motion is reduced.
  const immersive = useImmersiveMotion()
  const { ref, progress } = useScrollProgress<HTMLDivElement>({ pinned: false, enabled: immersive })
  const open = easeInOut(progress)
  const words = easeInOut(segment(progress, 0.45, 1))

  return (
    <section className="mx-auto max-w-(--container-max) px-6 py-14 sm:py-20">
      <div
        ref={immersive ? ref : reveal.ref}
        className={`${immersive ? '' : reveal.className} relative flex flex-col items-center gap-8 overflow-hidden rounded-3xl px-8 py-14 text-center sm:flex-row sm:justify-between sm:text-left`}
        style={immersive ? { transform: `scale(${0.72 + open * 0.28})`, borderRadius: `${64 - open * 40}px`, opacity: 0.7 + open * 0.3 } : undefined}
      >
        <FluidHeroBackground forceTheme="dark" />
        <div
          className="relative max-w-[46ch]"
          style={immersive ? { transform: `translate3d(0, ${(1 - words) * 48}px, 0)`, opacity: words } : undefined}
        >
          <h2 className="font-display text-h1 leading-tight font-semibold tracking-tight text-ink-on-dark">
            {t('businesses.endTitle')}
          </h2>
          <p className="mt-3.5 text-body-lg text-white/70">{t('businesses.endBody')}</p>
        </div>
        <Button
          asChild
          size="lg"
          className="relative shrink-0 shadow-brand"
          style={immersive ? { transform: `scale(${0.8 + words * 0.2})`, opacity: words } : undefined}
        >
          <a href="/inscription?type=pro">{t('landing.pro.cta')}</a>
        </Button>
      </div>
    </section>
  )
}
