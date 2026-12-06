import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Popover } from 'radix-ui'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/**
 * One step of a guided tour: an element of the page to point at (by its `data-tour` attribute), or
 * none for a step shown in the middle of the screen, and the text to show.
 */
export interface TourStep {
  id: string
  /** The `data-tour` value of the element to highlight. Omitted: a centred step. */
  target?: string
  titleKey: string
  bodyKey: string
  side?: 'top' | 'right' | 'bottom' | 'left'
}

interface GuidedTourProps {
  steps: TourStep[]
  open: boolean
  /** The last step was reached and confirmed. */
  onFinish: () => void
  /** Skipped, or closed with Escape. */
  onDismiss: () => void
}

/** Space left around a highlighted element, in pixels. */
const SPOTLIGHT_PADDING = 8

/** Tour targets are this codebase's own constants; anything else is not looked up at all. */
const TARGET_PATTERN = /^[a-z][a-z0-9-]*$/

function findTarget(target: string): HTMLElement | null {
  if (!TARGET_PATTERN.test(target)) return null
  // The same anchor can exist twice, one per screen size (the side menu on a computer, the menu
  // button on a phone): the first one actually on screen wins.
  const elements = document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)
  for (const element of elements) if (isShown(element)) return element
  return null
}

/**
 * Whether an element is actually on screen. A step pointing at something hidden — the side menu on
 * a phone, a card that has nothing to show yet — is left out rather than pointing at nothing.
 */
function isShown(element: HTMLElement): boolean {
  if (typeof element.checkVisibility === 'function') return element.checkVisibility()
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = window.getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

/**
 * The height of the page's sticky header, if it has one: a scrolled-to element must land below it,
 * not underneath it.
 */
function stickyHeaderHeight(): number {
  const header = document.querySelector('header')
  return header && window.getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().height : 0
}

/**
 * Whether an element is too tall to show whole with a bubble beside it: then the bubble is attached
 * to its top instead, and the page scrolls to that top rather than to its middle.
 */
function isTall(rect: DOMRect): boolean {
  return rect.height > (window.innerHeight - stickyHeaderHeight()) * 0.5
}

/** Scrolls the window so the element sits below the header: centred, or from its top if tall. */
function bringIntoView(element: HTMLElement, behavior: ScrollBehavior) {
  const rect = element.getBoundingClientRect()
  const header = stickyHeaderHeight()
  const room = window.innerHeight - header
  const offset = isTall(rect) ? rect.top - header - 16 : rect.top - header - (room - rect.height) / 2
  window.scrollTo({ top: Math.max(0, window.scrollY + offset), behavior })
}

/** How much of a tall element's top the bubble attaches to. */
const TALL_ANCHOR_HEIGHT = 96

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/**
 * A guided tour: the page dims except for the element being explained, and a bubble next to it says
 * what it is for, with Back, Next and Skip.
 *
 * Built on Radix Popover, so the bubble stays on screen when the element is near an edge, is a
 * modal dialog to assistive technology, and keeps the keyboard focus inside itself. Escape skips the
 * tour, the arrow keys move between steps, and nothing animates for someone who asked for less
 * motion. Steps whose element is not on screen are left out, so the same tour works on a phone,
 * where the side menu is hidden.
 */
export function GuidedTour({ steps, open, onFinish, onDismiss }: GuidedTourProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const bodyId = useId()
  const primaryRef = useRef<HTMLButtonElement>(null)
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)

  // Which steps can be shown is decided when the tour opens, against the page as it is then.
  const [visibleSteps, setVisibleSteps] = useState<TourStep[]>([])
  useLayoutEffect(() => {
    if (!open) return
    setVisibleSteps(steps.filter((step) => step.target === undefined || findTarget(step.target) !== null))
    setIndex(0)
  }, [open, steps])

  const step = visibleSteps[index]
  const isLast = index === visibleSteps.length - 1

  const measure = useCallback(() => {
    const element = step?.target ? findTarget(step.target) : null
    setRect(element ? element.getBoundingClientRect() : null)
  }, [step])

  // Bring the element into view, then follow it while the page scrolls or resizes.
  useLayoutEffect(() => {
    if (!open || !step) return
    const element = step.target ? findTarget(step.target) : null
    if (element) bringIntoView(element, prefersReducedMotion() ? 'auto' : 'smooth')
    measure()
    let frame = 0
    const onChange = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    window.addEventListener('resize', onChange)
    window.addEventListener('scroll', onChange, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', onChange)
      window.removeEventListener('scroll', onChange, true)
    }
  }, [open, step, measure])

  // The main button takes the focus on every step, so Enter always moves forward.
  useEffect(() => {
    if (open && step) primaryRef.current?.focus()
  }, [open, step])

  // The bubble's anchor: the highlighted element (only its top when it is taller than half the
  // screen, so the bubble lands on screen beside it), or a point above the middle of the screen.
  const anchorRef = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          if (!rect) return new DOMRect(window.innerWidth / 2, window.innerHeight / 2 - 120, 0, 0)
          return isTall(rect) ? new DOMRect(rect.left, rect.top, rect.width, Math.min(rect.height, TALL_ANCHOR_HEIGHT)) : rect
        },
      },
    }),
    [rect],
  )

  if (!open || !step) return null

  const next = () => (isLast ? onFinish() : setIndex((i) => i + 1))
  const back = () => setIndex((i) => Math.max(0, i - 1))

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      next()
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      back()
    }
  }

  const reduced = prefersReducedMotion()

  return (
    <>
      {/* The dimmed page with a window cut around the element: one box whose shadow covers the rest. */}
      <div
        aria-hidden="true"
        data-testid="tour-spotlight"
        className={rect ? 'pointer-events-none fixed z-[60] rounded-lg ring-2 ring-rose-500' : 'pointer-events-none fixed inset-0 z-[60] bg-surface-overlay'}
        style={
          rect
            ? {
                top: rect.top - SPOTLIGHT_PADDING,
                left: rect.left - SPOTLIGHT_PADDING,
                width: rect.width + SPOTLIGHT_PADDING * 2,
                height: rect.height + SPOTLIGHT_PADDING * 2,
                boxShadow: '0 0 0 9999px var(--color-surface-overlay)',
                transition: reduced ? undefined : 'top .25s ease, left .25s ease, width .25s ease, height .25s ease',
              }
            : undefined
        }
      />
      <Popover.Root open modal>
        <Popover.Anchor virtualRef={anchorRef} />
        <Popover.Portal>
          <Popover.Content
            side={step.target ? (step.side ?? 'bottom') : 'bottom'}
            align="center"
            sideOffset={step.target ? SPOTLIGHT_PADDING + 8 : 0}
            collisionPadding={16}
            // Kept inside the screen even when its element is partly off it: a bubble whose buttons
            // cannot be reached would trap the user in the tour.
            sticky="always"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            onEscapeKeyDown={(event) => {
              event.preventDefault()
              onDismiss()
            }}
            onInteractOutside={(event) => event.preventDefault()}
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              primaryRef.current?.focus()
            }}
            onKeyDown={onKeyDown}
            className="z-[61] w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-xl outline-none"
          >
            <div className="font-mono text-caption font-medium tracking-widest text-rose-500 uppercase" aria-live="polite">
              {t('guides.common.progress', { current: index + 1, total: visibleSteps.length })}
            </div>
            <h2 id={titleId} className="mt-1.5 font-display text-h3 font-semibold tracking-[-.02em] text-ink-strong">
              {t(step.titleKey)}
            </h2>
            <p id={bodyId} className="mt-2 text-body-sm text-ink-muted">
              {t(step.bodyKey)}
            </p>
            <div className="mt-4 flex items-center justify-between gap-2">
              <Button variant="ghost" size="sm" className="px-0" onClick={onDismiss}>
                {t('guides.common.skip')}
              </Button>
              <div className="flex gap-2">
                {index > 0 && (
                  <Button variant="outline" size="sm" onClick={back}>
                    {t('guides.common.back')}
                  </Button>
                )}
                <Button ref={primaryRef} size="sm" onClick={next}>
                  {isLast ? t('guides.common.finish') : t('guides.common.next')}
                </Button>
              </div>
            </div>
            {step.target && <Popover.Arrow className="fill-surface-card" width={14} height={7} />}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  )
}
