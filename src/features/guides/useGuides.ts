import { useCallback, useEffect, useState } from 'react'
import { getGuides, markGuide, type GuideKey, type GuideStatus, type GuideStatuses } from './lib/guidesApi'

/**
 * The signed-in user's guide statuses, and a way to record one.
 *
 * `guides` stays null until the server has answered. A page starts a tour only once it is known
 * the user has not seen it: if the statuses cannot be loaded, nothing plays, because replaying a
 * tour to someone who already dismissed it is worse than skipping it once.
 *
 * Recording updates the screen at once and sends the change in the background; a failed send only
 * means the server learns it next time.
 */
export function useGuides(enabled: boolean) {
  const [guides, setGuides] = useState<GuideStatuses | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    getGuides()
      .then((result) => {
        if (!cancelled) setGuides(result.guides)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled])

  const mark = useCallback((key: GuideKey, status: GuideStatus) => {
    setGuides((current) => ({ ...(current ?? {}), [key]: status }))
    markGuide(key, status).catch(() => undefined)
  }, [])

  return { guides, mark }
}

/**
 * One guided tour: whether it is showing, and the three ways it moves.
 *
 * It opens by itself the first time `ready` is true for a user who has neither finished nor
 * dismissed it, and again whenever `restart` is called. Finishing and dismissing are recorded, so
 * it does not come back on its own.
 *
 * `ready` means the page has drawn what the tour points at. Until then `canStart` is false, so a
 * restart button can wait: a tour started on a page still loading would skip every step whose
 * element is not drawn yet.
 */
export function useTour({
  key,
  guides,
  mark,
  ready,
}: {
  key: GuideKey
  guides: GuideStatuses | null
  mark: (key: GuideKey, status: GuideStatus) => void
  ready: boolean
}) {
  const [restarted, setRestarted] = useState(false)
  const [closed, setClosed] = useState(false)

  const firstTime = guides !== null && guides[key] === undefined
  const open = restarted || (ready && firstTime && !closed)

  const close = useCallback(
    (status: GuideStatus) => {
      setRestarted(false)
      setClosed(true)
      mark(key, status)
    },
    [key, mark],
  )

  return {
    open,
    canStart: ready,
    restart: useCallback(() => setRestarted(true), []),
    finish: useCallback(() => close('done'), [close]),
    dismiss: useCallback(() => close('dismissed'), [close]),
  }
}
