import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { clampOffset, coverScale, cropSourceRect, loadImage, renderImage, type Point, type Size } from '@/lib/imageProcessing'

export interface CropTarget {
  /** Width / height of the result: 1 for a logo, 16 / 5 for a banner. */
  aspect: number
  /** Pixel size of the image produced. */
  output: Size
  /** Heaviest file produced; JPEG quality is lowered to get under it. */
  maxBytes: number
  /** PNG keeps a logo's transparency; anything heavy or photographic becomes JPEG. */
  keepPng?: boolean
}

const MAX_ZOOM = 4

/**
 * Frames a picked picture to the shape the page will show (a square logo, a 16:5 banner): drag it
 * with a finger or the mouse, zoom with the slider or the wheel, then confirm. Any photo works —
 * before this, the page refused anything not already cut to the exact proportions, which a phone
 * photo never is.
 */
export function ImageCropDialog({
  file,
  target,
  title,
  onCancel,
  onConfirm,
}: {
  file: File | null
  target: CropTarget
  title: string
  onCancel: () => void
  onConfirm: (cropped: File) => void
}) {
  const { t } = useTranslation()
  const frameRef = useRef<HTMLDivElement>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [frame, setFrame] = useState<Size>({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 })
  const [working, setWorking] = useState(false)
  const drag = useRef<{ pointerId: number; start: Point; from: Point } | null>(null)
  // The file the dialog is open for right now: a result encoded for another one (cancelled or
  // replaced while the canvas was working) is dropped instead of being used.
  const activeFile = useRef<File | null>(file)
  activeFile.current = file

  // Decode the picked file once per file.
  useEffect(() => {
    if (!file) return
    let cancelled = false
    setImage(null)
    setFailed(false)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    let url: string | null = null
    try {
      url = URL.createObjectURL(file)
    } catch {
      url = null
    }
    setImageUrl(url)
    loadImage(file)
      .then((loaded) => !cancelled && setImage(loaded))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])

  // The frame is as wide as the dialog allows; measured so the geometry works in its pixels.
  const { width: outputWidth, height: outputHeight } = target.output
  useEffect(() => {
    const element = frameRef.current
    if (!element) return
    // Without a layout (a test, a backgrounded tab) the output size stands in: same proportions.
    const measure = () =>
      setFrame(element.clientWidth > 0 ? { width: element.clientWidth, height: element.clientHeight } : { width: outputWidth, height: outputHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [file, image, outputWidth, outputHeight])

  const natural: Size | null = image ? { width: image.naturalWidth, height: image.naturalHeight } : null
  const ready = natural !== null && frame.width > 0
  const scale = ready ? coverScale(natural, frame) * zoom : 1
  const shown = ready ? clampOffset(offset, natural, frame, zoom) : { x: 0, y: 0 }

  function setZoomKeepingCover(next: number) {
    const value = Math.min(MAX_ZOOM, Math.max(1, next))
    setZoom(value)
    if (natural) setOffset((current) => clampOffset(current, natural, frame, value))
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, from: shown }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId || !natural) return
    const next = { x: current.from.x + event.clientX - current.start.x, y: current.from.y + event.clientY - current.start.y }
    setOffset(clampOffset(next, natural, frame, zoom))
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }

  async function confirm() {
    if (!image || !natural || !file) return
    setWorking(true)
    try {
      const source = cropSourceRect(natural, frame, zoom, offset)
      const keepPng = Boolean(target.keepPng) && file.type === 'image/png'
      const blob = await renderImage(image, source, target.output, { type: keepPng ? 'image/png' : 'image/jpeg', maxBytes: target.maxBytes })
      if (activeFile.current !== file) return
      const extension = blob.type === 'image/png' ? 'png' : 'jpg'
      const base = file.name.replace(/\.[^./\\]+$/, '') || 'image'
      onConfirm(new File([blob], `${base}.${extension}`, { type: blob.type }))
    } catch {
      setFailed(true)
    } finally {
      setWorking(false)
    }
  }

  return (
    <Dialog open={file !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-w-[calc(100%-1.5rem)] gap-4 p-4 sm:max-w-xl sm:p-6">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t('imageCrop.help')}</DialogDescription>

        {failed ? (
          <p role="alert" className="rounded-md border border-status-danger-fg bg-status-danger-bg px-3.5 py-3 text-body-sm text-status-danger-fg">
            {t('imageCrop.unreadable')}
          </p>
        ) : (
          <>
            <div
              ref={frameRef}
              data-testid="crop-frame"
              className="relative w-full cursor-grab touch-none overflow-hidden rounded-lg bg-surface-sunken select-none active:cursor-grabbing"
              style={{ aspectRatio: String(target.aspect) }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={(event) => {
                // Pixels, lines (Firefox) or pages: brought to pixels so a notch zooms alike everywhere.
                const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * frame.height : event.deltaY
                setZoomKeepingCover(zoom - pixels / 500)
              }}
            >
              {ready && imageUrl ? (
                <img
                  src={imageUrl}
                  alt=""
                  draggable={false}
                  className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
                  style={{
                    width: natural.width * scale,
                    height: natural.height * scale,
                    transform: `translate(calc(-50% + ${shown.x}px), calc(-50% + ${shown.y}px))`,
                  }}
                />
              ) : (
                <div className="absolute inset-0 grid place-items-center text-body-sm text-ink-muted">{t('nav.loading')}</div>
              )}
              <div className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-white/80 ring-inset" aria-hidden="true" />
            </div>

            <label className="flex items-center gap-3 text-body-sm text-ink-muted">
              <span className="shrink-0">{t('imageCrop.zoom')}</span>
              <input
                type="range"
                min={1}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                disabled={!ready}
                onChange={(event) => setZoomKeepingCover(Number(event.target.value))}
                className="h-10 w-full accent-rose-500"
              />
            </label>
          </>
        )}

        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('imageCrop.cancel')}
          </Button>
          <Button type="button" onClick={() => void confirm()} disabled={!ready || failed || working}>
            {t('imageCrop.confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
