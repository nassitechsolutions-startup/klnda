import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import { type SearchBusiness } from '../data'
import { boundsFor, projectToMap } from '../lib/geo'

const ZOOM_SCALES = [1, 1.28, 1.6]

// A decorative, non-georeferenced map (grid + a couple of static land/water shapes) — matches
// the source mockup's own fake-map treatment rather than integrating a real tile provider,
// which is a separate, bigger decision (API keys, cost, licensing) to make deliberately later.
export function SearchMap({
  businesses,
  formatSlotShort,
  hoveredId,
  onHoverStart,
  onHoverEnd,
  loading,
  zoomLevel,
  onZoomIn,
  onZoomOut,
  caption,
  className,
}: {
  businesses: SearchBusiness[]
  formatSlotShort: (business: SearchBusiness) => string
  hoveredId: string | null
  onHoverStart: (id: string) => void
  onHoverEnd: () => void
  loading: boolean
  zoomLevel: number
  onZoomIn: () => void
  onZoomOut: () => void
  caption: string
  className?: string
}) {
  const { t } = useTranslation()
  const scale = ZOOM_SCALES[zoomLevel]

  // Framed on the results, wherever they are in the country (lib/geo.ts).
  const bounds = boundsFor(businesses)

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border border-border-subtle bg-grey-100 shadow-sm dark:bg-grey-800',
        className,
      )}
    >
      <div
        className="absolute inset-0 transition-transform duration-200 ease-out"
        style={{ transform: `scale(${scale})`, transformOrigin: '50% 50%' }}
      >
        <div
          className="absolute inset-0 opacity-55"
          style={{
            backgroundImage:
              'linear-gradient(var(--color-border-subtle) 1px, transparent 1px), linear-gradient(90deg, var(--color-border-subtle) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
          }}
        />
        <div className="absolute top-[-10%] left-[-6%] h-[130%] w-[34%] rotate-[9deg] bg-blue-100 opacity-90 dark:bg-blue-900/40" />
        <div className="absolute top-[-8%] left-[22%] h-[120%] w-[5px] -rotate-[12deg] bg-border-subtle" />
        <div className="absolute top-[46%] left-0 h-[5px] w-[120%] -rotate-[6deg] bg-border-subtle" />
        <div className="absolute top-[-10%] left-[58%] h-[130%] w-[4px] rotate-[7deg] bg-border-subtle" />
      </div>

      {loading && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-surface-sunken">
          <span className="animate-spin-slow size-6.5 rounded-full border-[2.5px] border-border-subtle border-t-rose-500" />
          <span className="font-mono text-overline text-ink-muted uppercase">{t('search.map.loading')}</span>
        </div>
      )}

      {!loading && (
        <div
          className="absolute inset-0 transition-transform duration-200 ease-out"
          style={{ transform: `scale(${scale})`, transformOrigin: '50% 50%' }}
        >
          {businesses.map((business, index) => {
            if (business.lat === null || business.lng === null) return null
            const { xPercent, yPercent } = projectToMap(business.lat, business.lng, bounds)
            const active = hoveredId === business.id
            return (
              <div
                key={business.id}
                onMouseEnter={() => onHoverStart(business.id)}
                onMouseLeave={onHoverEnd}
                className="absolute cursor-pointer"
                style={{ left: `${xPercent}%`, top: `${yPercent}%`, zIndex: active ? 9 : 4 }}
              >
                {/* The pins drop in one after another; "backwards" keeps each hidden until its turn. */}
                {active && (
                  <span className="animate-map-ping absolute top-1/2 left-1/2 size-8.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500/45" />
                )}
                <span
                  style={{ animationDelay: `${Math.min(index, 12) * 45}ms`, animationFillMode: 'backwards' }}
                  className={cn(
                    'animate-pin-pop relative flex items-center gap-1.5 rounded-pill border whitespace-nowrap shadow-sm',
                    active
                      ? 'animate-gradient -translate-x-1/2 -translate-y-full border-transparent bg-gradient-brand px-3.5 py-2 text-white shadow-lg'
                      : 'border-border-subtle bg-surface-page/85 px-2.5 py-2 text-ink-strong backdrop-blur-sm -translate-x-1/2 -translate-y-full',
                  )}
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', active ? 'bg-white' : 'bg-rose-500')} />
                  {active && (
                    <>
                      <span className="text-body-sm font-semibold">{business.name}</span>
                      <span className="font-mono text-caption opacity-75">{formatSlotShort(business)}</span>
                    </>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <div className="absolute top-3.5 right-3.5 z-10 flex flex-col gap-2">
        <button
          type="button"
          aria-label="Zoom +"
          disabled={zoomLevel >= 2}
          onClick={onZoomIn}
          className="grid size-9 place-items-center rounded-md border border-border-subtle bg-surface-page/85 text-ink-strong backdrop-blur-sm disabled:opacity-45"
        >
          <Icon name="plus" size={16} />
        </button>
        <button
          type="button"
          aria-label="Zoom -"
          disabled={zoomLevel <= 0}
          onClick={onZoomOut}
          className="grid size-9 place-items-center rounded-md border border-border-subtle bg-surface-page/85 text-ink-strong backdrop-blur-sm disabled:opacity-45"
        >
          <Icon name="minus" size={16} />
        </button>
      </div>
      <div className="absolute bottom-3.5 left-3.5 z-10 flex items-center gap-2 rounded-pill border border-border-subtle bg-surface-page/85 px-3.5 py-1.5 font-mono text-overline text-ink-muted uppercase backdrop-blur-sm">
        <Icon name="map-pin" size={14} className="text-rose-500" />
        {caption}
      </div>
    </div>
  )
}
