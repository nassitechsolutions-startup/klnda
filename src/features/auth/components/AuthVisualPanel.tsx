import { useTranslation } from 'react-i18next'
import { pexelsPhoto } from '@/lib/pexels'

const PHOTO_IDS = [16192943, 29037344, 10574773, 31065905, 11830093]

// The reference mockup's cross-fading photo strip + drifting rose glow, reusing the
// `.carousel-slide` keyframe already ported from the landing hero (src/styles/animations.css)
// and the `drift` keyframe used for the landing's ambient blooms.
export function AuthVisualPanel() {
  const { t } = useTranslation()
  const stats = t('auth.visual.stats', { returnObjects: true }) as { value: string; label: string }[]

  return (
    <div className="relative hidden overflow-hidden bg-linear-to-b from-[#141018] to-[#0c0c11] lg:block lg:basis-5/12 lg:shrink-0">
      <img
        src={pexelsPhoto(PHOTO_IDS[0], 1200)}
        alt=""
        className="absolute inset-0 size-full object-cover opacity-55"
      />
      {PHOTO_IDS.slice(1).map((id, i) => (
        <div key={id} className="carousel-slide absolute inset-0 opacity-0" style={{ animationDelay: `${(i + 1) * 4}s` }}>
          <img src={pexelsPhoto(id, 1200)} alt="" className="size-full object-cover" />
        </div>
      ))}

      <div
        className="absolute -top-35 -right-20 size-130 rounded-pill"
        style={{
          background: 'radial-gradient(closest-side, rgba(255,61,119,.42), transparent 72%)',
          animation: 'drift 18s ease-in-out infinite',
        }}
      />
      <div className="absolute inset-0 bg-linear-to-t from-[#08080b]/90 via-[#08080b]/20 to-transparent" />

      <div className="absolute inset-0 flex flex-col justify-end p-12 text-white">
        <div className="font-mono text-overline text-rose-300 uppercase">{t('auth.visual.overline')}</div>
        <div className="mt-2.5 max-w-[16ch] font-display text-display-lg font-semibold tracking-[-.03em]">
          {t('auth.visual.title')}
        </div>
        <div className="mt-6 flex gap-6.5">
          {stats.map((stat) => (
            <div key={stat.label}>
              <div className="font-display text-h2 font-semibold tracking-[-.03em]">{stat.value}</div>
              <div className="mt-0.5 font-mono text-caption text-white/60 uppercase">{stat.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
