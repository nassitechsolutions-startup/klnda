import { useEffect, useState } from 'react'
import { CARD, drawQrCard, loadCardFonts, type QrCardInput } from './brandedQr'

/**
 * The branded card as a PNG (an object URL for the preview and the download, the Blob to share).
 * Null while drawing, or when it cannot be drawn (an older API without the grid, no canvas): the
 * caller then keeps the plain QR, which always works.
 */
export function useQrCard(input: QrCardInput | null): { url: string; blob: Blob } | null {
  const [card, setCard] = useState<{ url: string; blob: Blob } | null>(null)
  const key = input ? JSON.stringify(input) : ''

  useEffect(() => {
    if (!input || input.modules.length === 0) return
    let cancelled = false
    let objectUrl: string | null = null
    void (async () => {
      await loadCardFonts()
      const canvas = document.createElement('canvas')
      canvas.width = CARD.width
      canvas.height = CARD.height
      const ctx = canvas.getContext('2d')
      if (!ctx || cancelled) return
      drawQrCard(ctx, input)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob || cancelled) return
      try {
        objectUrl = URL.createObjectURL(blob)
      } catch {
        return
      }
      setCard({ url: objectUrl, blob })
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // The input is compared by value (key): a new object with the same content redraws nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return card
}
