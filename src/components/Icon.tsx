import type { LucideProps } from 'lucide-react'
import { iconComponent, type IconName } from './iconRegistry'

export type { IconName }

export function Icon({ name, size = 18, strokeWidth = 1.75, ...props }: { name: IconName } & LucideProps) {
  const Component = iconComponent(name)
  return <Component size={size} strokeWidth={strokeWidth} {...props} />
}
