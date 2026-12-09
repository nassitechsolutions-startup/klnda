import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { easeInOut, frameAt, segment } from '@/lib/scrollProgress'
import { ScrollHint } from '@/components/ScrollHint'

interface SceneLine {
  title: string
  body: string
}

/**
 * Draws one frame of an image sequence (a video cut into stills) for the scroll position. Frames
 * load progressively, nearest first; until a frame is in, the closest loaded one is shown. Ready for
 * the salon video the client may film: pass its frames as `frames` (see ImmersiveScene).
 */
function SequenceCanvas({ frames, progress }: { frames: string[]; progress: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const images = useRef<(HTMLImageElement | null)[]>([])

  useEffect(() => {
    images.current = frames.map(() => null)
    // Every fourth frame first, so scrubbing works early; the rest fill in behind.
    const order = [...frames.keys()].sort((a, b) => (a % 4) - (b % 4) || a - b)
    for (const index of order) {
      const image = new Image()
      image.decoding = 'async'
      image.onload = () => {
        images.current[index] = image
      }
      image.src = frames[index]!
    }
  }, [frames])

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || frames.length === 0) return
    const target = frameAt(progress, frames.length)
    let image: HTMLImageElement | null = null
    for (let distance = 0; distance < frames.length && !image; distance++) {
      image = images.current[target - distance] ?? images.current[target + distance] ?? null
    }
    if (!image) return
    const width = el.clientWidth * devicePixelRatio
    const height = el.clientHeight * devicePixelRatio
    if (el.width !== width || el.height !== height) {
      el.width = width
      el.height = height
    }
    // Cover: fill the canvas, cropping what overflows.
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
    const w = image.naturalWidth * scale
    const h = image.naturalHeight * scale
    ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
  }, [progress, frames])

  return <canvas ref={canvas} className="absolute inset-0 size-full" />
}

/**
 * The scene for a given progress (exposed for tests): photos the camera moves into, dissolving one
 * into the next, slots floating at different depths, and three lines that state what klnda does.
 * With `frames`, a real image sequence replaces the photos.
 */
export function ImmersiveFrame({ photos, frames, lines, progress }: { photos: string[]; frames?: string[]; lines: SceneLine[]; progress: number }) {
  const { t } = useTranslation()
  const count = lines.length
  // Kept to a band above the lines of text and to the right edge, so they never cross the text or
  // the confirmation card; two of them are left out on a phone.
  const floating = [
    { slot: '09:00', left: 8, top: 9, phone: true },
    { slot: '10:30', left: 38, top: 14, phone: false },
    { slot: '14:00', left: 66, top: 8, phone: true },
    { slot: '15:30', left: 44, top: 24, phone: true },
    { slot: '17:00', left: 84, top: 30, phone: false },
  ]

  return (
    // h-dvh, the visible height: with svh the scene kept the height it had while the browser's
    // address bar showed, and left a white band at the bottom once the bar slid away (seen on an
    // Android phone, 2026-12-09).
    <div className="sticky top-0 h-dvh overflow-hidden bg-ink-strong">
      {frames && frames.length > 0 ? (
        <SequenceCanvas frames={frames} progress={progress} />
      ) : (
        photos.slice(0, count).map((photo, i) => {
          const start = i / count
          const end = (i + 1) / count
          const inScene = segment(progress, start, end)
          // Fade in across the previous scene's last fifth, out across this one's.
          const fadeIn = i === 0 ? 1 : segment(progress, start - 0.06, start + 0.06)
          const fadeOut = i === count - 1 ? 1 : 1 - segment(progress, end - 0.06, end + 0.06)
          return (
            <img
              key={photo}
              src={photo}
              alt=""
              loading={i === 0 ? 'eager' : 'lazy'}
              className="absolute inset-0 size-full object-cover will-change-transform"
              style={{
                opacity: Math.min(fadeIn, fadeOut),
                transform: `scale(${1.05 + easeInOut(inScene) * 0.35}) translateY(${(0.5 - inScene) * 3}%)`,
              }}
            />
          )
        })
      )}
      <div className="absolute inset-0 bg-linear-to-b from-black/55 via-black/35 to-black/70" />

      {/* Slots drifting at different depths: the nearer, the faster and larger. */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {floating.map(({ slot, left, top, phone }, i) => {
          const depth = 0.4 + (i % 3) * 0.35
          return (
            <span
              key={slot}
              className={`absolute rounded-pill border border-white/25 bg-white/15 px-3 py-1.5 font-mono text-caption font-semibold text-white will-change-transform ${phone ? '' : 'hidden sm:block'}`}
              style={{
                left: `${left}%`,
                top: `${top}%`,
                transform: `translate3d(0, ${(0.5 - progress) * 260 * depth}px, 0) scale(${0.75 + depth * 0.35})`,
                opacity: 0.35 + depth * 0.4,
              }}
            >
              {slot}
            </span>
          )
        })}
      </div>

      <div className="relative mx-auto flex h-full max-w-(--container-max) flex-col justify-center px-6">
        {lines.map((line, i) => {
          const local = segment(progress, i / count, (i + 1) / count)
          // Short changeovers: a line stops being sharp only in the last and first eighth of a scene.
          const inAt = i === 0 ? 1 : segment(local, 0, 0.12)
          const outAt = i === count - 1 ? 1 : 1 - segment(local, 0.88, 1)
          const shown = Math.min(inAt, outAt)
          return (
            <div
              key={line.title}
              className="absolute inset-x-6 max-w-[22ch]"
              // The blur only while a line comes or goes: a filter left on costs a repaint every frame.
              style={{ opacity: shown, transform: `translateY(${(1 - inAt) * 40 - (1 - outAt) * 40}px)`, filter: shown > 0.98 || shown < 0.02 ? 'none' : `blur(${(1 - shown) * 4}px)` }}
              aria-hidden={shown < 0.5}
            >
              <h2 className="font-display text-[2.5rem] font-semibold leading-[1.05] tracking-[-.035em] text-white sm:text-display-xl">{line.title}</h2>
              <p className="mt-4 max-w-[40ch] text-body-lg text-white/80">{line.body}</p>
            </div>
          )
        })}
        {/* The confirmation lands with the last line, as it would on the visitor's phone. */}
        <div
          className="absolute right-6 bottom-[14%] flex max-w-72 items-start gap-3 rounded-2xl bg-white/95 p-4 shadow-2xl"
          style={{ opacity: segment(progress, 0.75, 0.88), transform: `translateY(${(1 - segment(progress, 0.75, 0.88)) * 30}px)` }}
          aria-hidden="true"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700">
            <Icon name="whatsapp" size={18} />
          </span>
          <span>
            <span className="block text-body-sm font-semibold text-ink-strong">{t('landing.scene.toastTitle')}</span>
            <span className="block text-caption text-ink-muted">{t('landing.scene.toastBody')}</span>
          </span>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-16 flex justify-center">
        <ScrollHint visible={progress < 0.04} />
      </div>
      <div className="absolute inset-x-0 bottom-6 flex justify-center gap-1.5" aria-hidden="true">
        {lines.map((line, i) => (
          <span key={line.title} className={`h-1 rounded-full transition-all duration-300 ${Math.floor(progress * count - 1e-9) === i || (progress === 1 && i === count - 1) ? 'w-8 bg-white' : 'w-3 bg-white/40'}`} />
        ))}
      </div>
    </div>
  )
}

/**
 * Right after the hero: a pinned, scroll-driven scene. Off when motion is reduced or data saved:
 * the three lines are then shown plainly, with no extra images loaded.
 */
export function ImmersiveScene({ photos, frames }: { photos: string[]; frames?: string[] }) {
  const { t } = useTranslation()
  const immersive = useImmersiveMotion()
  const { ref, progress } = useScrollProgress<HTMLElement>({ pinned: true, enabled: immersive })
  const lines = t('landing.scene.lines', { returnObjects: true }) as SceneLine[]

  if (!immersive) {
    return (
      <section className="mx-auto grid max-w-(--container-max) gap-6 px-6 py-14 sm:grid-cols-3">
        {lines.map((line) => (
          <div key={line.title}>
            <h2 className="font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">{line.title}</h2>
            <p className="mt-2 text-body text-ink-muted">{line.body}</p>
          </div>
        ))}
      </section>
    )
  }

  return (
    <section ref={ref} className="relative" style={{ height: `${lines.length * 100 + 40}svh` }}>
      <ImmersiveFrame photos={photos} frames={frames} lines={lines} progress={progress} />
    </section>
  )
}
