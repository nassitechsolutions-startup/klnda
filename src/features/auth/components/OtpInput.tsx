import { useRef } from 'react'
import { cn } from '@/lib/utils'

const CODE_LENGTH = 6

// 6-box verification code entry (spec §6.3.1): auto-advance on input, backspace on an empty box
// steps back into the previous one, and pasting a full code distributes its digits across boxes.
export function OtpInput({
  value,
  onChange,
  error,
  digitAriaLabel,
}: {
  value: string[]
  onChange: (next: string[]) => void
  error?: boolean
  digitAriaLabel: (position: number) => string
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([])

  function setDigit(index: number, raw: string) {
    const digits = raw.replace(/\D/g, '')
    const next = [...value]
    if (!digits) {
      next[index] = ''
      onChange(next)
      return
    }
    for (let k = 0; k < digits.length && index + k < CODE_LENGTH; k++) next[index + k] = digits[k]
    onChange(next)
    refs.current[Math.min(CODE_LENGTH - 1, index + digits.length)]?.focus()
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !value[index] && index > 0) {
      const next = [...value]
      next[index - 1] = ''
      onChange(next)
      refs.current[index - 1]?.focus()
    }
  }

  return (
    <div className="flex gap-2.5">
      {Array.from({ length: CODE_LENGTH }).map((_, i) => (
        <input
          // eslint-disable-next-line react/no-array-index-key -- fixed-length code boxes, order never changes
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          value={value[i] ?? ''}
          onChange={(e) => setDigit(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label={digitAriaLabel(i + 1)}
          className={cn(
            'h-13 min-w-0 flex-1 rounded-md border bg-surface-card text-center font-mono text-h3 font-medium text-ink-strong outline-none transition-colors focus-visible:border-rose-500 focus-visible:ring-3 focus-visible:ring-focus-ring',
            error ? 'border-status-danger-fg' : 'border-border',
          )}
        />
      ))}
    </div>
  )
}
