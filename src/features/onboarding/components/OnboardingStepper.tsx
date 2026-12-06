import { cn } from '@/lib/utils'

// Progress bar + numbered dots for the 3-step onboarding wizard (Onboarding Entreprise -
// Tech.dc.html) — each step gets its own bar segment, unlike ResetStepper's dots-only layout.
//
// On a phone three labels side by side were cut to "Infos e…": there the bars stay, and a single
// line under them names the current step in full.
export function OnboardingStepper({ current, labels }: { current: number; labels: string[] }) {
  return (
    <div>
      <div className="flex items-start gap-3.5">
        {labels.map((label, i) => {
          const n = i + 1
          const reached = current >= n
          return (
            <div key={label} className="flex min-w-0 flex-1 flex-col gap-2.5">
              <span className={cn('h-0.75 rounded-pill', reached ? 'bg-rose-500' : 'bg-border-subtle')} />
              <span className="hidden min-w-0 items-center gap-2 sm:flex">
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
      <p className="mt-2.5 flex items-center gap-2 text-body-sm font-semibold text-ink-strong sm:hidden">
        <span className="font-mono text-caption text-rose-500">
          {current}/{labels.length}
        </span>
        {labels[current - 1]}
      </p>
    </div>
  )
}
