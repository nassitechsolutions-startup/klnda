import { Fragment } from 'react'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'

export function Stepper({ step, labels }: { step: number; labels: string[] }) {
  return (
    <div className="flex items-center gap-3">
      {labels.map((label, i) => (
        <Fragment key={label}>
          <span
            className={cn(
              'flex items-center gap-2 text-body-sm font-semibold',
              i <= step ? 'text-ink-strong' : 'text-ink-subtle',
            )}
          >
            <span
              className={cn(
                'grid size-[22px] shrink-0 place-items-center rounded-full text-[11px]',
                i < step && 'bg-action-primary text-ink-on-brand',
                i === step && 'bg-grey-900 text-grey-0',
                i > step && 'bg-grey-200 text-ink-subtle',
              )}
            >
              {i < step ? <Icon name="check" size={12} /> : i + 1}
            </span>
            {label}
          </span>
          {i < labels.length - 1 && <span className="h-px w-7 bg-border" />}
        </Fragment>
      ))}
    </div>
  )
}
