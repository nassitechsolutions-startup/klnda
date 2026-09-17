import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'

export interface PasswordRuleItem {
  id: string
  label: string
  ok: boolean
}

// Live password-rule checklist, shared by the forgot-password reset step (3 rules) and the admin
// forced password change (5 rules) — an ordered list of {id, label, ok} keeps it agnostic to
// which rule set is calling it.
export function PasswordRulesChecklist({ items }: { items: PasswordRuleItem[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-sunken px-4 py-3.5">
      {items.map((item) => (
        <div
          key={item.id}
          className={cn('flex items-center gap-2.5 text-body-sm', item.ok ? 'text-status-success-fg' : 'text-ink-muted')}
        >
          <Icon name={item.ok ? 'check' : 'minus'} size={15} />
          {item.label}
        </div>
      ))}
    </div>
  )
}
