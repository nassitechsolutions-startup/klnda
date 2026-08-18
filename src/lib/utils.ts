import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

// shadcn/ui's standard class-merging helper: lets a component accept a `className` override
// without producing conflicting Tailwind classes (e.g. two different `px-*` utilities).
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
