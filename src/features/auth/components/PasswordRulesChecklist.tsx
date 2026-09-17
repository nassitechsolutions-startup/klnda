import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import type { PasswordResetRules } from '../lib/validation'

export function PasswordRulesChecklist({
  rules,
  labels,
}: {
  rules: PasswordResetRules
  labels: Record<keyof PasswordResetRules, string>
}) {
  const order: (keyof PasswordResetRules)[] = ['length', 'digit', 'match']

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-sunken px-4 py-3.5">
      {order.map((key) => (
        <div
          key={key}
          className={cn('flex items-center gap-2.5 text-body-sm', rules[key] ? 'text-status-success-fg' : 'text-ink-muted')}
        >
          <Icon name={rules[key] ? 'check' : 'minus'} size={15} />
          {labels[key]}
        </div>
      ))}
    </div>
  )
}
