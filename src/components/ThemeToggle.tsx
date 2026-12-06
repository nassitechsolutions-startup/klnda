import { Icon } from '@/components/Icon'
import { useTheme } from '@/hooks/useTheme'
import { cn } from '@/lib/utils'

/** Light / dark switch, 40 px square so it is comfortable to tap. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme()
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Theme"
      className={cn(
        'grid size-10 place-items-center rounded-md border border-border-subtle text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500',
        className,
      )}
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
    </button>
  )
}
