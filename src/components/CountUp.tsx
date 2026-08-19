import { useCountUpOnView } from '../hooks/useCountUpOnView'

// The "odometer" stat pattern used throughout the landing page: a number counts from 0 up to
// its target the moment it scrolls into view, instead of sitting there static.
export function CountUp({
  target,
  prefix = '',
  suffix = '',
}: {
  target: number
  prefix?: string
  suffix?: string
}) {
  const { ref, value } = useCountUpOnView<HTMLSpanElement>(target)
  return (
    <span ref={ref}>
      {prefix}
      {value}
      {suffix}
    </span>
  )
}
