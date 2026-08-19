import { cn } from '@/lib/utils'

const toneClasses = {
  rose: 'bg-rose-100 text-rose-700',
  grey: 'bg-grey-200 text-grey-600',
  dark: 'bg-grey-800 text-grey-0',
} as const

const statusClasses = {
  online: 'bg-green-500',
  busy: 'bg-red-500',
  away: 'bg-grey-400',
} as const

export function Avatar({
  name,
  src,
  size = 40,
  tone = 'rose',
  status,
  className,
}: {
  name: string
  src?: string
  size?: number
  tone?: keyof typeof toneClasses
  status?: keyof typeof statusClasses
  className?: string
}) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()

  return (
    <span className={cn('relative inline-flex', className)}>
      <span
        className={cn(
          'inline-flex items-center justify-center overflow-hidden rounded-full font-bold shadow-[inset_0_0_0_1px_rgba(0,0,0,0.04)]',
          toneClasses[tone],
        )}
        style={{ width: size, height: size, fontSize: size * 0.36 }}
      >
        {src ? (
          <img src={src} alt={name} className="size-full object-cover" />
        ) : (
          initials
        )}
      </span>
      {status && (
        <span
          className={cn('absolute right-0 bottom-0 rounded-full border-2 border-surface-card', statusClasses[status])}
          style={{ width: size * 0.28, height: size * 0.28 }}
        />
      )}
    </span>
  )
}
