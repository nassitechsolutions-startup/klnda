import { useEffect, useRef, useState } from 'react'

/**
 * A short headline value ("24 h/24", "WhatsApp", "0 F") that animates in when it scrolls into view:
 * each character rises out of a blur, one after the other, then a brand-pink glow runs through the
 * letters like a wave. The text counterpart of CountUp, so the figures that are words get a life too.
 *
 * Screen readers get the text whole (the animated letters are hidden from them), and with
 * prefers-reduced-motion the text is simply shown.
 */
export function AnimatedText({ text, className = '' }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    if (reduced || !('IntersectionObserver' in window)) {
      setShown(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown(true)
          observer.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const characters = Array.from(text)

  return (
    <span ref={ref} className={`relative inline-block whitespace-nowrap ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className={shown ? 'animated-text in' : 'animated-text'}>
        {characters.map((character, index) => (
          <span key={index} className="animated-char" style={{ ['--d' as string]: `${index * 45}ms` }}>
            {character === ' ' ? ' ' : character}
          </span>
        ))}
      </span>
    </span>
  )
}
