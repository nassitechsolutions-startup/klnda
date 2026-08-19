import { cn } from '@/lib/utils'

// Static bloom positions/colors — the drifting conic layer (animations.css: .aurora-conic)
// supplies the movement, these just add depth so the effect doesn't read as a single flat blob.
const BLOOMS = [
  { className: 'top-[-10%] left-[8%] size-72 bg-rose-500' },
  { className: 'top-[20%] right-[4%] size-64 bg-coral-500' },
  { className: 'bottom-[-15%] left-[30%] size-80 bg-rose-300' },
] as const

export function AuroraBackground({ className }: { className?: string }) {
  return (
    <div className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)} aria-hidden="true">
      {BLOOMS.map((bloom) => (
        <span key={bloom.className} className={cn('aurora-bloom', bloom.className)} />
      ))}
      <span className="aurora-conic" />
    </div>
  )
}
