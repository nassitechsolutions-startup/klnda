import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import { HERO_SLIDE_MS, HERO_SLIDE_REDUCED_MS, slideIndex, swipeDirection } from '../../../lib/carousel'

export interface HeroSlide {
  icon: string
  image: string
  label: string
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.(REDUCED_MOTION)
      query?.addEventListener('change', onChange)
      return () => query?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(REDUCED_MOTION).matches ?? false,
    () => false,
  )
}

/**
 * The hero photos: they advance on their own, and a visitor can also swipe them on a phone, use
 * the arrows, the dots, or the keyboard's left and right arrows. Any manual change restarts the
 * timer, so the photo the visitor chose stays for a full turn instead of being replaced at once.
 */
export function HeroCarousel({ slides }: { slides: HeroSlide[] }) {
  const { t } = useTranslation()
  const reducedMotion = usePrefersReducedMotion()
  const [active, setActive] = useState(0)
  // Bumped by every manual change, so the auto-advance timer below starts over.
  const [manualChanges, setManualChanges] = useState(0)
  const [hovered, setHovered] = useState(false)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const count = slides.length

  useEffect(() => {
    if (count < 2 || hovered) return
    const timer = setInterval(() => setActive((index) => slideIndex(index, 1, count)), reducedMotion ? HERO_SLIDE_REDUCED_MS : HERO_SLIDE_MS)
    return () => clearInterval(timer)
  }, [count, hovered, reducedMotion, manualChanges])

  function go(index: number) {
    setActive(slideIndex(index, 0, count))
    setManualChanges((n) => n + 1)
  }

  if (count === 0) return null

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={t('landing.carousel.slides')}
      className="relative size-full touch-pan-y select-none"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') go(active - 1)
        if (event.key === 'ArrowRight') go(active + 1)
      }}
      onPointerDown={(event) => {
        swipeStart.current = { x: event.clientX, y: event.clientY }
      }}
      onPointerUp={(event) => {
        const start = swipeStart.current
        swipeStart.current = null
        if (!start) return
        // A vertical drag is the page scrolling, which touch-pan-y leaves to the browser.
        const direction = swipeDirection(event.clientX - start.x, event.clientY - start.y)
        if (direction !== 0) go(active + direction)
      }}
      onPointerCancel={() => {
        swipeStart.current = null
      }}
    >
      {slides.map((slide, i) => {
        const shown = i === active
        return (
          <div
            key={slide.label}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} / ${count}: ${slide.label}`}
            aria-hidden={!shown}
            className={`absolute inset-0 transition-opacity duration-700 ease-out ${shown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
          >
            <img
              src={slide.image}
              alt=""
              draggable={false}
              className="block size-full object-cover"
              // The first photo is the one painted at load, so it is fetched eagerly; the others
              // wait until the browser has time.
              loading={i === 0 ? 'eager' : 'lazy'}
              style={shown && !reducedMotion ? { animation: 'ken-burns 26s ease-in-out infinite alternate' } : undefined}
            />
            <span className="absolute bottom-3.5 left-3.5 inline-flex items-center gap-2 rounded-pill border border-border-subtle bg-surface-page/80 px-3.5 py-1.5 font-sans text-body-sm font-semibold text-ink-strong backdrop-blur-md">
              <span className="grid place-items-center text-rose-500">
                <Icon name={slide.icon as IconName} size={16} />
              </span>
              {slide.label}
            </span>
          </div>
        )
      })}

      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(active - 1)}
            aria-label={t('landing.carousel.previous')}
            className="absolute left-2.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-border-subtle bg-surface-page/80 text-ink-strong shadow-md backdrop-blur-md hover:text-rose-600"
          >
            <Icon name="chevron-left" size={18} />
          </button>
          <button
            type="button"
            onClick={() => go(active + 1)}
            aria-label={t('landing.carousel.next')}
            className="absolute right-2.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-border-subtle bg-surface-page/80 text-ink-strong shadow-md backdrop-blur-md hover:text-rose-600"
          >
            <Icon name="chevron-right" size={18} />
          </button>
          {/* At the top: the floating cards around the photo cover its lower corners on wider screens. */}
          <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1 rounded-pill bg-surface-page/70 px-1.5 py-1 backdrop-blur-md">
            {slides.map((slide, i) => (
              <button
                key={slide.label}
                type="button"
                onClick={() => go(i)}
                aria-label={t('landing.carousel.goTo', { n: i + 1 })}
                aria-current={i === active ? 'true' : undefined}
                // A 24px hit area around a small visible dot (WCAG 2.5.8).
                className="grid size-6 place-items-center"
              >
                <span className={`block h-1.5 rounded-full transition-all ${i === active ? 'w-4 bg-rose-500' : 'w-1.5 bg-ink-muted/50'}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
