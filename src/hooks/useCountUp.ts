import { useEffect, useState } from 'react'

// Matches the mockup's counter exactly: 30 steps, 34ms apart (~1s total), progress `p` then
// drives `Math.round(target * p)` for each stat.
const STEPS = 30
const STEP_MS = 34

export function useCountUp() {
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    let step = 0
    const interval = setInterval(() => {
      step += 1
      setProgress(Math.min(step, STEPS) / STEPS)
      if (step >= STEPS) clearInterval(interval)
    }, STEP_MS)
    return () => clearInterval(interval)
  }, [])

  return progress
}
