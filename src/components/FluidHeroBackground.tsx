import { useEffect, useRef } from 'react'
import { useTheme } from '@/hooks/useTheme'

/** Whether the visitor asked their browser to save data: the effect is decoration, skip it then. */
function savesData(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return connection?.saveData === true
}

/**
 * The animated pink background behind the heroes. Purely decorative: the section's own background
 * shows until it starts, and instead of it where WebGL is missing or the visitor saves data.
 *
 * The WebGL part (Three.js) is loaded after the page renders, from ./fluidRenderer. It used to be
 * imported here directly, which put Three.js in the main bundle every visitor waited for.
 */
export function FluidHeroBackground({ forceTheme }: { forceTheme?: 'light' | 'dark' }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { theme } = useTheme()
  const effectiveTheme = forceTheme ?? theme
  const themeRef = useRef<string>(effectiveTheme)
  themeRef.current = effectiveTheme

  useEffect(() => {
    const container = containerRef.current
    if (!container || savesData()) return
    let stop: (() => void) | undefined
    let unmounted = false
    import('./fluidRenderer')
      .then(({ startFluid }) => {
        // The page may have been left while the module was on its way.
        if (!unmounted) stop = startFluid(container, themeRef)
      })
      .catch(() => undefined)
    return () => {
      unmounted = true
      stop?.()
    }
  }, [])

  return <div ref={containerRef} className="absolute inset-0 overflow-hidden" aria-hidden="true" />
}
