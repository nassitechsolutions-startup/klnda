import { useTranslation } from 'react-i18next'

/**
 * A discreet "keep scrolling" cue for the landing page's pinned sections: a small pill with a dot
 * that glides down a track, and the word "Défiler". Shown only at the start of a section, fading
 * out as soon as the visitor scrolls (`visible`). Decorative to assistive tech, which reads the
 * section's content whole; still when motion is reduced (styles/animations.css).
 */
export function ScrollHint({ visible, tone = 'light', className = '' }: { visible: boolean; tone?: 'light' | 'dark'; className?: string }) {
  const { t } = useTranslation()
  const colours =
    tone === 'light' ? 'border-white/30 bg-black/25 text-white/90' : 'border-border-subtle bg-surface-page/80 text-ink-muted'
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none inline-flex items-center gap-2 rounded-pill border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[.14em] backdrop-blur-sm transition-all duration-500 ${colours} ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
      } ${className}`}
    >
      <span className={`relative h-4 w-2.5 rounded-pill border ${tone === 'light' ? 'border-white/60' : 'border-ink-muted/60'}`}>
        <span className="scroll-hint-dot absolute left-1/2 top-0.5 size-1 -translate-x-1/2 rounded-full bg-current" />
      </span>
      {t('landing.scrollHint')}
    </span>
  )
}
