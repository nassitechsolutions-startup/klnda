import { cn } from '@/lib/utils'

// Number-only step indicator for the forgot-password flow (Mot de passe oublié - Tech.dc.html) —
// distinct from booking's Stepper (dark "current" fill, checkmark on completion): this one uses
// rose accents throughout and never swaps the number for a checkmark, matching that mockup.
export function ResetStepper({ current, labels }: { current: number; labels: string[] }) {
  return (
    <div className="flex items-center gap-3.5 font-mono text-overline uppercase">
      {labels.map((label, i) => (
        <span key={label} className={cn('flex items-center gap-2', i === current ? 'text-ink-strong' : 'text-ink-muted')}>
          <span
            className={cn(
              'grid size-5 shrink-0 place-items-center rounded-pill border text-[10px] font-medium',
              i < current && 'border-rose-500 bg-rose-500 text-white',
              i === current && 'border-rose-500 bg-surface-brand-soft text-rose-500',
              i > current && 'border-border-subtle text-ink-muted',
            )}
          >
            {i + 1}
          </span>
          {label}
        </span>
      ))}
    </div>
  )
}
