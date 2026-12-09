import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { leaveProgress, pinnedProgress, revealProgress } from '@/lib/scrollProgress'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/**
 * Whether the landing page's scroll effects should run: not when the visitor asked for reduced
 * motion, and not when the phone is in data-saving mode (the effects load extra images). Then the
 * sections show a still, readable version instead.
 */
export function useImmersiveMotion(): boolean {
  const reduced = useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.(REDUCED_MOTION)
      query?.addEventListener('change', onChange)
      return () => query?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(REDUCED_MOTION).matches ?? false,
    () => true,
  )
  const saveData = typeof navigator !== 'undefined' && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  return !reduced && !saveData
}

/**
 * The scroll progress of a section, updated at most once a frame.
 *
 * `pinned`: the section is taller than the viewport with sticky content; progress runs 0..1 while
 * that content stays on screen. Otherwise it runs 0..1 as the element enters and reaches the middle
 * of the viewport. `leave`: it runs 0..1 instead as the element scrolls out through the top (an
 * opening section that moves as the visitor leaves it). Off when `enabled` is false (reduced motion): the progress then stays at 1, the
 * finished state.
 */
export function useScrollProgress<T extends HTMLElement>({ pinned, leave = false, enabled = true }: { pinned: boolean; leave?: boolean; enabled?: boolean }) {
  const ref = useRef<T>(null)
  const [progress, setProgress] = useState(enabled ? 0 : 1)

  useEffect(() => {
    if (!enabled) {
      setProgress(1)
      return
    }
    let frame = 0
    const measure = () => {
      frame = 0
      const el = ref.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const viewport = window.innerHeight
      setProgress(
        pinned
          ? pinnedProgress(rect.top, rect.height, viewport)
          : leave
            ? leaveProgress(rect.top, rect.height)
            : revealProgress(rect.top, rect.height, viewport),
      )
    }
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [pinned, leave, enabled])

  return { ref, progress }
}
