import { cn } from '@/lib/utils'

// Progress bar + numbered dots for the 3-step onboarding wizard (Onboarding Entreprise -
// Tech.dc.html) — each step gets its own bar segment, unlike ResetStepper's dots-only layout.
export function OnboardingStepper({ current, labels }: { current: number; labels: string[] }) {
  return (
    <div className="flex items-start gap-3.5">
      {labels.map((label, i) => {
        const n = i + 1
        const reached = current >= n
        return (
          <div key={label} className="flex min-w-0 flex-1 flex-col gap-2.5">
            <span className={cn('h-0.75 rounded-pill', reached ? 'bg-rose-500' : 'bg-border-subtle')} />
            <span className="flex min-w-0 items-center gap-2">
              <span
                className={cn(
                  'grid size-5.5 shrink-0 place-items-center rounded-pill border text-[11px] font-semibold',
                  reached ? 'border-rose-500 bg-rose-500 text-white' : 'border-border-subtle text-ink-muted',
                )}
              >
                {n}
              </span>
              <span className={cn('truncate text-body-sm font-semibold', current === n ? 'text-ink-strong' : 'text-ink-muted')}>
                {label}
              </span>
            </span>
          </div>
        )
      })}
    </div>
  )
}
