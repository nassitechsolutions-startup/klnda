import { Icon, type IconName } from '../../../components/Icon'
import { useReveal } from '../../../hooks/useReveal'
import type { TrustPoint } from '../data'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'

function TrustCard({ point }: { point: TrustPoint }) {
  const reveal = useReveal<HTMLLIElement>()

  return (
    <li
      ref={reveal.ref}
      className={`${reveal.className} flex items-center gap-3.5 rounded-md border border-border-subtle bg-surface-card/90 p-5 shadow-sm backdrop-blur-sm`}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
        <Icon name={point.icon as IconName} />
      </span>
      <div>
        <div className="text-body font-semibold text-ink-strong">{point.title}</div>
        <div className="text-body-sm text-ink-muted">{point.body}</div>
      </div>
    </li>
  )
}

export function Trust({ points }: { points: TrustPoint[] }) {
  return (
    <section className="relative overflow-hidden border-y border-border-subtle">
      <FluidHeroBackground />
      <ul className="relative mx-auto grid max-w-(--container-max) gap-6 px-6 py-13 md:grid-cols-3">
        {points.map((point) => (
          <TrustCard key={point.title} point={point} />
        ))}
      </ul>
    </section>
  )
}
