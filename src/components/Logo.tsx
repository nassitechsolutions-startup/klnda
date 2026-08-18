// The klnda mark: two overlapping rings, one muted grey and one rose (design system readme,
// "brand-mark"). No wordmark asset exists — the wordmark is set in Outfit 600, lowercase, -.03em.
export function Logo({ withWordmark = true, size = 28 }: { withWordmark?: boolean; size?: number }) {
  const ring = Math.round(size * 0.71)
  const offset = Math.round(size * 0.14)

  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative shrink-0" style={{ width: size, height: size }}>
        <span
          className="absolute rounded-pill border-2 border-ink-muted"
          style={{ left: 0, top: offset, width: ring, height: ring }}
        />
        <span
          className="absolute rounded-pill border-2 border-rose-500"
          style={{ left: offset * 2, top: offset, width: ring, height: ring }}
        />
      </span>
      {withWordmark && (
        <span className="font-display text-h3 font-semibold tracking-[-.03em] text-ink-strong">klnda</span>
      )}
    </span>
  )
}
