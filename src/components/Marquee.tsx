import { type ReactNode } from 'react'

// Infinite horizontal scroll: the track is duplicated once so that when the first copy has
// scrolled fully out of view, the second is in the exact same position — the loop point is
// invisible. Pauses on hover/focus so items stay reachable (keyboard, touch, reading).
//
// Constrained to the caller's width (the page's max content width, not the full viewport —
// on a wide monitor an edge-to-edge marquee looks broken, not premium) and masked so cards
// fade out approaching each edge instead of hard-clipping mid-card.
export function Marquee({
  children,
  durationSeconds = 40,
  className = '',
}: {
  children: ReactNode
  durationSeconds?: number
  className?: string
}) {
  return (
    <div
      className={`group/marquee overflow-x-hidden py-4 ${className}`}
      style={{
        maskImage: 'linear-gradient(90deg, transparent 0, #000 5%, #000 95%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(90deg, transparent 0, #000 5%, #000 95%, transparent 100%)',
      }}
    >
      <div
        className="flex w-max animate-marquee gap-4 group-hover/marquee:[animation-play-state:paused]"
        style={{ animationDuration: `${durationSeconds}s` }}
      >
        <div className="flex shrink-0 gap-4 px-1">{children}</div>
        <div className="flex shrink-0 gap-4 px-1" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  )
}
