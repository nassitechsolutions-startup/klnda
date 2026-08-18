import { useEffect, useRef, useState } from 'react'

const STEPS = 40
const STEP_MS = 30

// Animates 0 -> target once the element scrolls into view (the "odometer" stat pattern), instead
// of firing on mount regardless of scroll position.
export function useCountUpOnView<T extends HTMLElement>(target: number) {
  const ref = useRef<T>(null)
  const [value, setValue] = useState(0)
  const startedRef = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    if (!('IntersectionObserver' in window)) {
      setValue(target)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && !startedRef.current) {
            startedRef.current = true
            let step = 0
            const interval = setInterval(() => {
              step += 1
              const progress = Math.min(step, STEPS) / STEPS
              setValue(Math.round(target * progress))
              if (step >= STEPS) clearInterval(interval)
            }, STEP_MS)
            observer.unobserve(entry.target)
          }
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [target])

  return { ref, value }
}
