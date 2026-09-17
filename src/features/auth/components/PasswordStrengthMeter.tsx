import { passwordStrength } from '../lib/validation'
import { cn } from '@/lib/utils'

// Indicative only, never blocks submission (spec §6.1).
export function PasswordStrengthMeter({ password }: { password: string }) {
  const strength = passwordStrength(password)

  return (
    <div className="mt-0.5 flex gap-1.5" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            'h-1 flex-1 rounded-pill transition-colors',
            i < strength ? (strength >= 3 ? 'bg-status-success-fg' : 'bg-rose-500') : 'bg-border-subtle',
          )}
        />
      ))}
    </div>
  )
}
