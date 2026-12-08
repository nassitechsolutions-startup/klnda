import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { MARQUEE_RESUME_DELAY_MS, wrapMarqueePosition } from '../lib/carousel'
import { Icon } from './Icon'

// Infinite horizontal strip that drifts on its own and can also be moved by hand: swiped on a
// phone (it is a real scroll container, so the browser's own touch scrolling and momentum apply),
// scrolled with a trackpad, or stepped with the arrow buttons. The drift pauses while the pointer
// is over it, while something inside has focus, and for a moment after any manual move, so a
// visitor is never fighting it.
//
// The drift keeps running under prefers-reduced-motion: these strips are how the rest of their
// content is ever seen (styles/animations.css explains the choice). Manual control is what makes
// that acceptable.
//
// Constrained to the caller's width and masked so cards fade out approaching each edge instead of
// hard-clipping mid-card.
export function Marquee({
  children,
  durationSeconds = 40,
  className = '',
}: {
  children: ReactNode
  /** Time for one full lap of the items, as before: the drift speed derives from it. */
  durationSeconds?: number
  className?: string
}) {
  const { t } = useTranslation()
  const viewport = useRef<HTMLDivElement>(null)
  const firstCopy = useRef<HTMLDivElement>(null)
  const hovered = useRef(false)
  const pressed = useRef(false)
  const resumeAt = useRef(0)

  function holdForAWhile() {
    resumeAt.current = performance.now() + MARQUEE_RESUME_DELAY_MS
  }

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    let frame = 0
    let last = performance.now()
    // Kept as a float: scrollLeft is rounded by some browsers, and a slow drift made only of
    // rounded steps would stall.
    let position = element.scrollLeft

    function tick(now: number) {
      const el = viewport.current
      const period = firstCopy.current?.offsetWidth ?? 0
      if (el && period > 0) {
        const elapsed = Math.min(now - last, 100)
        // The visitor moved it (swipe, wheel, button): follow them rather than snapping back.
        if (Math.abs(el.scrollLeft - Math.round(position)) > 1) position = el.scrollLeft
        const paused = hovered.current || pressed.current || el.contains(document.activeElement) || now < resumeAt.current
        if (!paused) position += (period / durationSeconds) * (elapsed / 1000)
        const wrapped = wrapMarqueePosition(position, period)
        // Wrapping only when not being touched: moving the scroll position under a finger would
        // cut its momentum short.
        if (!pressed.current && wrapped !== position) position = wrapped
        if (Math.round(position) !== el.scrollLeft) el.scrollLeft = position
      }
      last = now
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [durationSeconds])

  function step(direction: 1 | -1) {
    const el = viewport.current
    if (!el) return
    holdForAWhile()
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <div className={`group/marquee relative ${className}`}>
      <div
        ref={viewport}
        data-testid="marquee-viewport"
        className="no-scrollbar overflow-x-auto overscroll-x-contain py-4"
        style={{
          maskImage: 'linear-gradient(90deg, transparent 0, #000 5%, #000 95%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(90deg, transparent 0, #000 5%, #000 95%, transparent 100%)',
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') hovered.current = true
        }}
        onPointerLeave={() => {
          hovered.current = false
        }}
        onPointerDown={() => {
          pressed.current = true
          holdForAWhile()
        }}
        onPointerUp={() => {
          pressed.current = false
          holdForAWhile()
        }}
        onPointerCancel={() => {
          pressed.current = false
          holdForAWhile()
        }}
        onTouchStart={() => {
          pressed.current = true
          holdForAWhile()
        }}
        onTouchEnd={() => {
          pressed.current = false
          holdForAWhile()
        }}
        onWheel={holdForAWhile}
      >
        <div className="flex w-max gap-4">
          <div ref={firstCopy} className="flex shrink-0 gap-4 px-1">
            {children}
          </div>
          {/* `inert` keeps the duplicate out of the tab order as well as out of assistive tech. */}
          <div className="flex shrink-0 gap-4 px-1" aria-hidden="true" inert>
            {children}
          </div>
        </div>
      </div>

      {/* Arrows for a mouse, which cannot swipe. Hidden on touch screens, where swiping is the
          natural gesture and the buttons would only cover the cards. */}
      <button
        type="button"
        onClick={() => step(-1)}
        aria-label={t('landing.carousel.previous')}
        className="absolute left-1 top-1/2 hidden -translate-y-1/2 place-items-center rounded-full border border-border-subtle bg-surface-page/90 p-2 text-ink-strong shadow-md backdrop-blur-md transition-opacity hover:text-rose-600 focus-visible:opacity-100 pointer-fine:grid pointer-fine:opacity-0 pointer-fine:group-hover/marquee:opacity-100"
      >
        <Icon name="arrow-left" size={18} />
      </button>
      <button
        type="button"
        onClick={() => step(1)}
        aria-label={t('landing.carousel.next')}
        className="absolute right-1 top-1/2 hidden -translate-y-1/2 place-items-center rounded-full border border-border-subtle bg-surface-page/90 p-2 text-ink-strong shadow-md backdrop-blur-md transition-opacity hover:text-rose-600 focus-visible:opacity-100 pointer-fine:grid pointer-fine:opacity-0 pointer-fine:group-hover/marquee:opacity-100"
      >
        <Icon name="arrow-right" size={18} />
      </button>
    </div>
  )
}
