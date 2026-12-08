import type React from 'react'
import type { LucideProps } from 'lucide-react'

// Lucide dropped brand/trademark icons (Instagram, Facebook, LinkedIn) from its set —
// minimal outline glyphs in the same 24x24/stroke-1.75 style fill the gap for footer links.
export function Instagram(props: LucideProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.75" fill="currentColor" stroke="none" />
    </svg>
  )
}
export function Facebook(props: LucideProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M15 3h-2a5 5 0 0 0-5 5v3H6v4h2v6h4v-6h2.5l.5-4H12V8a1 1 0 0 1 1-1h2z" />
    </svg>
  )
}
export function Linkedin(props: LucideProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <line x1="7.5" y1="10" x2="7.5" y2="17" />
      <circle cx="7.5" cy="6.7" r="0.9" fill="currentColor" stroke="none" />
      <path d="M11.5 17v-4.2a2.3 2.3 0 0 1 4.6 0V17" />
      <line x1="11.5" y1="10" x2="11.5" y2="17" />
    </svg>
  )
}

// klnda design system: Lucide, stroke 1.75, outline only (see the design system readme's
// "ICONOGRAPHY" section). Icons are looked up by kebab-case name, matching the reference
// mockup's `data-lucide="..."` convention, since seed data (categories, steps) carries icon
// names as strings.

// The same outline style for the networks added with the admin-configurable footer links.
function BrandSvg({ size, strokeWidth, children, ...rest }: LucideProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  )
}

export function Tiktok(props: LucideProps) {
  return (
    <BrandSvg {...props}>
      <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" />
      <path d="M14 3a5 5 0 0 0 5 5" />
    </BrandSvg>
  )
}

export function Youtube(props: LucideProps) {
  return (
    <BrandSvg {...props}>
      <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
      <path d="M10.5 9.5v5l4-2.5z" fill="currentColor" stroke="none" />
    </BrandSvg>
  )
}

export function XLogo(props: LucideProps) {
  return (
    <BrandSvg {...props}>
      <path d="M4 4l16 16" />
      <path d="M20 4l-6.5 6.5M10.5 13.5L4 20" />
    </BrandSvg>
  )
}

export function Whatsapp(props: LucideProps) {
  return (
    <BrandSvg {...props}>
      <path d="M4 20l1.3-3.8A8 8 0 1 1 8 19z" />
      <path d="M9.5 9.5c0 2.5 2.5 5 5 5l1-1.5-2-1-1 .8a3.5 3.5 0 0 1-1.8-1.8l.8-1-1-2z" />
    </BrandSvg>
  )
}
