const PLACEHOLDER_COUNT = 4

export function ResultsSkeleton() {
  return (
    <div className="flex flex-col gap-3.5">
      {Array.from({ length: PLACEHOLDER_COUNT }, (_, i) => (
        <div key={i} className="flex gap-3.5 rounded-xl border border-border-subtle bg-surface-card p-3.5">
          <div className="animate-shimmer size-26 shrink-0 rounded-lg" />
          <div className="flex flex-1 flex-col gap-2.5 pt-1.5">
            <div className="animate-shimmer h-4 w-1/2 rounded-pill" />
            <div className="h-3 w-2/5 rounded-pill bg-surface-sunken" />
            <div className="h-3 w-2/3 rounded-pill bg-surface-sunken" />
            <div className="mt-1.5 h-7 w-37.5 rounded-pill bg-surface-sunken" />
          </div>
        </div>
      ))}
    </div>
  )
}
